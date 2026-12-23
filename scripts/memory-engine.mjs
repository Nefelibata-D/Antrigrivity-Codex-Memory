#!/usr/bin/env node
/**
 * Antigravity × Codex v2 × Supermemory local memory engine.
 * Subcommands:
 *   session-start            Hook handler for SessionStart (hot inject + missed-run catch-up)
 *   enqueue                  Hook handler for Stop (queue current conversation)
 *   scan [options]           Discover pending transcript deltas & ad_hoc notes
 *   commit [options]         Atomically advance watermark for one conversation
 *   validate [options]       Verify memory_summary.md budgets, headings, and rollout references
 *   prune [--dry-run]        Prune expired/excess rollouts and stale state entries (Codex-style retention)
 *   finish-run               Record last_successful_run_at, run retention prune, and release lock
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const HOME = os.homedir();
const CONFIG_DIR = path.join(HOME, '.gemini', 'config');
const MEMORIES_DIR = path.join(CONFIG_DIR, 'memories');
const GLOBAL_DIR = path.join(MEMORIES_DIR, 'global');
const PROJECTS_DIR = path.join(MEMORIES_DIR, 'projects');
const BRAIN_DIR = path.join(HOME, '.gemini', 'antigravity', 'brain');
const SUMMARIES_DB = path.join(HOME, '.gemini', 'antigravity', 'conversation_summaries.db');

const STATE_FILE = path.join(MEMORIES_DIR, 'state.json');
const QUEUE_FILE = path.join(MEMORIES_DIR, 'queue.json');
const LOCK_FILE = path.join(MEMORIES_DIR, 'consolidation.lock');
const CONFIG_FILE = path.join(MEMORIES_DIR, 'config.json');
const STAGING_DIR = path.join(MEMORIES_DIR, 'staging');

const CONSOLIDATION_MARKER = '[CODEX-MEMORY-CONSOLIDATION]';
const DEFAULT_CONFIG = {
  supermemory_enabled: true,
  schedule_time: '23:30',
  model: 'gemini-4-hydrogen-medium',
  max_inject_bytes: 8900,
  global_ratio: 33,
  auto_prune: true,
  retention_days: 7,
  max_rollouts_per_scope: 20
};

function loadConfig() {
  const raw = readJsonSafe(CONFIG_FILE, {});
  const max_inject_bytes = Number.isFinite(Number(raw.max_inject_bytes))
    ? Math.max(3000, Math.min(32000, Math.round(Number(raw.max_inject_bytes))))
    : DEFAULT_CONFIG.max_inject_bytes;
  const global_ratio = Number.isFinite(Number(raw.global_ratio))
    ? Math.max(10, Math.min(80, Math.round(Number(raw.global_ratio))))
    : DEFAULT_CONFIG.global_ratio;
  const global_budget = Math.round(max_inject_bytes * (global_ratio / 100));
  const project_budget = Math.max(1000, max_inject_bytes - global_budget);
  const auto_prune = typeof raw.auto_prune === 'boolean' ? raw.auto_prune : DEFAULT_CONFIG.auto_prune;
  const retention_days = raw.retention_days !== undefined && Number.isFinite(Number(raw.retention_days))
    ? Math.max(0, Math.min(365, Math.round(Number(raw.retention_days))))
    : DEFAULT_CONFIG.retention_days;
  const max_rollouts_per_scope = raw.max_rollouts_per_scope !== undefined && Number.isFinite(Number(raw.max_rollouts_per_scope))
    ? Math.max(5, Math.min(200, Math.round(Number(raw.max_rollouts_per_scope))))
    : DEFAULT_CONFIG.max_rollouts_per_scope;
  const ignored_scopes = Array.isArray(raw.ignored_scopes)
    ? [...new Set(raw.ignored_scopes.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))]
    : [];
  return {
    supermemory_enabled: typeof raw.supermemory_enabled === 'boolean' ? raw.supermemory_enabled : DEFAULT_CONFIG.supermemory_enabled,
    schedule_time: typeof raw.schedule_time === 'string' && /^\d{2}:\d{2}$/.test(raw.schedule_time) ? raw.schedule_time : DEFAULT_CONFIG.schedule_time,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : DEFAULT_CONFIG.model,
    max_inject_bytes,
    global_ratio,
    global_budget,
    project_budget,
    auto_prune,
    retention_days,
    max_rollouts_per_scope,
    ignored_scopes
  };
}

const MAX_DELTA_CHARS = 16000;
const LOCK_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CATCHUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
const GLOBAL_AUDIT_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const GLOBAL_AUDIT_ROLLOUT_THRESHOLD = 12;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function ensureBaseLayout() {
  ensureDir(MEMORIES_DIR);
  ensureDir(GLOBAL_DIR);
  ensureDir(path.join(GLOBAL_DIR, 'ad_hoc_notes'));
  ensureDir(PROJECTS_DIR);
  ensureDir(STAGING_DIR);
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDir(path.dirname(filePath));
  const json = JSON.stringify(data, null, 2);
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, json, 'utf8');
    fs.renameSync(tmp, filePath);
  } catch {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(filePath, json, 'utf8');
  }
}

function normalizeNamespace(workspacePath) {
  if (!workspacePath || typeof workspacePath !== 'string') return '';
  const cleaned = workspacePath.replace(/[\\/]+$/, '');
  const base = path.basename(cleaned).trim().toLowerCase();
  return base.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
}

function formatLocalDate(ms) {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function truncateUtf8Bytes(str, maxBytes, label = '') {
  const buf = Buffer.from(str, 'utf8');
  if (buf.length <= maxBytes) return str;
  const tag = label ? `${label} ` : '';
  const notice = `\n...[truncated ${tag}to fit ${maxBytes.toLocaleString('en-US')}-byte budget]`;
  const budget = Math.max(0, maxBytes - Buffer.byteLength(notice, 'utf8'));
  let sliced = buf.subarray(0, budget).toString('utf8');
  // Strip trailing replacement char from split multibyte sequence
  sliced = sliced.replace(/\uFFFD+$/, '');
  // Prefer clean line boundary if it doesn't discard too much content
  const lastNl = sliced.lastIndexOf('\n');
  if (lastNl > sliced.length * 0.7) {
    sliced = sliced.slice(0, lastNl);
  }
  return sliced + notice;
}

function readStdinJson() {
  return new Promise((resolve) => {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { raw += chunk; });
    process.stdin.on('end', () => {
      try {
        resolve(raw.trim() ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    process.stdin.on('error', () => resolve({}));
  });
}

function defaultState() {
  return {
    version: 1,
    last_successful_run_at: null,
    last_global_audit_at: null,
    rollouts_since_global_audit: 0,
    global_dirty: false,
    conversations: {},
    ignored: {}
  };
}

function loadState() {
  const s = readJsonSafe(STATE_FILE, defaultState());
  s.conversations ||= {};
  s.ignored ||= {};
  if (typeof s.rollouts_since_global_audit !== 'number') s.rollouts_since_global_audit = 0;
  if (typeof s.global_dirty !== 'boolean') s.global_dirty = false;
  return s;
}

function loadQueue() {
  const q = readJsonSafe(QUEUE_FILE, { items: {} });
  q.items ||= {};
  return q;
}

function isLockActive() {
  const lock = readJsonSafe(LOCK_FILE, null);
  if (!lock || !lock.started_at) return false;
  const age = Date.now() - Date.parse(lock.started_at);
  return Number.isFinite(age) && age >= 0 && age < LOCK_TTL_MS;
}

function acquireLock(reason = 'manual') {
  ensureDir(path.dirname(LOCK_FILE));
  if (isLockActive()) return false;
  // Clean up expired/corrupted stale lock before atomic exclusive creation
  try {
    if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE);
  } catch {
    // another process may have raced us; wx open below will decide
  }
  const payload = JSON.stringify({
    pid: process.pid,
    reason,
    started_at: new Date().toISOString()
  }, null, 2);
  try {
    const fd = fs.openSync(LOCK_FILE, 'wx');
    try {
      fs.writeFileSync(fd, payload, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } catch (err) {
    if (err && err.code === 'EEXIST') return false;
    return false;
  }
}

function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE);
  } catch {
    // ignore
  }
}

function isAccessError(err) {
  return Boolean(err && (err.code === 'EACCES' || err.code === 'EPERM'));
}

function resolveCompactTranscriptPath(convId, preferredPath) {
  const compact = path.join(BRAIN_DIR, convId, '.system_generated', 'logs', 'transcript.jsonl');
  try {
    if (fs.existsSync(compact) && fs.statSync(compact).size > 0) return compact;
  } catch {
    // ignore
  }
  return preferredPath || compact;
}

function getStagedPath(convId) {
  return path.join(STAGING_DIR, `${convId}.jsonl`);
}

function syncTranscriptToStaging(convId, srcPath) {
  try {
    const resolvedSrc = resolveCompactTranscriptPath(convId, srcPath);
    const stat = fs.statSync(resolvedSrc);
    if (!stat.isFile() || stat.size === 0) return null;
    ensureDir(STAGING_DIR);
    const dst = getStagedPath(convId);
    let needCopy = true;
    try {
      const dstStat = fs.statSync(dst);
      if (dstStat.size === stat.size && Math.abs(dstStat.mtimeMs - stat.mtimeMs) < 1000) {
        needCopy = false;
      }
    } catch {
      // destination does not exist yet
    }
    if (needCopy) {
      fs.copyFileSync(resolvedSrc, dst);
      try {
        fs.utimesSync(dst, stat.atime, stat.mtime);
      } catch {
        // ignore mtime preservation failure
      }
    }
    return dst;
  } catch {
    return null;
  }
}

function removeStagedTranscript(convId) {
  try {
    const dst = getStagedPath(convId);
    if (fs.existsSync(dst)) fs.unlinkSync(dst);
  } catch {
    // ignore
  }
}

function listStagedTranscripts() {
  const results = [];
  if (!fs.existsSync(STAGING_DIR)) return results;
  let entries = [];
  try {
    entries = fs.readdirSync(STAGING_DIR, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const ent of entries) {
    if (!ent.isFile() || !ent.name.endsWith('.jsonl')) continue;
    const convId = ent.name.slice(0, -'.jsonl'.length);
    const sPath = path.join(STAGING_DIR, ent.name);
    try {
      const stat = fs.statSync(sPath);
      if (stat.isFile() && stat.size > 0) {
        results.push({ conversation_id: convId, transcript_path: sPath, mtime_ms: stat.mtimeMs, size: stat.size });
      }
    } catch {
      // skip
    }
  }
  return results;
}

function listBrainTranscripts(accessDeniedSet = null) {
  const results = [];
  if (!fs.existsSync(BRAIN_DIR)) return results;
  let entries = [];
  try {
    entries = fs.readdirSync(BRAIN_DIR, { withFileTypes: true });
  } catch (err) {
    if (accessDeniedSet && isAccessError(err)) accessDeniedSet.add(BRAIN_DIR);
    return results;
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const convId = ent.name;
    const tPath = path.join(BRAIN_DIR, convId, '.system_generated', 'logs', 'transcript.jsonl');
    try {
      const stat = fs.statSync(tPath);
      if (stat.isFile() && stat.size > 0) {
        results.push({ conversation_id: convId, transcript_path: tPath, mtime_ms: stat.mtimeMs, size: stat.size });
      }
    } catch (err) {
      if (accessDeniedSet && isAccessError(err)) accessDeniedSet.add(convId);
    }
  }
  return results;
}

function syncRecentBrainToStaging(state, queue, maxCount = 12) {
  const transcripts = listBrainTranscripts();
  const candidates = [];
  for (const item of transcripts) {
    if (state.ignored[item.conversation_id]) continue;
    const prev = state.conversations[item.conversation_id];
    const queued = Boolean(queue?.items?.[item.conversation_id]);
    if (queued || !prev || item.mtime_ms > (prev.last_mtime_ms || 0) + 1000) {
      candidates.push(item);
    }
  }
  candidates.sort((a, b) => b.mtime_ms - a.mtime_ms);
  let synced = 0;
  for (const item of candidates.slice(0, maxCount)) {
    if (syncTranscriptToStaging(item.conversation_id, item.transcript_path)) {
      synced += 1;
    }
  }
  return synced;
}

function hasPendingWork(state, queue) {
  if (Object.keys(queue.items).length > 0) return true;
  const transcripts = listBrainTranscripts();
  const now = Date.now();
  for (const item of transcripts) {
    if (state.ignored[item.conversation_id]) continue;
    if (now - item.mtime_ms < 120 * 1000) continue; // skip active
    const prev = state.conversations[item.conversation_id];
    if (!prev || item.mtime_ms > (prev.last_mtime_ms || 0) + 1000) {
      return true;
    }
  }
  return false;
}

function shouldTriggerCatchup(state, queue) {
  if (isLockActive()) return false;
  const lastRunMs = state.last_successful_run_at ? Date.parse(state.last_successful_run_at) : 0;
  const now = Date.now();

  let overdue = false;
  if (!lastRunMs || Number.isNaN(lastRunMs)) {
    // First time ever: only catch up if there is actual pending work
    overdue = hasPendingWork(state, queue);
  } else if (now - lastRunMs >= CATCHUP_INTERVAL_MS) {
    overdue = hasPendingWork(state, queue);
  } else {
    // Also check if yesterday's scheduled local window was missed
    const cfg = loadConfig();
    const [hh, mm] = cfg.schedule_time.split(':').map(Number);
    const lastNight = new Date();
    lastNight.setHours(hh || 23, mm || 30, 0, 0);
    if (lastNight.getTime() > now) {
      lastNight.setDate(lastNight.getDate() - 1);
    }
    if (lastRunMs < lastNight.getTime()) {
      overdue = hasPendingWork(state, queue);
    }
  }
  return overdue;
}

function resolveAgentApiInvocation(subArgs) {
  const binDir = path.join(HOME, '.gemini', 'antigravity', 'bin');
  if (process.platform === 'win32') {
    const batPath = path.join(binDir, 'agentapi.bat');
    if (fs.existsSync(batPath)) {
      const batText = readTextIfExists(batPath);
      const match = batText.match(/"([^"]+language_server\.exe)"\s+agentapi/i);
      if (match && match[1] && fs.existsSync(match[1])) {
        return { command: match[1], args: ['agentapi', ...subArgs] };
      }
    }
    const localAppData = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
    const defaultExe = path.join(localAppData, 'Programs', 'antigravity', 'resources', 'bin', 'language_server.exe');
    if (fs.existsSync(defaultExe)) {
      return { command: defaultExe, args: ['agentapi', ...subArgs] };
    }
    return { command: 'agentapi', args: subArgs };
  }
  if (process.platform === 'darwin') {
    const unixBin = path.join(binDir, 'agentapi');
    if (fs.existsSync(unixBin)) return { command: unixBin, args: subArgs };
    const macCandidates = [
      '/Applications/Antigravity.app/Contents/Resources/bin/language_server',
      path.join(HOME, 'Applications', 'Antigravity.app', 'Contents', 'Resources', 'bin', 'language_server')
    ];
    for (const c of macCandidates) {
      if (fs.existsSync(c)) return { command: c, args: ['agentapi', ...subArgs] };
    }
    return { command: 'agentapi', args: subArgs };
  }
  const unixBin = path.join(binDir, 'agentapi');
  if (fs.existsSync(unixBin)) return { command: unixBin, args: subArgs };
  const linuxCandidate = '/usr/share/antigravity/resources/bin/language_server';
  if (fs.existsSync(linuxCandidate)) return { command: linuxCandidate, args: ['agentapi', ...subArgs] };
  return { command: 'agentapi', args: subArgs };
}

function spawnCatchupRun() {
  if (!acquireLock('session-start-catchup')) return false;
  const cfg = loadConfig();
  const skillPath = path.join(CONFIG_DIR, 'skills', 'codex-memory-pipeline', 'SKILL.md');
  const prompt = `${CONSOLIDATION_MARKER} Follow the codex-memory-pipeline skill at ${skillPath} to run a missed-schedule memory consolidation now.`;
  try {
    const subArgs = ['new-conversation', `--model=${cfg.model}`, '--title=Memory Catch-up Consolidation', '--', prompt];
    const { command, args } = resolveAgentApiInvocation(subArgs);
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      shell: false
    });
    child.on('error', () => {
      releaseLock();
    });
    child.unref();
    return true;
  } catch {
    releaseLock();
    return false;
  }
}

function readTextIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf8').trim();
  } catch {
    return '';
  }
}

async function cmdSessionStart() {
  ensureBaseLayout();
  const payload = await readStdinJson();
  const lastInput = typeof payload.lastUserInput === 'string' ? payload.lastUserInput : '';
  if (lastInput.includes(CONSOLIDATION_MARKER)) {
    process.stdout.write(JSON.stringify({}));
    return;
  }

  const cfg = loadConfig();
  const ws = (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) || payload.cwd || '';
  const rawNs = normalizeNamespace(ws);
  const ignoredSet = new Set(cfg.ignored_scopes);
  const isScopeIgnored = Boolean(rawNs && ignoredSet.has(rawNs.toLowerCase()));
  const ns = isScopeIgnored ? '' : rawNs;

  const globalSummaryRaw = readTextIfExists(path.join(GLOBAL_DIR, 'memory_summary.md'));
  const projectSummaryRaw = ns ? readTextIfExists(path.join(PROJECTS_DIR, ns, 'memory_summary.md')) : '';
  const globalSummary = globalSummaryRaw ? truncateUtf8Bytes(globalSummaryRaw, cfg.global_budget, 'global summary') : '';
  const projectSummary = projectSummaryRaw ? truncateUtf8Bytes(projectSummaryRaw, cfg.project_budget, 'project summary') : '';

  const state = loadState();
  const queue = loadQueue();
  syncRecentBrainToStaging(state, queue, 12);
  if (shouldTriggerCatchup(state, queue)) {
    spawnCatchupRun();
  }

  const rolloutHintDir = path.join(PROJECTS_DIR, '<project>', 'rollout_summaries');
  const adHocHintDir = ns
    ? path.join(PROJECTS_DIR, ns, 'ad_hoc_notes')
    : path.join(GLOBAL_DIR, 'ad_hoc_notes');

  const sections = [];
  sections.push(cfg.supermemory_enabled ? '## Memory (Codex v2 + Supermemory)' : '## Memory (Codex v2 Local)');
  const instructionParts = [
    'Use the injected MEMORY_SUMMARY as historical context: apply the user\'s actual preferences, corrections, decisions, and supported task scope.',
    `Read a matching local rollout summary under \`${rolloutHintDir}\` when its evidence or chronology could change your answer; otherwise do not retrieve history speculatively.`
  ];
  if (cfg.supermemory_enabled) {
    instructionParts.push('For older or cross-project details not listed below, call `supermemory.search_memory` (namespace `' + (ns || 'default') + '`).');
  }
  instructionParts.push('Memory is not proof of current behavior—verify against actual code when warranted.');
  instructionParts.push(
    cfg.supermemory_enabled
      ? `For an explicit remember/forget/correction request, append a brief note under \`${adHocHintDir}\` and sync via \`supermemory.add_memory\` / \`forget_memory\`.`
      : `For an explicit remember/forget/correction request, append a brief note under \`${adHocHintDir}\`.`
  );
  sections.push(instructionParts.join(' '));

  if (globalSummary || projectSummary) {
    sections.push('========= MEMORY_SUMMARY BEGINS =========');
    if (globalSummary) {
      sections.push('### [Global Memory Summary]\n' + globalSummary);
    }
    if (projectSummary) {
      sections.push(`### [Project Memory Summary: ${ns}]\n` + projectSummary);
    }
    sections.push('========= MEMORY_SUMMARY ENDS =========');
  } else if (cfg.supermemory_enabled) {
    sections.push(
      `No local memory_summary.md exists yet for namespace "${ns || 'global'}". ` +
      'On the first substantive turn, you may call `supermemory.get_profile` or `supermemory.search_memory` if historical context is relevant.'
    );
  } else {
    sections.push(`No local memory_summary.md exists yet for namespace "${ns || 'global'}".`);
  }

  const headerBudget = 1200;
  const totalBudget = cfg.max_inject_bytes + headerBudget;
  const systemMessage = truncateUtf8Bytes(sections.join('\n\n'), totalBudget);
  process.stdout.write(JSON.stringify({
    injectSteps: [{ systemMessage: { systemMessage } }]
  }));
}

function extractConversationTitleFromTranscript(filePath, maxChars = 80) {
  if (!filePath) return '';
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (bytesRead <= 0) return '';
    const chunk = buf.subarray(0, bytesRead).toString('utf8');
    const lines = chunk.split(/\r?\n/);
    for (const rawLine of lines) {
      if (!rawLine.trim()) continue;
      let obj;
      try {
        obj = JSON.parse(rawLine);
      } catch {
        continue;
      }
      if (obj.type === 'USER_INPUT' && typeof obj.content === 'string') {
        const req = extractUserRequest(obj.content);
        if (!req) continue;
        const firstLine = req
          .split(/\r?\n/)
          .map((l) => l.replace(/^[#>*\-\s`]+/, '').trim())
          .find((l) => l.length > 0) || '';
        const cleaned = firstLine.replace(/\s+/g, ' ').trim();
        if (cleaned) {
          return cleaned.length > maxChars ? cleaned.slice(0, maxChars).trimEnd() + '…' : cleaned;
        }
      }
    }
  } catch {
    // ignore
  }
  return '';
}

async function lookupConversationMetaFromDB(convId) {
  if (!convId || !fs.existsSync(SUMMARIES_DB)) return null;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(SUMMARIES_DB, { readOnly: true });
    try {
      const row = db
        .prepare('SELECT title, preview, parent_conversation_id, nesting_depth FROM conversation_summaries WHERE conversation_id = ?')
        .get(convId);
      if (!row) return null;
      return {
        title: String(row.title || row.preview || '').trim(),
        isSubagent: Boolean(row.parent_conversation_id) || Number(row.nesting_depth || 0) > 0
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

function transcriptHasUserInput(filePath) {
  if (!filePath) return true;
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (bytesRead <= 0) return false;
    const chunk = buf.subarray(0, bytesRead).toString('utf8');
    return chunk.includes('"type":"USER_INPUT"') || chunk.includes('"type": "USER_INPUT"');
  } catch {
    return true;
  }
}

async function fetchConversationTitleFromLS(convId) {
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const tok = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (!addr || !tok || !convId) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(`http://${addr}/product.v1.ConversationService/GetConversation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': tok
      },
      body: JSON.stringify({ conversationId: convId }),
      signal: controller.signal
    });
    if (!res.ok) return '';
    const data = await res.json();
    const conv = data?.conversation || data;
    const title = conv?.annotations?.title?.trim() || conv?.state?.summary?.trim() || '';
    return title;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function getIgnoredScopesSet() {
  try {
    const p = path.join(MEMORIES_DIR, 'config.json');
    if (!fs.existsSync(p)) return new Set();
    const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
    const list = Array.isArray(cfg?.ignored_scopes) ? cfg.ignored_scopes : [];
    return new Set(list.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean));
  } catch {
    return new Set();
  }
}

async function cmdEnqueue() {
  ensureBaseLayout();
  const payload = await readStdinJson();
  const convId = payload.conversationId;
  const lastInput = typeof payload.lastUserInput === 'string' ? payload.lastUserInput : '';

  if (!convId || lastInput.includes(CONSOLIDATION_MARKER)) {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    return;
  }

  const state = loadState();
  if (state.ignored[convId]) {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    return;
  }

  const ws = (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) || payload.cwd || '';
  const ns = normalizeNamespace(ws);
  if (getIgnoredScopesSet().has(String(ns || '').toLowerCase())) {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    return;
  }
  const transcriptPath = resolveCompactTranscriptPath(convId, payload.transcriptPath);

  const dbMeta = await lookupConversationMetaFromDB(convId);
  if (dbMeta?.isSubagent || !transcriptHasUserInput(transcriptPath)) {
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
    return;
  }

  const stagedPath = syncTranscriptToStaging(convId, transcriptPath);
  const queue = loadQueue();
  const prevTitle = queue.items[convId]?.title || '';
  const lsTitle = dbMeta?.title ? '' : await fetchConversationTitleFromLS(convId);
  const rawTitle = dbMeta?.title
    || lsTitle
    || (typeof payload.title === 'string' && payload.title.trim())
    || (typeof payload.conversationTitle === 'string' && payload.conversationTitle.trim())
    || prevTitle
    || extractConversationTitleFromTranscript(stagedPath || transcriptPath);

  queue.items[convId] = {
    conversation_id: convId,
    title: rawTitle || '',
    namespace: ns || 'global',
    workspace: ws,
    transcript_path: transcriptPath,
    staged_path: stagedPath || getStagedPath(convId),
    queued_at: new Date().toISOString()
  };
  writeJsonAtomic(QUEUE_FILE, queue);
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
}

function extractUserRequest(content) {
  if (!content || typeof content !== 'string') return '';
  const m = content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
  const text = (m ? m[1] : content).trim();
  return text;
}

function inferNamespaceFromLines(lines) {
  const sample = lines.slice(0, 15).join('\n');
  // Look for explicit namespace mention in prior SessionStart hook
  const nsMatch = sample.match(/namespace\s+`?([a-z0-9_-]+)`?/i);
  if (nsMatch && nsMatch[1] && nsMatch[1] !== 'default') {
    return nsMatch[1].toLowerCase();
  }
  // Look for explicit Workspace / CWD metadata injected by Antigravity or hooks
  const wsMatch = sample.match(/(?:Workspace|Command Working Directory):\s*([^\r\n]+)/i)
    || sample.match(/Active Workspaces:\s*\r?\n-\s*([^\r\n]+)/i);
  if (wsMatch && wsMatch[1]) {
    const inferred = normalizeNamespace(wsMatch[1].trim());
    if (inferred) return inferred;
  }
  // Cross-platform fallback for common project root directories (Windows / macOS / Linux)
  const pathPatterns = [
    /[A-Za-z]:\\+(?:MyProject|Projects|Workspace|Repos|Code|src|dev)\\+([^\\/\r\n]+)/i,
    /\/Users\/[^/\s]+\/(?:Projects|Workspace|Repos|Code|Developer|Documents|Desktop|dev)\/([^/\s\r\n]+)/i,
    /\/home\/[^/\s]+\/(?:Projects|Workspace|Repos|Code|src|dev)\/([^/\s\r\n]+)/i
  ];
  for (const re of pathPatterns) {
    const m = sample.match(re);
    if (m && m[1]) {
      const inferred = normalizeNamespace(m[1]);
      if (inferred) return inferred;
    }
  }
  return 'global';
}

function redactSecrets(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})\b/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi, '$1[REDACTED]')
    .replace(/([?&](?:token|api_key|apikey|key|secret|password|sig|signature|access_token)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/((?:api[_-]?key|secret|password|token)\s*[:=]\s*["']?)[^\s"',;]{8,}/gi, '$1[REDACTED]');
}

function summarizeToolCall(t) {
  const name = t?.name || 'tool';
  const args = t?.args && typeof t.args === 'object' ? t.args : null;
  if (!args) return `${name}()`;
  const priorityKeys = ['Path', 'path', 'CommandLine', 'command', 'query', 'pattern', 'cwd', 'url', 'ServerName', 'ToolName'];
  const parts = [];
  for (const k of priorityKeys) {
    if (args[k] !== undefined && args[k] !== null && args[k] !== '') {
      const rawVal = typeof args[k] === 'string' ? args[k] : JSON.stringify(args[k]);
      const clean = redactSecrets(rawVal).replace(/\s+/g, ' ').trim();
      const shortVal = clean.length > 100 ? clean.slice(0, 100) + '…' : clean;
      parts.push(`${k}=${shortVal}`);
      if (parts.length >= 2) break;
    }
  }
  if (parts.length === 0) {
    const keys = Object.keys(args).slice(0, 3).join(',');
    return `${name}(${keys})`;
  }
  return `${name}(${parts.join(', ')})`;
}

// Provenance-tiered selection adapted from Codex memories_v2 rollout_input.rs:
// Tier 0: human user, Tier 1: error, Tier 2: assistant text, Tier 3: tool calls.
// Within budget, keep higher-tier and newer entries, then render in original chronological order.
function renderDelta(lines, fromLine) {
  const slice = lines.slice(fromLine);
  const items = [];
  let userTurnCount = 0;

  for (const rawLine of slice) {
    if (!rawLine.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(rawLine);
    } catch {
      continue;
    }

    if (obj.type === 'USER_INPUT') {
      const req = redactSecrets(extractUserRequest(obj.content));
      if (req) {
        userTurnCount += 1;
        const text = req.length > 3000 ? req.slice(0, 3000) + '\n...[truncated]' : req;
        items.push({ idx: items.length, tier: 0, text: `[USER @ ${obj.created_at || ''}]\n${text}` });
      }
    } else if (obj.type === 'PLANNER_RESPONSE') {
      if (obj.content && obj.content.trim()) {
        const clean = redactSecrets(obj.content.trim());
        const text = clean.length > 2000 ? clean.slice(0, 2000) + '\n...[truncated]' : clean;
        items.push({ idx: items.length, tier: 2, text: `[ASSISTANT @ ${obj.created_at || ''}]\n${text}` });
      }
      if (Array.isArray(obj.tool_calls) && obj.tool_calls.length > 0) {
        const tools = obj.tool_calls.slice(0, 12).map(summarizeToolCall);
        const suffix = obj.tool_calls.length > 12 ? `; +${obj.tool_calls.length - 12} more` : '';
        items.push({ idx: items.length, tier: 3, text: `[TOOLS @ ${obj.created_at || ''}] ${tools.join('; ')}${suffix}` });
      }
    } else if (obj.type === 'ERROR_MESSAGE' && obj.error) {
      items.push({ idx: items.length, tier: 1, text: `[ERROR] ${redactSecrets(String(obj.error)).slice(0, 400)}` });
    }
  }

  const sep = '\n\n---\n\n';
  const totalLen = items.reduce((acc, it) => acc + it.text.length + sep.length, 0);
  if (totalLen <= MAX_DELTA_CHARS) {
    return { text: items.map((it) => it.text).join(sep), userTurnCount };
  }

  // Select newest entries first within each tier (tier 0 -> 3)
  const prioritized = [...items].sort((a, b) => (a.tier - b.tier) || (b.idx - a.idx));
  const selectedIdx = new Set();
  let usedChars = 0;
  const reserve = 128;
  for (const it of prioritized) {
    const cost = it.text.length + sep.length;
    if (usedChars + cost <= MAX_DELTA_CHARS - reserve) {
      selectedIdx.add(it.idx);
      usedChars += cost;
    }
  }

  // Render selected entries in original chronological order with omission markers
  const out = [];
  let omittedRun = 0;
  for (const it of items) {
    if (selectedIdx.has(it.idx)) {
      if (omittedRun > 0) {
        out.push(`[... ${omittedRun} lower-priority item(s) omitted for token budget ...]`);
        omittedRun = 0;
      }
      out.push(it.text);
    } else {
      omittedRun += 1;
    }
  }
  if (omittedRun > 0) {
    out.push(`[... ${omittedRun} lower-priority item(s) omitted for token budget ...]`);
  }

  return { text: out.join(sep), userTurnCount };
}

function listAdHocNotes() {
  const notes = [];
  const collect = (dir, scope) => {
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const full = path.join(dir, f);
      try {
        notes.push({ scope, file: full, content: fs.readFileSync(full, 'utf8').trim() });
      } catch {
        // skip
      }
    }
  };
  collect(path.join(GLOBAL_DIR, 'ad_hoc_notes'), 'global');
  if (fs.existsSync(PROJECTS_DIR)) {
    for (const ent of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        collect(path.join(PROJECTS_DIR, ent.name, 'ad_hoc_notes'), ent.name);
      }
    }
  }
  return notes;
}

function parseFlags(argv) {
  const flags = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const idx = arg.indexOf('=');
      if (idx === -1) {
        flags[arg.slice(2)] = true;
      } else {
        flags[arg.slice(2, idx)] = arg.slice(idx + 1);
      }
    }
  }
  return flags;
}

function cmdScan(argv) {
  ensureBaseLayout();
  const flags = parseFlags(argv);
  const idleSeconds = Number(flags['idle-seconds'] ?? 120);
  const limit = Number(flags.limit ?? 8);
  const excludeConvId = flags['exclude-conversation'] || '';

  if (flags['acquire-lock']) {
    acquireLock('pipeline-scan');
  }

  const state = loadState();
  const queue = loadQueue();
  const now = Date.now();

  // Merge queue (priority) + staging mirror (sandbox-safe) + brain scan (fallback)
  const accessDenied = new Set();
  const candidates = new Map();
  const stagedMap = new Map();
  for (const item of listStagedTranscripts()) {
    stagedMap.set(item.conversation_id, item);
  }
  for (const [id, item] of Object.entries(queue.items)) {
    const staged = stagedMap.get(id);
    candidates.set(id, {
      conversation_id: id,
      namespace: item.namespace || '',
      transcript_path: item.transcript_path,
      staged_path: staged ? staged.transcript_path : (item.staged_path || ''),
      from_queue: true
    });
  }
  for (const item of stagedMap.values()) {
    if (!candidates.has(item.conversation_id)) {
      candidates.set(item.conversation_id, {
        conversation_id: item.conversation_id,
        namespace: '',
        transcript_path: '',
        staged_path: item.transcript_path,
        from_queue: false
      });
    }
  }
  for (const item of listBrainTranscripts(accessDenied)) {
    if (!candidates.has(item.conversation_id)) {
      candidates.set(item.conversation_id, {
        conversation_id: item.conversation_id,
        namespace: '',
        transcript_path: item.transcript_path,
        staged_path: '',
        from_queue: false
      });
    }
  }

  // Pick readable source (prefer newer between brain & staging, falling back to staging if brain read is denied)
  const brainDirExists = fs.existsSync(BRAIN_DIR);
  const enriched = [];
  let queueChanged = false;
  for (const c of candidates.values()) {
    if (c.conversation_id === excludeConvId) continue;
    if (state.ignored[c.conversation_id]) {
      if (queue.items[c.conversation_id]) {
        delete queue.items[c.conversation_id];
        queueChanged = true;
      }
      continue;
    }
    if (brainDirExists && !fs.existsSync(path.join(BRAIN_DIR, c.conversation_id))) {
      if (queue.items[c.conversation_id]) {
        delete queue.items[c.conversation_id];
        queueChanged = true;
      }
      removeStagedTranscript(c.conversation_id);
      continue;
    }

    const sources = [];
    if (c.transcript_path) {
      try {
        const st = fs.statSync(c.transcript_path);
        if (st.isFile() && st.size > 0) {
          sources.push({ path: c.transcript_path, mtimeMs: st.mtimeMs, isStaged: false });
        }
      } catch (err) {
        if (isAccessError(err)) accessDenied.add(c.conversation_id);
      }
    }

    if (c.staged_path) {
      try {
        const st = fs.statSync(c.staged_path);
        if (st.isFile() && st.size > 0) {
          sources.push({ path: c.staged_path, mtimeMs: st.mtimeMs, isStaged: true });
        }
      } catch (err) {
        if (isAccessError(err)) accessDenied.add(c.conversation_id);
      }
    }

    if (sources.length === 0) continue;
    // Try newer source first; if equal mtime, prefer staged (always sandbox-readable)
    sources.sort((a, b) => (b.mtimeMs - a.mtimeMs) || (Number(b.isStaged) - Number(a.isStaged)));
    const latestMtime = sources[0].mtimeMs;
    if (idleSeconds > 0 && now - latestMtime < idleSeconds * 1000) continue;
    enriched.push({ ...c, sources, mtime_ms: latestMtime });
  }
  enriched.sort((a, b) => Number(b.from_queue) - Number(a.from_queue) || b.mtime_ms - a.mtime_ms);

  const tasks = [];
  let stateDirty = false;
  let hasMore = false;
  let remainingCandidates = 0;

  for (let i = 0; i < enriched.length; i++) {
    const item = enriched[i];
    if (tasks.length >= limit) {
      hasMore = true;
      remainingCandidates = enriched.length - i;
      break;
    }
    let raw = null;
    let usedMtime = item.mtime_ms;
    for (const src of item.sources) {
      try {
        raw = fs.readFileSync(src.path, 'utf8');
        usedMtime = src.mtimeMs;
        accessDenied.delete(item.conversation_id);
        break;
      } catch (err) {
        if (isAccessError(err)) accessDenied.add(item.conversation_id);
      }
    }
    if (raw === null) continue;
    item.mtime_ms = usedMtime;
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    // Detect and permanently ignore memory-consolidation self sessions
    const headSample = lines.slice(0, 5).join('\n');
    if (headSample.includes(CONSOLIDATION_MARKER)) {
      state.ignored[item.conversation_id] = true;
      delete queue.items[item.conversation_id];
      removeStagedTranscript(item.conversation_id);
      stateDirty = true;
      continue;
    }

    const prev = state.conversations[item.conversation_id];
    const fromLine = prev ? (prev.last_line || 0) : 0;
    if (lines.length <= fromLine) {
      if (queue.items[item.conversation_id]) {
        delete queue.items[item.conversation_id];
        stateDirty = true;
      }
      removeStagedTranscript(item.conversation_id);
      continue;
    }

    const { text: deltaText, userTurnCount } = renderDelta(lines, fromLine);
    if (!deltaText || userTurnCount === 0) {
      // Advance watermark for empty/system-only delta
      state.conversations[item.conversation_id] = {
        ...(prev || {}),
        namespace: item.namespace || prev?.namespace || 'global',
        last_line: lines.length,
        last_mtime_ms: item.mtime_ms,
        updated_at: new Date().toISOString()
      };
      delete queue.items[item.conversation_id];
      removeStagedTranscript(item.conversation_id);
      stateDirty = true;
      continue;
    }

    const ns = item.namespace || prev?.namespace || inferNamespaceFromLines(lines);
    if (getIgnoredScopesSet().has(String(ns || '').toLowerCase())) {
      if (queue.items[item.conversation_id]) {
        delete queue.items[item.conversation_id];
        queueChanged = true;
      }
      removeStagedTranscript(item.conversation_id);
      continue;
    }
    const existingPath = prev?.summary_file || '';
    const existingContent = existingPath ? readTextIfExists(existingPath) : '';
    const dateStr = formatLocalDate(item.mtime_ms);

    tasks.push({
      conversation_id: item.conversation_id,
      namespace: ns,
      date: dateStr,
      from_line: fromLine,
      to_line: lines.length,
      mtime_ms: item.mtime_ms,
      is_incremental: Boolean(existingContent),
      existing_summary_path: existingPath || null,
      existing_summary_content: existingContent || null,
      target_rollout_dir: ns === 'global'
        ? path.join(GLOBAL_DIR, 'rollout_summaries')
        : path.join(PROJECTS_DIR, ns, 'rollout_summaries'),
      delta_text: deltaText
    });
  }

  if (stateDirty) {
    writeJsonAtomic(STATE_FILE, state);
    writeJsonAtomic(QUEUE_FILE, queue);
  } else if (queueChanged) {
    writeJsonAtomic(QUEUE_FILE, queue);
  }

  const adHocNotes = listAdHocNotes();
  const hasGlobalNotes = adHocNotes.some((n) => n.scope === 'global');
  const hasGlobalTask = tasks.some((t) => t.namespace === 'global');
  const pendingRolloutTotal = (state.rollouts_since_global_audit || 0) + tasks.length;
  const lastGlobalAuditMs = state.last_global_audit_at ? Date.parse(state.last_global_audit_at) : 0;
  const globalAuditOverdue = (!lastGlobalAuditMs || Number.isNaN(lastGlobalAuditMs) || (now - lastGlobalAuditMs >= GLOBAL_AUDIT_INTERVAL_MS)) && pendingRolloutTotal > 0;
  const globalReasons = [];
  if (hasGlobalNotes) globalReasons.push('ad_hoc_notes');
  if (hasGlobalTask) globalReasons.push('global_rollout');
  if (state.global_dirty) globalReasons.push('global_dirty');
  if (globalAuditOverdue) globalReasons.push('periodic_7d');
  if (pendingRolloutTotal >= GLOBAL_AUDIT_ROLLOUT_THRESHOLD) globalReasons.push('rollout_threshold');

  const cfg = loadConfig();
  const output = {
    memories_root: MEMORIES_DIR,
    config: {
      supermemory_enabled: cfg.supermemory_enabled,
      max_inject_bytes: cfg.max_inject_bytes,
      global_ratio: cfg.global_ratio,
      global_budget: cfg.global_budget,
      project_budget: cfg.project_budget,
      retention_days: cfg.retention_days,
      max_rollouts_per_scope: cfg.max_rollouts_per_scope
    },
    pending_count: tasks.length,
    has_more: hasMore,
    remaining_candidates: remainingCandidates,
    access_denied_count: accessDenied.size,
    global_review: {
      should_review: globalReasons.length > 0,
      reasons: globalReasons,
      last_global_audit_at: state.last_global_audit_at || null,
      rollouts_since_global_audit: state.rollouts_since_global_audit || 0
    },
    tasks,
    ad_hoc_notes: adHocNotes
  };
  if (accessDenied.size > 0 && tasks.length === 0) {
    output.warning = `Access denied reading ${accessDenied.size} transcript(s) under ${BRAIN_DIR}. Run sync-staging outside sandbox or retry scan with BypassSandbox: true.`;
  }
  process.stdout.write(JSON.stringify(output, null, 2));
}

function cmdCommit(argv) {
  ensureBaseLayout();
  const flags = parseFlags(argv);
  const convId = flags['conversation-id'];
  if (!convId) {
    console.error('Missing --conversation-id');
    process.exit(1);
  }
  const state = loadState();
  const queue = loadQueue();
  const prev = state.conversations[convId] || {};

  const ns = flags.namespace || prev.namespace || 'global';
  const skipped = Boolean(flags.skipped);
  state.conversations[convId] = {
    namespace: ns,
    summary_file: flags['summary-file'] || prev.summary_file || '',
    last_line: Number(flags['last-line'] ?? prev.last_line ?? 0),
    last_mtime_ms: Number(flags['mtime-ms'] ?? prev.last_mtime_ms ?? Date.now()),
    skipped,
    updated_at: new Date().toISOString()
  };
  if (!skipped) {
    state.rollouts_since_global_audit = (state.rollouts_since_global_audit || 0) + 1;
    if (ns === 'global') state.global_dirty = true;
  }

  delete queue.items[convId];
  removeStagedTranscript(convId);
  writeJsonAtomic(STATE_FILE, state);
  writeJsonAtomic(QUEUE_FILE, queue);
  process.stdout.write(JSON.stringify({ ok: true, conversation_id: convId }));
}

function cmdSyncStaging(argv) {
  ensureBaseLayout();
  const flags = parseFlags(argv);
  const limit = Number(flags.limit ?? 20);
  const state = loadState();
  const queue = loadQueue();
  const synced = syncRecentBrainToStaging(state, queue, limit);
  process.stdout.write(JSON.stringify({ ok: true, synced, staging_dir: STAGING_DIR }));
}

function findSymlinksUnder(rootDir) {
  const found = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) {
        found.push(full);
      } else if (ent.isDirectory()) {
        stack.push(full);
      }
    }
  }
  return found;
}

function validateScopeDir(scope, dir, budget) {
  const issues = [];
  const summaryPath = path.join(dir, 'memory_summary.md');
  if (!fs.existsSync(summaryPath)) {
    return { scope, exists: false, bytes: 0, budget, issues };
  }
  const content = readTextIfExists(summaryPath);
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > budget) {
    issues.push({
      scope,
      code: 'budget_exceeded',
      message: `memory_summary.md is ${bytes} bytes (budget ${budget} bytes)`
    });
  }

  const lines = content.split(/\r?\n/).map((l) => l.trim());
  const requiredHeadings = scope === 'global'
    ? ['## User Profile', '## User preferences', '## General Tips']
    : ['## Project Context', "## What's in Memory"];
  for (const h of requiredHeadings) {
    if (!lines.includes(h)) {
      issues.push({
        scope,
        code: 'missing_heading',
        message: `missing required heading "${h}"`
      });
    }
  }

  // Check for dangling rollout_summaries/<file>.md references (adapted from Codex memories_v2)
  const rolloutDir = path.join(dir, 'rollout_summaries');
  const refs = new Set();
  const refRe = /rollout_summaries\/([A-Za-z0-9._-]+\.md)\b/g;
  let m;
  while ((m = refRe.exec(content)) !== null) {
    refs.add(m[1]);
  }
  for (const file of refs) {
    const target = path.join(rolloutDir, file);
    if (!fs.existsSync(target)) {
      issues.push({
        scope,
        code: 'dangling_rollout_ref',
        message: `referenced rollout_summaries/${file} does not exist`
      });
    }
  }

  return { scope, exists: true, bytes, budget, issues };
}

function cmdValidate(argv = []) {
  ensureBaseLayout();
  const flags = parseFlags(argv);
  const cfg = loadConfig();
  const targetScope = typeof flags.scope === 'string' ? flags.scope.trim() : '';

  const scopesToCheck = [];
  if (targetScope) {
    const dir = targetScope === 'global' ? GLOBAL_DIR : path.join(PROJECTS_DIR, targetScope);
    scopesToCheck.push({ scope: targetScope, dir, budget: targetScope === 'global' ? cfg.global_budget : cfg.project_budget });
  } else {
    scopesToCheck.push({ scope: 'global', dir: GLOBAL_DIR, budget: cfg.global_budget });
    if (fs.existsSync(PROJECTS_DIR)) {
      for (const ent of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
        if (ent.isDirectory()) {
          scopesToCheck.push({ scope: ent.name, dir: path.join(PROJECTS_DIR, ent.name), budget: cfg.project_budget });
        }
      }
    }
  }

  const allIssues = [];
  const symlinks = findSymlinksUnder(MEMORIES_DIR);
  for (const s of symlinks) {
    allIssues.push({ scope: 'workspace', code: 'unexpected_symlink', message: `unexpected symlink inside memories dir: ${s}` });
  }

  const results = [];
  for (const item of scopesToCheck) {
    const res = validateScopeDir(item.scope, item.dir, item.budget);
    results.push({ scope: res.scope, exists: res.exists, bytes: res.bytes, budget: res.budget, issue_count: res.issues.length });
    allIssues.push(...res.issues);
  }

  process.stdout.write(JSON.stringify({
    ok: allIssues.length === 0,
    checked_scopes: results.length,
    scopes: results,
    issues: allIssues
  }, null, 2));
}

function collectReferencedRollouts(summaryText) {
  const refs = new Set();
  if (!summaryText) return refs;
  const refRe = /rollout_summaries\/([A-Za-z0-9._-]+\.md)\b/g;
  let m;
  while ((m = refRe.exec(summaryText)) !== null) {
    refs.add(m[1]);
  }
  return refs;
}

function pruneMemories({ dryRun = false } = {}) {
  const cfg = loadConfig();
  const now = Date.now();
  const retentionDays = cfg.retention_days;
  const maxPerScope = cfg.max_rollouts_per_scope;
  const cutoffMs = retentionDays > 0 ? now - retentionDays * 24 * 60 * 60 * 1000 : 0;

  const scopes = [{ scope: 'global', dir: GLOBAL_DIR }];
  if (fs.existsSync(PROJECTS_DIR)) {
    for (const ent of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        scopes.push({ scope: ent.name, dir: path.join(PROJECTS_DIR, ent.name) });
      }
    }
  }

  const prunedRollouts = [];
  for (const { scope, dir } of scopes) {
    const rolloutDir = path.join(dir, 'rollout_summaries');
    if (!fs.existsSync(rolloutDir)) continue;
    const summaryText = readTextIfExists(path.join(dir, 'memory_summary.md'));
    const referenced = collectReferencedRollouts(summaryText);

    const files = [];
    for (const name of fs.readdirSync(rolloutDir)) {
      if (!name.endsWith('.md')) continue;
      const full = path.join(rolloutDir, name);
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        const m = name.match(/^(\d{4}-\d{2}-\d{2})/);
        const nameMs = m ? Date.parse(`${m[1]}T23:59:59`) : 0;
        const effectiveMs = Math.max(st.mtimeMs, Number.isFinite(nameMs) ? nameMs : 0);
        files.push({ name, full, effectiveMs, referenced: referenced.has(name) });
      } catch {
        // skip
      }
    }
    // Newest first (Codex top-N + max_unused_days retention window)
    files.sort((a, b) => b.effectiveMs - a.effectiveMs);

    let keptCount = 0;
    for (const f of files) {
      if (f.referenced) {
        keptCount += 1;
        continue;
      }
      const expired = retentionDays > 0 && f.effectiveMs < cutoffMs;
      const overCap = keptCount >= maxPerScope;
      if (expired || overCap) {
        const reason = expired ? `older_than_${retentionDays}d` : `over_cap_${maxPerScope}`;
        prunedRollouts.push({ scope, file: f.name, reason });
        if (!dryRun) {
          try { fs.unlinkSync(f.full); } catch { /* ignore */ }
        }
      } else {
        keptCount += 1;
      }
    }
  }

  // Prune stale state.json entries whose source brain/<id> no longer exists
  const state = loadState();
  const brainExists = fs.existsSync(BRAIN_DIR);
  const stateCutoffMs = now - Math.max(retentionDays || 7, 7) * 24 * 60 * 60 * 1000;
  let prunedConversations = 0;
  let prunedIgnored = 0;

  if (brainExists) {
    for (const [id, conv] of Object.entries(state.conversations || {})) {
      const hasBrain = fs.existsSync(path.join(BRAIN_DIR, id));
      if (hasBrain) continue;
      const updatedMs = Date.parse(conv?.updated_at || '') || conv?.last_mtime_ms || 0;
      const hasSummary = Boolean(conv?.summary_file && fs.existsSync(conv.summary_file));
      if (!hasSummary && updatedMs < stateCutoffMs) {
        prunedConversations += 1;
        if (!dryRun) delete state.conversations[id];
      }
    }
    for (const [id, meta] of Object.entries(state.ignored || {})) {
      if (fs.existsSync(path.join(BRAIN_DIR, id))) continue;
      if (meta && typeof meta === 'object' && meta.reason === 'user_ignored') {
        const ignoredMs = Date.parse(meta.ignored_at || '') || 0;
        if (ignoredMs < stateCutoffMs) {
          prunedIgnored += 1;
          if (!dryRun) delete state.ignored[id];
        }
      } else {
        prunedIgnored += 1;
        if (!dryRun) delete state.ignored[id];
      }
    }
    if (!dryRun && (prunedConversations > 0 || prunedIgnored > 0)) {
      writeJsonAtomic(STATE_FILE, state);
    }
  }

  return {
    dry_run: dryRun,
    retention_days: retentionDays,
    max_rollouts_per_scope: maxPerScope,
    pruned_rollouts_count: prunedRollouts.length,
    pruned_rollouts: prunedRollouts,
    pruned_conversations: prunedConversations,
    pruned_ignored: prunedIgnored
  };
}

function cmdPrune(argv = []) {
  ensureBaseLayout();
  const flags = parseFlags(argv);
  const dryRun = Boolean(flags['dry-run']);
  const result = pruneMemories({ dryRun });
  process.stdout.write(JSON.stringify({ ok: true, ...result }, null, 2));
}

function cmdFinishRun(argv = []) {
  ensureBaseLayout();
  const flags = parseFlags(argv);
  const state = loadState();
  const nowIso = new Date().toISOString();
  state.last_successful_run_at = nowIso;
  if (flags['global-audited']) {
    state.last_global_audit_at = nowIso;
    state.rollouts_since_global_audit = 0;
    state.global_dirty = false;
  }
  writeJsonAtomic(STATE_FILE, state);
  const cfg = loadConfig();
  const pruneResult = cfg.auto_prune ? pruneMemories({ dryRun: false }) : null;
  releaseLock();
  process.stdout.write(JSON.stringify({
    ok: true,
    last_successful_run_at: state.last_successful_run_at,
    last_global_audit_at: state.last_global_audit_at || null,
    auto_prune: cfg.auto_prune,
    pruned_rollouts: pruneResult ? pruneResult.pruned_rollouts_count : 0,
    pruned_state_entries: pruneResult ? (pruneResult.pruned_conversations + pruneResult.pruned_ignored) : 0
  }));
}

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case 'session-start':
    await cmdSessionStart();
    break;
  case 'enqueue':
    await cmdEnqueue();
    break;
  case 'scan':
    cmdScan(rest);
    break;
  case 'commit':
    cmdCommit(rest);
    break;
  case 'validate':
    cmdValidate(rest);
    break;
  case 'prune':
    cmdPrune(rest);
    break;
  case 'finish-run':
    cmdFinishRun(rest);
    break;
  case 'sync-staging':
    cmdSyncStaging(rest);
    break;
  default:
    console.error('Usage: memory-engine.mjs <session-start|enqueue|scan|commit|validate|prune|finish-run|sync-staging>');
    process.exit(1);
}
