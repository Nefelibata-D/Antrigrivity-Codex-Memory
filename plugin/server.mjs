#!/usr/bin/env node
/**
 * Antigravity MCP App Server — Codex v2 + Supermemory Dashboard
 * Exposes `open_memory_dashboard` with global (left sidebar) + aux_pane entrypoints,
 * and app-only data tools (visibility: ["app"]) so they add zero model token overhead.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import readline from 'node:readline';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'dist', 'dashboard.html');
const PLUGIN_JSON_PATH = path.join(__dirname, 'plugin.json');
const GITHUB_REPO = 'Nefelibata-D/Antrigrivity-Codex-Memory';
const APP_URI = 'ui://memory/dashboard.html';

const HOME = os.homedir();
const CONFIG_DIR = path.join(HOME, '.gemini', 'config');
const MEMORIES_DIR = path.join(CONFIG_DIR, 'memories');
const GLOBAL_DIR = path.join(MEMORIES_DIR, 'global');
const PROJECTS_DIR = path.join(MEMORIES_DIR, 'projects');
const STATE_FILE = path.join(MEMORIES_DIR, 'state.json');
const QUEUE_FILE = path.join(MEMORIES_DIR, 'queue.json');
const RECALL_CACHE_FILE = path.join(MEMORIES_DIR, 'recall_cache.json');
const LOCK_FILE = path.join(MEMORIES_DIR, 'consolidation.lock');
const CONFIG_FILE = path.join(MEMORIES_DIR, 'config.json');
const STAGING_DIR = path.join(MEMORIES_DIR, 'staging');
const BRAIN_DIR = path.join(HOME, '.gemini', 'antigravity', 'brain');
const ENGINE_SCRIPT = path.join(CONFIG_DIR, 'scripts', 'memory-engine.mjs');
const SUMMARIES_DB = path.join(HOME, '.gemini', 'antigravity', 'conversation_summaries.db');
const MCP_CONFIG_FILE = path.join(CONFIG_DIR, 'mcp_config.json');
const MCP_SCHEMAS_DIR = path.join(HOME, '.gemini', 'antigravity', 'mcp', 'supermemory');
const SIDECAR_FILE = path.join(CONFIG_DIR, 'sidecars', 'nightly-memory-consolidation', 'sidecar.json');

const CONSOLIDATION_MARKER = '[CODEX-MEMORY-CONSOLIDATION]';
const DEFAULT_CONFIG = {
  supermemory_enabled: true,
  schedule_time: '23:30',
  model: 'gemini-4-hydrogen-medium',
  max_inject_bytes: 8900,
  global_ratio: 33,
  auto_prune: true,
  retention_days: 7,
  max_rollouts_per_scope: 20,
  auto_check_update: true,
  consolidation_toast: true,
  language: 'zh',
  ignored_scopes: []
};
const LOCK_TTL_MS = 30 * 60 * 1000;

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
  const language = raw.language === 'en' ? 'en' : 'zh';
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
    auto_check_update: typeof raw.auto_check_update === 'boolean' ? raw.auto_check_update : DEFAULT_CONFIG.auto_check_update,
    consolidation_toast: typeof raw.consolidation_toast === 'boolean' ? raw.consolidation_toast : DEFAULT_CONFIG.consolidation_toast,
    language,
    ignored_scopes: Array.isArray(raw.ignored_scopes)
      ? [...new Set(raw.ignored_scopes.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))]
      : []
  };
}

function saveConfig(patch = {}) {
  const cur = loadConfig();
  const nextIgnoredScopes = Array.isArray(patch.ignored_scopes)
    ? [...new Set(patch.ignored_scopes.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))]
    : cur.ignored_scopes;
  const next = {
    supermemory_enabled: typeof patch.supermemory_enabled === 'boolean' ? patch.supermemory_enabled : cur.supermemory_enabled,
    schedule_time: typeof patch.schedule_time === 'string' && /^\d{2}:\d{2}$/.test(patch.schedule_time) ? patch.schedule_time : cur.schedule_time,
    model: typeof patch.model === 'string' && patch.model.trim() ? patch.model.trim() : cur.model,
    max_inject_bytes: Number.isFinite(Number(patch.max_inject_bytes))
      ? Math.max(3000, Math.min(32000, Math.round(Number(patch.max_inject_bytes))))
      : cur.max_inject_bytes,
    global_ratio: Number.isFinite(Number(patch.global_ratio))
      ? Math.max(10, Math.min(80, Math.round(Number(patch.global_ratio))))
      : cur.global_ratio,
    auto_prune: typeof patch.auto_prune === 'boolean' ? patch.auto_prune : cur.auto_prune,
    retention_days: patch.retention_days !== undefined && Number.isFinite(Number(patch.retention_days))
      ? Math.max(0, Math.min(365, Math.round(Number(patch.retention_days))))
      : cur.retention_days,
    max_rollouts_per_scope: patch.max_rollouts_per_scope !== undefined && Number.isFinite(Number(patch.max_rollouts_per_scope))
      ? Math.max(5, Math.min(200, Math.round(Number(patch.max_rollouts_per_scope))))
      : cur.max_rollouts_per_scope,
    auto_check_update: typeof patch.auto_check_update === 'boolean' ? patch.auto_check_update : cur.auto_check_update,
    consolidation_toast: typeof patch.consolidation_toast === 'boolean' ? patch.consolidation_toast : cur.consolidation_toast,
    language: patch.language === 'en' || patch.language === 'zh' ? patch.language : cur.language,
    ignored_scopes: nextIgnoredScopes
  };
  writeJsonAtomic(CONFIG_FILE, next);
  try {
    if (fs.existsSync(SIDECAR_FILE)) {
      const sc = readJsonSafe(SIDECAR_FILE, null);
      if (sc && Array.isArray(sc.args)) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
        const [hh, mm] = next.schedule_time.split(':');
        if (sc.args.length > 0 && typeof sc.args[0] === 'string' && sc.args[0].includes('CRON_TZ=')) {
          sc.args[0] = `CRON_TZ=${tz} ${Number(mm)} ${Number(hh)} * * *`;
        }
        const mIdx = sc.args.findIndex((a) => typeof a === 'string' && a.startsWith('--model='));
        if (mIdx !== -1) sc.args[mIdx] = `--model=${next.model}`;
        sc.description = `Every night at ${next.schedule_time} (${tz}), runs the offline memory consolidation pipeline.`;
        writeJsonAtomic(SIDECAR_FILE, sc);
      }
    }
  } catch {
    // ignore sidecar sync errors
  }
  return loadConfig();
}

function detectSupermemoryMcp() {
  const mcpCfg = readJsonSafe(MCP_CONFIG_FILE, {});
  const servers = mcpCfg.mcpServers || {};
  const entry = servers.supermemory || servers['supermemory-mcp'] || null;
  const configured = Boolean(entry);
  const schemaCount = fs.existsSync(MCP_SCHEMAS_DIR)
    ? fs.readdirSync(MCP_SCHEMAS_DIR).filter((f) => f.endsWith('.json')).length
    : 0;
  const transport = entry?.serverUrl || entry?.url
    ? 'remote'
    : entry?.command
      ? 'stdio'
      : 'unknown';
  const endpoint = entry?.serverUrl || entry?.url || entry?.command || '';
  return {
    configured,
    connected: configured && schemaCount > 0,
    schema_count: schemaCount,
    transport,
    endpoint,
    config_path: MCP_CONFIG_FILE
  };
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function readTextSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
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

function isSafeSegment(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9._-]+$/.test(name) && !name.includes('..');
}

function getScopeDir(scope) {
  if (scope === 'global') return GLOBAL_DIR;
  if (!isSafeSegment(scope)) throw new Error('Invalid scope name');
  return path.join(PROJECTS_DIR, scope);
}

function listScopes() {
  const scopes = ['global'];
  if (fs.existsSync(PROJECTS_DIR)) {
    for (const ent of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
      if (ent.isDirectory() && isSafeSegment(ent.name)) {
        scopes.push(ent.name);
      }
    }
  }
  return scopes;
}

function extractTitleFromTranscript(filePath, maxChars = 80) {
  if (!filePath) return '';
  try {
    if (!fs.existsSync(filePath)) return '';
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (bytesRead <= 0) return '';
    const lines = buf.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      if (!rawLine.trim()) continue;
      let obj;
      try {
        obj = JSON.parse(rawLine);
      } catch {
        continue;
      }
      if (obj.type === 'USER_INPUT' && typeof obj.content === 'string') {
        const m = obj.content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
        const text = (m ? m[1] : obj.content).trim();
        if (!text) continue;
        const firstLine = text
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

async function fetchConversationMetaFromDB(convIds) {
  const map = new Map();
  if (!Array.isArray(convIds) || convIds.length === 0 || !fs.existsSync(SUMMARIES_DB)) return map;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(SUMMARIES_DB, { readOnly: true });
    try {
      const stmt = db.prepare(
        'SELECT conversation_id, title, preview, parent_conversation_id, nesting_depth FROM conversation_summaries WHERE conversation_id = ?'
      );
      for (const id of convIds) {
        if (!id) continue;
        const row = stmt.get(id);
        if (row) {
          map.set(id, {
            title: String(row.title || row.preview || '').trim(),
            isSubagent: Boolean(row.parent_conversation_id) || Number(row.nesting_depth || 0) > 0
          });
        }
      }
    } finally {
      db.close();
    }
  } catch {
    // ignore sqlite failure
  }
  return map;
}

async function fetchConversationTitlesFromLS(convIds) {
  const map = new Map();
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const tok = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (!addr || !tok || !Array.isArray(convIds) || convIds.length === 0) return map;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(`http://${addr}/product.v1.ConversationService/ListConversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': tok
      },
      body: JSON.stringify({ pageSize: 100, includeArchived: true }),
      signal: controller.signal
    });
    if (res.ok) {
      const data = await res.json();
      for (const c of data?.conversations || []) {
        const t = c?.annotations?.title?.trim() || c?.state?.summary?.trim() || '';
        if (c?.id && t) map.set(c.id, t);
      }
    }
  } catch {
    // ignore LS lookup failure
  } finally {
    clearTimeout(timer);
  }
  return map;
}

function resolveConversationTitle(item, dbMetaMap, lsTitleMap) {
  const id = item?.conversation_id || '';
  const dbTitle = id ? dbMetaMap?.get(id)?.title : '';
  if (dbTitle) return dbTitle;
  if (id && lsTitleMap?.has(id)) return lsTitleMap.get(id);
  if (item?.title && String(item.title).trim()) return String(item.title).trim();
  const candidates = [
    item?.staged_path,
    id ? path.join(STAGING_DIR, `${id}.jsonl`) : '',
    item?.transcript_path,
    id ? path.join(BRAIN_DIR, id, '.system_generated', 'logs', 'transcript.jsonl') : ''
  ].filter(Boolean);
  for (const p of candidates) {
    const t = extractTitleFromTranscript(p);
    if (t) return t;
  }
  return id;
}

function runPruneEngine({ dryRun = true } = {}) {
  const empty = {
    dry_run: dryRun,
    retention_days: loadConfig().retention_days,
    max_rollouts_per_scope: loadConfig().max_rollouts_per_scope,
    pruned_rollouts_count: 0,
    pruned_conversations: 0,
    pruned_ignored: 0,
    by_scope: []
  };
  if (!fs.existsSync(ENGINE_SCRIPT)) return empty;
  try {
    const args = [ENGINE_SCRIPT, 'prune'];
    if (dryRun) args.push('--dry-run');
    const raw = execFileSync(process.execPath, args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000
    });
    const parsed = JSON.parse(raw);
    const scopeMap = new Map();
    for (const item of parsed.pruned_rollouts || []) {
      const s = item.scope || 'global';
      const cur = scopeMap.get(s) || { scope: s, count: 0, expired: 0, over_cap: 0 };
      cur.count += 1;
      if (String(item.reason || '').startsWith('over_cap')) cur.over_cap += 1;
      else cur.expired += 1;
      scopeMap.set(s, cur);
    }
    const by_scope = [...scopeMap.values()].sort((a, b) => b.count - a.count);
    return {
      dry_run: Boolean(parsed.dry_run),
      retention_days: Number(parsed.retention_days ?? empty.retention_days),
      max_rollouts_per_scope: Number(parsed.max_rollouts_per_scope ?? empty.max_rollouts_per_scope),
      pruned_rollouts_count: Number(parsed.pruned_rollouts_count || 0),
      pruned_conversations: Number(parsed.pruned_conversations || 0),
      pruned_ignored: Number(parsed.pruned_ignored || 0),
      by_scope
    };
  } catch {
    return empty;
  }
}

function getLockStatus() {
  const lock = readJsonSafe(LOCK_FILE, null);
  if (!lock || !lock.started_at) return { active: false, stale: false, lock: null };
  const age = Date.now() - Date.parse(lock.started_at);
  const active = Number.isFinite(age) && age >= 0 && age < LOCK_TTL_MS;
  return { active, stale: !active, lock };
}

function unwrapToolArg(val) {
  if (typeof val !== 'string') return val ?? '';
  try {
    return JSON.parse(val);
  } catch {
    return val;
  }
}

function parseTranscriptRecall(tPath, stat) {
  const rec = {
    mtime_ms: stat.mtimeMs,
    size: stat.size,
    is_consolidation: false,
    is_subagent: false,
    injected: false,
    rollout_read: 0,
    sm_search: 0,
    sm_profile: 0,
    sm_add: 0,
    sm_forget: 0
  };
  let text = '';
  try {
    text = fs.readFileSync(tPath, 'utf8');
  } catch {
    rec.is_subagent = true;
    return rec;
  }

  let hasUserInput = false;
  const lines = text.split(/\r?\n/);

  for (const raw of lines) {
    if (!raw.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      continue;
    }

    if (obj.type === 'USER_INPUT' && typeof obj.content === 'string') {
      if (!hasUserInput) {
        hasUserInput = true;
        if (obj.content.includes(CONSOLIDATION_MARKER)) {
          rec.is_consolidation = true;
        }
      }
      continue;
    }

    if (obj.type === 'SYSTEM_MESSAGE' && typeof obj.content === 'string') {
      if (obj.content.includes('========= MEMORY_SUMMARY BEGINS =========')) {
        rec.injected = true;
      }
      continue;
    }

    if (obj.type === 'PLANNER_RESPONSE' && Array.isArray(obj.tool_calls)) {
      for (const tc of obj.tool_calls) {
        const name = tc?.name || '';
        const args = tc?.args || {};
        if (name === 'read_file') {
          const rawPath = String(unwrapToolArg(args.Path ?? args.path ?? '')).replace(/\\/g, '/');
          if (/\/memories\/(?:projects\/[^/]+\/)?rollout_summaries\/[^/]+\.md$/i.test(rawPath)) {
            rec.rollout_read += 1;
          }
          continue;
        }
        let smTool = '';
        if (name === 'call_mcp_tool') {
          const srv = String(unwrapToolArg(args.ServerName ?? ''));
          if (srv === 'supermemory') smTool = String(unwrapToolArg(args.ToolName ?? ''));
        } else if (name.startsWith('mcp_supermemory_')) {
          smTool = name.slice('mcp_supermemory_'.length);
        }
        if (smTool === 'search_memory') rec.sm_search += 1;
        else if (smTool === 'get_profile') rec.sm_profile += 1;
        else if (smTool === 'add_memory') rec.sm_add += 1;
        else if (smTool === 'forget_memory') rec.sm_forget += 1;
      }
    }
  }

  if (!hasUserInput) {
    rec.is_subagent = true;
  }
  return rec;
}

function computeRecallStats() {
  const emptyWindow = () => ({
    total_sessions: 0,
    injected_sessions: 0,
    injection_rate: 0,
    active_recall_sessions: 0,
    active_recall_rate: 0,
    rollout_read_sessions: 0,
    rollout_read_calls: 0,
    sm_search_sessions: 0,
    sm_search_calls: 0,
    sm_profile_sessions: 0,
    sm_write_sessions: 0,
    sm_write_calls: 0
  });
  const result = {
    windows: { '14d': emptyWindow(), '30d': emptyWindow(), all: emptyWindow() }
  };
  if (!fs.existsSync(BRAIN_DIR)) return result;

  const rawCache = readJsonSafe(RECALL_CACHE_FILE, { version: 2, entries: {} });
  const cacheEntries = rawCache && rawCache.version === 2 && rawCache.entries && typeof rawCache.entries === 'object'
    ? { ...rawCache.entries }
    : {};
  let cacheDirty = false;
  const liveIds = new Set();
  const records = [];

  let dirs = [];
  try {
    dirs = fs.readdirSync(BRAIN_DIR, { withFileTypes: true }).filter((e) => e.isDirectory());
  } catch {
    return result;
  }

  for (const ent of dirs) {
    const id = ent.name;
    const tPath = path.join(BRAIN_DIR, id, '.system_generated', 'logs', 'transcript.jsonl');
    let stat;
    try {
      stat = fs.statSync(tPath);
      if (!stat.isFile() || stat.size === 0) continue;
    } catch {
      continue;
    }
    liveIds.add(id);
    let rec = cacheEntries[id];
    if (!rec || rec.mtime_ms !== stat.mtimeMs || rec.size !== stat.size) {
      rec = parseTranscriptRecall(tPath, stat);
      cacheEntries[id] = rec;
      cacheDirty = true;
    }
    if (rec.is_consolidation || rec.is_subagent) continue;
    records.push(rec);
  }

  for (const cachedId of Object.keys(cacheEntries)) {
    if (!liveIds.has(cachedId)) {
      delete cacheEntries[cachedId];
      cacheDirty = true;
    }
  }
  if (cacheDirty) {
    try {
      writeJsonAtomic(RECALL_CACHE_FILE, { version: 2, entries: cacheEntries });
    } catch {
      // ignore cache write failure
    }
  }

  const now = Date.now();
  const cut14 = now - 14 * 24 * 60 * 60 * 1000;
  const cut30 = now - 30 * 24 * 60 * 60 * 1000;

  for (const r of records) {
    const ts = r.mtime_ms || 0;
    const isActiveRecall = r.rollout_read > 0 || r.sm_search > 0 || r.sm_profile > 0;
    const isWrite = r.sm_add > 0 || r.sm_forget > 0;
    const targets = ['all'];
    if (ts >= cut30) targets.push('30d');
    if (ts >= cut14) targets.push('14d');

    for (const key of targets) {
      const w = result.windows[key];
      w.total_sessions += 1;
      if (r.injected) w.injected_sessions += 1;
      if (isActiveRecall) w.active_recall_sessions += 1;
      if (r.rollout_read > 0) {
        w.rollout_read_sessions += 1;
        w.rollout_read_calls += r.rollout_read;
      }
      if (r.sm_search > 0) {
        w.sm_search_sessions += 1;
        w.sm_search_calls += r.sm_search;
      }
      if (r.sm_profile > 0) {
        w.sm_profile_sessions += 1;
      }
      if (isWrite) {
        w.sm_write_sessions += 1;
        w.sm_write_calls += r.sm_add + r.sm_forget;
      }
    }
  }

  for (const w of Object.values(result.windows)) {
    w.injection_rate = w.total_sessions > 0 ? Math.round((w.injected_sessions / w.total_sessions) * 1000) / 10 : 0;
    w.active_recall_rate = w.total_sessions > 0 ? Math.round((w.active_recall_sessions / w.total_sessions) * 1000) / 10 : 0;
  }

  return result;
}

async function getOverview() {
  ensureDir(GLOBAL_DIR);
  ensureDir(PROJECTS_DIR);
  const state = readJsonSafe(STATE_FILE, { last_successful_run_at: null, conversations: {} });
  const queue = readJsonSafe(QUEUE_FILE, { items: {} });
  const lockStatus = getLockStatus();

  // Build daily activity map across all project rollouts (for sparklines + 53-week heatmap)
  const activityByDate = {};
  const trendDays = 14;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dayMap = new Map();
  const daily_trend = [];
  for (let i = trendDays - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const key = `${yyyy}-${mm}-${dd}`;
    const entry = { date: key, label: `${mm}/${dd}`, rollouts: 0, bytes: 0 };
    dayMap.set(key, entry);
    daily_trend.push(entry);
  }

  const cfg = loadConfig();
  const scopes = listScopes().map((name) => {
    const dir = getScopeDir(name);
    const summaryText = readTextSafe(path.join(dir, 'memory_summary.md'));
    const rolloutDir = path.join(dir, 'rollout_summaries');
    const notesDir = path.join(dir, 'ad_hoc_notes');
    let rolloutCount = 0;
    if (fs.existsSync(rolloutDir)) {
      const files = fs.readdirSync(rolloutDir).filter((f) => f.endsWith('.md'));
      rolloutCount = files.length;
      for (const f of files) {
        try {
          const stat = fs.statSync(path.join(rolloutDir, f));
          const m = f.match(/^(\d{4}-\d{2}-\d{2})/);
          const dateKey = m ? m[1] : stat.mtime.toISOString().slice(0, 10);
          const bucket = dayMap.get(dateKey);
          if (bucket) {
            bucket.rollouts += 1;
            bucket.bytes += stat.size;
          }
          if (!activityByDate[dateKey]) {
            activityByDate[dateKey] = { rollouts: 0, bytes: 0 };
          }
          activityByDate[dateKey].rollouts += 1;
          activityByDate[dateKey].bytes += stat.size;
        } catch {
          // ignore
        }
      }
    }
    const noteCount = fs.existsSync(notesDir)
      ? fs.readdirSync(notesDir).filter((f) => f.endsWith('.md')).length
      : 0;
    return {
      name,
      bytes: Buffer.byteLength(summaryText, 'utf8'),
      budget: name === 'global' ? cfg.global_budget : cfg.project_budget,
      rollout_count: rolloutCount,
      note_count: noteCount
    };
  });

  const ignoredScopesSet = new Set((cfg.ignored_scopes || []).map((s) => s.toLowerCase()));
  if (fs.existsSync(BRAIN_DIR) && queue.items && typeof queue.items === 'object') {
    let qPruned = false;
    for (const id of Object.keys(queue.items)) {
      if (!fs.existsSync(path.join(BRAIN_DIR, id))) {
        delete queue.items[id];
        qPruned = true;
        const sf = path.join(STAGING_DIR, `${id}.jsonl`);
        if (fs.existsSync(sf)) {
          try { fs.unlinkSync(sf); } catch {}
        }
      }
    }
    if (qPruned) {
      try { writeJsonAtomic(QUEUE_FILE, queue); } catch {}
    }
  }
  const rawQueueItems = Object.values(queue.items || {});
  if (fs.existsSync(BRAIN_DIR) && state.ignored && typeof state.ignored === 'object') {
    let pruned = false;
    for (const [id, meta] of Object.entries(state.ignored)) {
      if (meta && typeof meta === 'object' && meta.reason === 'user_ignored') {
        const brainExists = fs.existsSync(path.join(BRAIN_DIR, id));
        const stagedExists = fs.existsSync(path.join(STAGING_DIR, `${id}.jsonl`));
        if (!brainExists && !stagedExists) {
          delete state.ignored[id];
          pruned = true;
        }
      }
    }
    if (pruned) {
      try { writeJsonAtomic(STATE_FILE, state); } catch {}
    }
  }
  const userIgnoredEntries = Object.entries(state.ignored || {})
    .filter(([, meta]) => meta && typeof meta === 'object' && meta.reason === 'user_ignored');
  const ids = [...new Set([
    ...rawQueueItems.map((it) => it.conversation_id),
    ...userIgnoredEntries.map(([id]) => id)
  ])];
  const dbMetaMap = await fetchConversationMetaFromDB(ids);
  const missingIds = ids.filter((id) => !dbMetaMap.get(id)?.title);
  const lsTitleMap = missingIds.length > 0 ? await fetchConversationTitlesFromLS(missingIds) : new Map();
  const queueItems = rawQueueItems
    .filter((it) => !state.ignored?.[it.conversation_id] && !ignoredScopesSet.has(String(it.namespace || '').toLowerCase()) && !dbMetaMap.get(it.conversation_id)?.isSubagent)
    .map((it) => ({
      ...it,
      title: resolveConversationTitle(it, dbMetaMap, lsTitleMap)
    }));
  const ignoredItems = userIgnoredEntries
    .map(([id, meta]) => ({
      conversation_id: id,
      namespace: meta.namespace || 'global',
      ignored_at: meta.ignored_at || null,
      title: resolveConversationTitle({ conversation_id: id, title: meta.title }, dbMetaMap, lsTitleMap)
    }))
    .sort((a, b) => Date.parse(b.ignored_at || 0) - Date.parse(a.ignored_at || 0));

  const recall_stats = computeRecallStats();

  return {
    last_successful_run_at: state.last_successful_run_at || null,
    tracked_conversations: Object.keys(state.conversations || {}).length,
    queue_count: queueItems.length,
    queue_items: queueItems,
    ignored_items: ignoredItems,
    lock: lockStatus,
    model: cfg.model,
    schedule: `${cfg.schedule_time} ${Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'}`,
    config: cfg,
    supermemory_mcp: detectSupermemoryMcp(),
    scopes,
    daily_trend,
    activity_by_date: activityByDate,
    prune_preview: runPruneEngine({ dryRun: true }),
    recall_stats
  };
}

function getScopeDetail(scope) {
  const cfg = loadConfig();
  const dir = getScopeDir(scope);
  ensureDir(dir);
  const summary = readTextSafe(path.join(dir, 'memory_summary.md'));

  const rolloutDir = path.join(dir, 'rollout_summaries');
  const rollouts = [];
  if (fs.existsSync(rolloutDir)) {
    for (const file of fs.readdirSync(rolloutDir).filter((f) => f.endsWith('.md'))) {
      const full = path.join(rolloutDir, file);
      const stat = fs.statSync(full);
      const head = readTextSafe(full).split(/\r?\n/)[0]?.replace(/^#\s*/, '') || file;
      const m = file.match(/^(\d{4}-\d{2}-\d{2})/);
      const date = m ? m[1] : stat.mtime.toISOString().slice(0, 10);
      rollouts.push({ file, title: head, date, bytes: stat.size, mtime: stat.mtime.toISOString() });
    }
    rollouts.sort((a, b) => b.date.localeCompare(a.date) || b.mtime.localeCompare(a.mtime));
  }

  const notesDir = path.join(dir, 'ad_hoc_notes');
  const notes = [];
  if (fs.existsSync(notesDir)) {
    for (const file of fs.readdirSync(notesDir).filter((f) => f.endsWith('.md'))) {
      const full = path.join(notesDir, file);
      const stat = fs.statSync(full);
      notes.push({ file, content: readTextSafe(full).trim(), mtime: stat.mtime.toISOString() });
    }
    notes.sort((a, b) => b.mtime.localeCompare(a.mtime));
  }

  return {
    scope,
    summary,
    bytes: Buffer.byteLength(summary, 'utf8'),
    budget: scope === 'global' ? cfg.global_budget : cfg.project_budget,
    rollouts,
    notes
  };
}

const APP_ONLY_META = { ui: { visibility: ['app'] } };

const TOOLS = [
  {
    name: 'open_memory_dashboard',
    title: 'Memory',
    description: 'Open the Codex v2 + Supermemory management dashboard.',
    inputSchema: { type: 'object', properties: {} },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'global', title: 'Memory' },
          { type: 'aux_pane', title: 'Memory' }
        ]
      }
    }
  },
  {
    name: 'memory_get_overview',
    title: 'Get Memory Overview',
    description: 'App-only: get consolidation status, queue count, and scopes.',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_get_scope',
    title: 'Get Memory Scope',
    description: 'App-only: get memory_summary.md, rollout summaries, and ad-hoc notes for one scope.',
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' } },
      required: ['scope']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_save_summary',
    title: 'Save Memory Summary',
    description: 'App-only: save memory_summary.md for a scope.',
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' }, content: { type: 'string' } },
      required: ['scope', 'content']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_add_note',
    title: 'Add Ad-Hoc Note',
    description: 'App-only: append an ad-hoc remember/forget/correction note.',
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' }, content: { type: 'string' } },
      required: ['scope', 'content']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_delete_note',
    title: 'Delete Ad-Hoc Note',
    description: 'App-only: delete an ad-hoc note file.',
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' }, file: { type: 'string' } },
      required: ['scope', 'file']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_read_rollout',
    title: 'Read Rollout Summary',
    description: 'App-only: read one rollout summary markdown file.',
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' }, file: { type: 'string' } },
      required: ['scope', 'file']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_delete_rollout',
    title: 'Delete Rollout Summary',
    description: 'App-only: delete one rollout summary markdown file.',
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' }, file: { type: 'string' } },
      required: ['scope', 'file']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_delete_scope',
    title: 'Delete Project Memory Space',
    description: 'App-only: delete a non-global project memory space directory and clean up related queue/state entries.',
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' } },
      required: ['scope']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_prune',
    title: 'Prune Expired Rollouts',
    description: 'App-only: preview or execute retention pruning for expired/excess rollouts and stale state entries.',
    inputSchema: {
      type: 'object',
      properties: { dry_run: { type: 'boolean' } }
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_unlock',
    title: 'Release Consolidation Lock',
    description: 'App-only: remove consolidation.lock.',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_save_config',
    title: 'Save Memory Config',
    description: 'App-only: save memory settings to config.json.',
    inputSchema: {
      type: 'object',
      properties: {
        supermemory_enabled: { type: 'boolean' },
        schedule_time: { type: 'string' },
        model: { type: 'string' },
        max_inject_bytes: { type: 'number' },
        global_ratio: { type: 'number' },
        auto_prune: { type: 'boolean' },
        retention_days: { type: 'number' },
        max_rollouts_per_scope: { type: 'number' },
        auto_check_update: { type: 'boolean' },
        consolidation_toast: { type: 'boolean' },
        language: { type: 'string' },
        ignored_scopes: { type: 'array', items: { type: 'string' } }
      }
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_ignore_conversation',
    title: 'Ignore Conversation',
    description: 'App-only: mark a conversation as ignored so memory consolidation skips it.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string' },
        title: { type: 'string' },
        namespace: { type: 'string' }
      },
      required: ['conversation_id']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_unignore_conversation',
    title: 'Unignore Conversation',
    description: 'App-only: remove a conversation from the ignored list.',
    inputSchema: {
      type: 'object',
      properties: { conversation_id: { type: 'string' } },
      required: ['conversation_id']
    },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_reload_ui',
    title: 'Hot Reload Dashboard UI',
    description: 'App-only: read the latest built dist/dashboard.html from disk for in-place hot reload.',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_check_update',
    title: 'Check Plugin Update',
    description: 'App-only: check GitHub Releases for a newer version of Antigrivity Memory.',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META
  },
  {
    name: 'memory_apply_update',
    title: 'Apply Plugin Update',
    description: 'App-only: download the latest GitHub Release tarball and run install.mjs --force --skip-npm.',
    inputSchema: {
      type: 'object',
      properties: { tag: { type: 'string' } }
    },
    _meta: APP_ONLY_META
  }
];

function getCurrentVersion() {
  const pkg = readJsonSafe(PLUGIN_JSON_PATH, {});
  return String(pkg.version || '1.0.0').replace(/^v/i, '');
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

let _proxyCache = { checkedAt: 0, value: '' };

function normalizeProxyUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  // Handle Windows multi-protocol ProxyServer like "http=127.0.0.1:7890;https=127.0.0.1:7890"
  if (s.includes('=')) {
    const map = {};
    for (const part of s.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        map[part.slice(0, idx).trim().toLowerCase()] = part.slice(idx + 1).trim();
      }
    }
    if (map.https) s = map.https;
    else if (map.http) s = map.http;
    else if (map.socks) s = `socks5h://${map.socks.replace(/^socks5?h?:\/\//i, '')}`;
    else s = Object.values(map)[0] || '';
  }
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    s = `http://${s}`;
  }
  return s;
}

function detectSystemProxy() {
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    '';
  if (envProxy.trim()) return normalizeProxyUrl(envProxy);

  const now = Date.now();
  if (now - _proxyCache.checkedAt < 30000) return _proxyCache.value;

  let detected = '';
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
        { encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const enableMatch = out.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/i);
      const serverMatch = out.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
      if (enableMatch && parseInt(enableMatch[1], 16) === 1 && serverMatch && serverMatch[1]) {
        detected = normalizeProxyUrl(serverMatch[1]);
      }
    } else if (process.platform === 'darwin') {
      const out = execFileSync('scutil', ['--proxy'], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const httpsOn = /HTTPSEnable\s*:\s*1/.test(out);
      const host = out.match(/HTTPSProxy\s*:\s*(\S+)/)?.[1];
      const port = out.match(/HTTPSPort\s*:\s*(\d+)/)?.[1];
      if (httpsOn && host && port) {
        detected = `http://${host}:${port}`;
      } else {
        const socksOn = /SOCKSEnable\s*:\s*1/.test(out);
        const sHost = out.match(/SOCKSProxy\s*:\s*(\S+)/)?.[1];
        const sPort = out.match(/SOCKSPort\s*:\s*(\d+)/)?.[1];
        if (socksOn && sHost && sPort) detected = `socks5h://${sHost}:${sPort}`;
      }
    }
  } catch {
    // ignore registry/scutil errors
  }

  _proxyCache = { checkedAt: now, value: detected };
  return detected;
}

function formatFetchError(err) {
  const msg = err?.message || String(err);
  const causeCode = err?.cause?.code;
  const causeMsg = err?.cause?.message;
  if (causeCode && !msg.includes(causeCode)) return `${msg} (${causeCode})`;
  if (causeMsg && causeMsg !== msg && !msg.includes(causeMsg)) return `${msg} (${causeMsg})`;
  return msg;
}

function curlFetchText(url, headers, proxyUrl) {
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const args = ['-sS', '-L', '--connect-timeout', '10', '--max-time', '20', '-w', '\n%{http_code}'];
  if (proxyUrl) args.push('-x', proxyUrl);
  for (const [k, v] of Object.entries(headers || {})) {
    args.push('-H', `${k}: ${v}`);
  }
  args.push(url);
  const out = execFileSync(curlBin, args, {
    encoding: 'utf8',
    timeout: 25000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const lastNl = out.lastIndexOf('\n');
  const body = lastNl === -1 ? out : out.slice(0, lastNl);
  const status = parseInt((lastNl === -1 ? '' : out.slice(lastNl + 1)).trim(), 10) || 0;
  if (status < 200 || status >= 300) {
    throw new Error(`GitHub API HTTP ${status || 'ERR'}`);
  }
  return body;
}

function curlDownloadFile(url, destPath, headers, proxyUrl) {
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const args = ['-fsSL', '--connect-timeout', '15', '--max-time', '120', '-o', destPath];
  if (proxyUrl) args.push('-x', proxyUrl);
  for (const [k, v] of Object.entries(headers || {})) {
    args.push('-H', `${k}: ${v}`);
  }
  args.push(url);
  execFileSync(curlBin, args, {
    timeout: 125000,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe']
  });
}

async function fetchJson(url) {
  const headers = {
    'User-Agent': 'antigrivity-memory-updater',
    'Accept': 'application/vnd.github+json'
  };
  const sysProxy = detectSystemProxy();
  const nodeHasEnvProxy =
    process.env.NODE_USE_ENV_PROXY === '1' &&
    Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy);

  const tryNativeFetch = async () => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      const e = new Error(`GitHub API HTTP ${res.status}`);
      e.httpStatus = res.status;
      throw e;
    }
    return res.json();
  };

  if (sysProxy && !nodeHasEnvProxy) {
    try {
      return JSON.parse(curlFetchText(url, headers, sysProxy));
    } catch (curlErr) {
      try {
        return await tryNativeFetch();
      } catch (fetchErr) {
        throw new Error(formatFetchError(curlErr || fetchErr));
      }
    }
  }

  try {
    return await tryNativeFetch();
  } catch (fetchErr) {
    if (fetchErr?.httpStatus) throw fetchErr;
    try {
      return JSON.parse(curlFetchText(url, headers, sysProxy));
    } catch {
      throw new Error(formatFetchError(fetchErr));
    }
  }
}

async function downloadReleaseTarball(url, destPath) {
  const headers = { 'User-Agent': 'antigrivity-memory-updater' };
  const sysProxy = detectSystemProxy();
  const nodeHasEnvProxy =
    process.env.NODE_USE_ENV_PROXY === '1' &&
    Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy);

  const tryNativeDownload = async () => {
    const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`下载更新包失败 (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);
  };

  if (sysProxy && !nodeHasEnvProxy) {
    try {
      curlDownloadFile(url, destPath, headers, sysProxy);
      return;
    } catch {
      await tryNativeDownload();
      return;
    }
  }

  try {
    await tryNativeDownload();
  } catch (fetchErr) {
    try {
      curlDownloadFile(url, destPath, headers, sysProxy);
    } catch {
      throw new Error(formatFetchError(fetchErr));
    }
  }
}

async function checkUpdate() {
  const current = getCurrentVersion();
  const checkedAt = new Date().toISOString();
  try {
    const rel = await fetchJson(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`);
    const tag = String(rel.tag_name || '');
    const latest = tag.replace(/^v/i, '') || current;
    return {
      current_version: current,
      latest_version: latest,
      latest_tag: tag || `v${latest}`,
      has_update: compareSemver(latest, current) > 0,
      release_name: rel.name || tag,
      release_notes: rel.body || '',
      release_url: rel.html_url || `https://github.com/${GITHUB_REPO}/releases`,
      published_at: rel.published_at || '',
      checked_at: checkedAt
    };
  } catch (err) {
    // Fallback to tags if no formal release exists yet
    try {
      const tags = await fetchJson(`https://api.github.com/repos/${GITHUB_REPO}/tags?per_page=1`);
      if (Array.isArray(tags) && tags.length > 0) {
        const tag = String(tags[0].name || '');
        const latest = tag.replace(/^v/i, '') || current;
        return {
          current_version: current,
          latest_version: latest,
          latest_tag: tag,
          has_update: compareSemver(latest, current) > 0,
          release_name: tag,
          release_notes: '',
          release_url: `https://github.com/${GITHUB_REPO}/releases/tag/${tag}`,
          published_at: '',
          checked_at: checkedAt
        };
      }
    } catch {
      // ignore fallback error
    }
    return {
      current_version: current,
      latest_version: current,
      latest_tag: `v${current}`,
      has_update: false,
      release_name: '',
      release_notes: '',
      release_url: `https://github.com/${GITHUB_REPO}/releases`,
      published_at: '',
      checked_at: checkedAt,
      error: err?.message || String(err)
    };
  }
}

async function applyUpdate(requestedTag) {
  const info = await checkUpdate();
  const tag = requestedTag || info.latest_tag;
  if (!tag) throw new Error('未找到可用的目标版本 Tag');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-mem-upd-'));
  const tarPath = path.join(tmpRoot, 'release.tar.gz');
  const extractDir = path.join(tmpRoot, 'src');
  fs.mkdirSync(extractDir, { recursive: true });

  try {
    await downloadReleaseTarball(
      `https://api.github.com/repos/${GITHUB_REPO}/tarball/${encodeURIComponent(tag)}`,
      tarPath
    );

    execFileSync('tar', ['-xzf', tarPath, '-C', extractDir, '--strip-components=1'], {
      stdio: 'ignore',
      windowsHide: true
    });

    const installer = path.join(extractDir, 'install.mjs');
    if (!fs.existsSync(installer)) {
      throw new Error('更新包中未找到 install.mjs');
    }
    execFileSync(process.execPath, [installer, '--force', '--skip-npm'], {
      cwd: extractDir,
      stdio: 'ignore',
      windowsHide: true
    });

    return {
      ok: true,
      updated_to: tag,
      message: `已成功更新到 ${tag}，请点击顶部「热重载」加载最新界面。`
    };
  } finally {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

async function callTool(name, args = {}) {
  switch (name) {
    case 'open_memory_dashboard': {
      const overview = await getOverview();
      const firstProject = overview.scopes.find((s) => s.name !== 'global')?.name || 'global';
      const detail = getScopeDetail(firstProject);
      return {
        content: [{ type: 'text', text: `Memory Dashboard opened (${overview.tracked_conversations} tracked, ${overview.queue_count} queued).` }],
        structuredContent: { overview, detail }
      };
    }
    case 'memory_get_overview': {
      const overview = await getOverview();
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: overview };
    }
    case 'memory_get_scope': {
      const detail = getScopeDetail(args.scope || 'global');
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: detail };
    }
    case 'memory_save_summary': {
      const dir = getScopeDir(args.scope || 'global');
      ensureDir(dir);
      fs.writeFileSync(path.join(dir, 'memory_summary.md'), String(args.content ?? ''), 'utf8');
      return { content: [{ type: 'text', text: 'saved' }], structuredContent: { ok: true } };
    }
    case 'memory_add_note': {
      const dir = path.join(getScopeDir(args.scope || 'global'), 'ad_hoc_notes');
      ensureDir(dir);
      const file = `${new Date().toISOString().replace(/[:.]/g, '-')}.md`;
      fs.writeFileSync(path.join(dir, file), String(args.content || '').trim() + '\n', 'utf8');
      return { content: [{ type: 'text', text: 'added' }], structuredContent: { ok: true, file } };
    }
    case 'memory_delete_note': {
      const file = args.file || '';
      if (!isSafeSegment(file) || !file.endsWith('.md')) throw new Error('Invalid file');
      const target = path.join(getScopeDir(args.scope || 'global'), 'ad_hoc_notes', file);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      return { content: [{ type: 'text', text: 'deleted' }], structuredContent: { ok: true } };
    }
    case 'memory_read_rollout': {
      const file = args.file || '';
      if (!isSafeSegment(file) || !file.endsWith('.md')) throw new Error('Invalid file');
      const target = path.join(getScopeDir(args.scope || ''), 'rollout_summaries', file);
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { content: readTextSafe(target) } };
    }
    case 'memory_reload_ui': {
      const html = readTextSafe(HTML_PATH);
      if (!html) throw new Error('dist/dashboard.html 不存在，请先构建');
      const mtimeMs = fs.statSync(HTML_PATH).mtimeMs;
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: { html, mtime_ms: mtimeMs } };
    }
    case 'memory_check_update': {
      const info = await checkUpdate();
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: info };
    }
    case 'memory_apply_update': {
      const res = await applyUpdate(args.tag);
      return { content: [{ type: 'text', text: res.message }], structuredContent: res };
    }
    case 'memory_delete_rollout': {
      const file = args.file || '';
      if (!isSafeSegment(file) || !file.endsWith('.md')) throw new Error('Invalid file');
      const target = path.join(getScopeDir(args.scope || ''), 'rollout_summaries', file);
      if (fs.existsSync(target)) fs.unlinkSync(target);
      return { content: [{ type: 'text', text: 'deleted' }], structuredContent: { ok: true } };
    }
    case 'memory_delete_scope': {
      const scope = String(args.scope || '').trim();
      if (!scope || scope === 'global' || !isSafeSegment(scope)) {
        throw new Error('Cannot delete global or invalid scope');
      }
      const target = path.join(PROJECTS_DIR, scope);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
      // Clean up queue.json entries & staging files belonging to this scope
      const queue = readJsonSafe(QUEUE_FILE, null);
      if (queue && queue.items && typeof queue.items === 'object') {
        let qChanged = false;
        for (const [id, item] of Object.entries(queue.items)) {
          if (item?.namespace === scope) {
            delete queue.items[id];
            qChanged = true;
            const sf = path.join(STAGING_DIR, `${id}.jsonl`);
            if (fs.existsSync(sf)) {
              try { fs.unlinkSync(sf); } catch {}
            }
          }
        }
        if (qChanged) writeJsonAtomic(QUEUE_FILE, queue);
      }
      // Clean up state.json tracked conversations belonging to this scope
      const state = readJsonSafe(STATE_FILE, null);
      if (state && state.conversations && typeof state.conversations === 'object') {
        let sChanged = false;
        for (const [id, conv] of Object.entries(state.conversations)) {
          if (conv?.namespace === scope) {
            delete state.conversations[id];
            sChanged = true;
          }
        }
        if (sChanged) writeJsonAtomic(STATE_FILE, state);
      }
      return { content: [{ type: 'text', text: 'deleted' }], structuredContent: { ok: true, deleted_scope: scope } };
    }
    case 'memory_prune': {
      const res = runPruneEngine({ dryRun: Boolean(args.dry_run) });
      return { content: [{ type: 'text', text: res.dry_run ? 'previewed' : 'pruned' }], structuredContent: { ok: true, ...res } };
    }
    case 'memory_unlock': {
      if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE);
      return { content: [{ type: 'text', text: 'unlocked' }], structuredContent: { ok: true } };
    }
    case 'memory_save_config': {
      const config = saveConfig(args);
      return { content: [{ type: 'text', text: 'saved' }], structuredContent: { ok: true, config } };
    }
    case 'memory_ignore_conversation': {
      const id = String(args.conversation_id || '').trim();
      if (!id) throw new Error('Invalid conversation_id');
      const state = readJsonSafe(STATE_FILE, { last_successful_run_at: null, conversations: {}, ignored: {} });
      if (!state.ignored || typeof state.ignored !== 'object') state.ignored = {};
      state.ignored[id] = {
        reason: 'user_ignored',
        title: String(args.title || '').trim(),
        namespace: String(args.namespace || 'global').trim() || 'global',
        ignored_at: new Date().toISOString()
      };
      writeJsonAtomic(STATE_FILE, state);
      const queue = readJsonSafe(QUEUE_FILE, null);
      if (queue && queue.items && queue.items[id]) {
        delete queue.items[id];
        writeJsonAtomic(QUEUE_FILE, queue);
      }
      const sf = path.join(STAGING_DIR, `${id}.jsonl`);
      if (fs.existsSync(sf)) {
        try { fs.unlinkSync(sf); } catch {}
      }
      return { content: [{ type: 'text', text: 'ignored' }], structuredContent: { ok: true, conversation_id: id } };
    }
    case 'memory_unignore_conversation': {
      const id = String(args.conversation_id || '').trim();
      if (!id) throw new Error('Invalid conversation_id');
      const state = readJsonSafe(STATE_FILE, { last_successful_run_at: null, conversations: {}, ignored: {} });
      if (state.ignored && state.ignored[id]) {
        delete state.ignored[id];
        writeJsonAtomic(STATE_FILE, state);
      }
      return { content: [{ type: 'text', text: 'unignored' }], structuredContent: { ok: true, conversation_id: id } };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function writeMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleRequest(req) {
  const { id, method, params } = req;
  if (id === undefined) {
    // Notification (e.g. notifications/initialized) — no response
    return;
  }
  try {
    if (method === 'initialize') {
      writeMessage({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: 'memory-dashboard', version: '1.0.0' }
        }
      });
      return;
    }
    if (method === 'ping') {
      writeMessage({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    if (method === 'tools/list') {
      writeMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }
    if (method === 'tools/call') {
      const result = await callTool(params?.name, params?.arguments || {});
      writeMessage({ jsonrpc: '2.0', id, result });
      return;
    }
    if (method === 'resources/list') {
      writeMessage({
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: APP_URI,
              name: 'Memory Dashboard',
              mimeType: 'text/html;profile=mcp-app',
              _meta: { ui: { prefersBorder: false } }
            }
          ]
        }
      });
      return;
    }
    if (method === 'resources/read') {
      if (params?.uri !== APP_URI) {
        writeMessage({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource: ${params?.uri}` } });
        return;
      }
      const html = readTextSafe(HTML_PATH) || '<!doctype html><html><body>Dashboard HTML not built yet.</body></html>';
      writeMessage({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: APP_URI,
              mimeType: 'text/html;profile=mcp-app',
              text: html,
              _meta: { ui: { prefersBorder: false } }
            }
          ]
        }
      });
      return;
    }
    writeMessage({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (err) {
    writeMessage({
      jsonrpc: '2.0',
      id,
      result: {
        isError: true,
        content: [{ type: 'text', text: err?.message || String(err) }]
      }
    });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    handleRequest(JSON.parse(trimmed));
  } catch (err) {
    process.stderr.write(`Parse error: ${err?.message}\n`);
  }
});
