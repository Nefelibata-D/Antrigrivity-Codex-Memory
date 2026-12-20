import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Memory', version: '1.0.0' }, {});

let currentView = 'overview';
let currentScope = 'global';
let queueSubView = 'pending';
let summaryMode = 'preview';
let heatmapMode = 'rollouts';
const _nowInit = new Date();
let heatmapYear = _nowInit.getFullYear();
let heatmapQuarter = Math.floor(_nowInit.getMonth() / 3) + 1;
let openDropdown = null; // 'scope' | 'model' | 'time' | null
let cfgModelValue = 'gemini-4-hydrogen-medium';
let cfgModelFamily = 'gemini-4-hydrogen';
let cfgModelEffort = 'medium';
let cfgTimeValue = '23:30';
let currentLang = 'zh';
let overview = null;
let scopeDetail = null;
let selectedRolloutFile = '';
let toastTimer = null;
let cToastTimer = null;
let lastSeenRunAt = null;
let cachedUpdateInfo = null;
let autoUpdateChecked = false;

const I18N = {
  zh: {
    tab_overview: '概览',
    tab_queue: '待整理',
    tab_summary: '热记忆',
    tab_rollouts: '历史记录',
    tab_notes: '快捷便签',
    tab_settings: '设置',
    btn_del_scope: '删除空间',
    del_scope_title: '删除记忆空间',
    btn_cancel: '取消',
    btn_confirm_del: '确认删除',
    qtab_pending: '待整理',
    qtab_ignored: '已屏蔽',
    set_ignore_card: '屏蔽项目 / 工作区',
    set_ignore_title: '不收集记忆的项目空间',
    set_ignore_desc: '加入屏蔽列表的项目/工作区（如文件夹名小写）将跳过入队与扫描，不再收集记忆',
    btn_add_ignore_scope: '添加屏蔽',
    btn_unlock: '释放锁',
    btn_refresh: '刷新',
    btn_hot_reload: '热重载',
    status_busy: '整理运行中…',
    status_ok: '运行正常',
    m_tracked: '已纳管会话',
    m_bytes: '热记忆总量',
    m_queue: '待整理队列',
    heat_title: '记忆活动热力图',
    heat_bytes: '字节数',
    cap_title: '记忆空间容量',
    th_scope: '空间',
    th_usage: '热记忆占用',
    th_budget: '字节 / 预算',
    th_notes: '待合并便签',
    queue_title: '待整理队列',
    queue_empty: '当前没有待整理的新对话',
    th_conv: '会话名称',
    th_time: '登记时间',
    mode_preview: '预览',
    mode_edit: '编辑',
    btn_save_summary: '保存修改',
    search_ph: '搜索记录...',
    notes_title: '快捷便签 (ad_hoc_notes)',
    note_ph: '输入希望长期记住、纠正或删除的规则，下次整理将自动合并...',
    btn_add_note: '添加便签',
    set_sm_card: 'Supermemory MCP 连接',
    set_sm_title: '启用 Supermemory 云端双写',
    set_sched_card: '自动整理策略',
    set_time_title: '每日自动整理时间',
    set_time_desc: '漏跑时会在下次会话开场自动补触发（本地时区）',
    set_model_title: '整理模型与推理程度',
    set_model_desc: '分别选择后台提炼 Rollout 与合并热记忆所用的模型与推理深度',
    set_cap_card: '热记忆容量与比例',
    set_bytes_title: '开场拼装总上限 (Bytes)',
    set_bytes_desc: 'SessionStart 注入时的 UTF-8 字节预算上限 (3,000 - 32,000)',
    set_ratio_title: 'Global / Project 空间比例',
    set_ratio_desc: '拖动滑块调整全局记忆与单项目热记忆的预算分配',
    set_lang_title: '界面语言',
    set_lang_desc: '切换仪表盘显示语言（中文 / English）',
    set_toast_title: '整理完成弹窗提示',
    set_toast_desc: '后台记忆整理完成后，在右下角弹出简洁摘要',
    set_auto_upd_title: '自动检查更新',
    set_auto_upd_desc: '发现新版本时自动弹出更新日志',
    btn_save_cfg: '保存设置',
    set_upd_card: '版本与自动更新',
    btn_check_upd: '检查更新',
    btn_apply_upd: '立即更新',
    modal_upd_title: '发现新版本',
    modal_upd_later: '稍后提醒',
    modal_upd_now: '立即更新',
    modal_no_notes: '暂无更新说明',
    ctoast_title: '记忆整理已完成',
  },
  en: {
    tab_overview: 'Overview',
    tab_queue: 'Queue',
    tab_summary: 'Hot Memory',
    tab_rollouts: 'Rollouts',
    tab_notes: 'Notes',
    tab_settings: 'Settings',
    btn_del_scope: 'Delete Space',
    del_scope_title: 'Delete Memory Space',
    btn_cancel: 'Cancel',
    btn_confirm_del: 'Delete',
    qtab_pending: 'Pending',
    qtab_ignored: 'Ignored',
    set_ignore_card: 'Ignored Projects / Workspaces',
    set_ignore_title: 'Exclude Project Spaces from Memory',
    set_ignore_desc: 'Projects listed here (lowercase folder/namespace name) will be skipped during enqueue and scan',
    btn_add_ignore_scope: 'Add',
    btn_unlock: 'Unlock',
    btn_refresh: 'Refresh',
    btn_hot_reload: 'Hot Reload',
    status_busy: 'Consolidating…',
    status_ok: 'Healthy',
    m_tracked: 'Tracked Sessions',
    m_bytes: 'Hot Memory Size',
    m_queue: 'Pending Queue',
    heat_title: 'Memory Activity Heatmap',
    heat_bytes: 'Bytes',
    cap_title: 'Memory Space Capacity',
    th_scope: 'Space',
    th_usage: 'Usage',
    th_budget: 'Bytes / Budget',
    th_notes: 'Pending Notes',
    queue_title: 'Pending Queue',
    queue_empty: 'No pending conversations to consolidate',
    th_conv: 'Conversation',
    th_time: 'Queued At',
    mode_preview: 'Preview',
    mode_edit: 'Edit',
    btn_save_summary: 'Save',
    search_ph: 'Search rollouts...',
    notes_title: 'Ad-hoc Notes (ad_hoc_notes)',
    note_ph: 'Add a rule to remember, correct, or forget on next consolidation...',
    btn_add_note: 'Add Note',
    set_sm_card: 'Supermemory MCP Connection',
    set_sm_title: 'Enable Supermemory Cloud Sync',
    set_sched_card: 'Consolidation Schedule',
    set_time_title: 'Daily Consolidation Time',
    set_time_desc: 'Auto-catches up on next SessionStart if missed (local timezone)',
    set_model_title: 'Model & Reasoning Effort',
    set_model_desc: 'Choose the model and thinking effort used for background consolidation',
    set_cap_card: 'Hot Memory Budget & Ratio',
    set_bytes_title: 'SessionStart Injection Cap (Bytes)',
    set_bytes_desc: 'UTF-8 byte budget for SessionStart injection (3,000 - 32,000)',
    set_ratio_title: 'Global / Project Ratio',
    set_ratio_desc: 'Adjust budget split between Global and per-project summaries',
    set_lang_title: 'Language',
    set_lang_desc: 'Switch dashboard display language (中文 / English)',
    set_toast_title: 'Consolidation Completion Popup',
    set_toast_desc: 'Show a concise summary card in the bottom-right when done',
    set_auto_upd_title: 'Auto-Check Updates',
    set_auto_upd_desc: 'Show changelog modal automatically when a new release is found',
    btn_save_cfg: 'Save Settings',
    set_upd_card: 'Version & Updates',
    btn_check_upd: 'Check Updates',
    btn_apply_upd: 'Update Now',
    modal_upd_title: 'New Version Available',
    modal_upd_later: 'Later',
    modal_upd_now: 'Update Now',
    modal_no_notes: 'No release notes provided.',
    ctoast_title: 'Consolidation Completed',
  }
};

function t(key) {
  return (I18N[currentLang] && I18N[currentLang][key]) || I18N.zh[key] || key;
}

function setBtnTextKeepSvg(btn, text) {
  if (!btn) return;
  const svg = btn.querySelector('svg');
  if (svg) {
    btn.innerHTML = '';
    btn.appendChild(svg);
    btn.appendChild(document.createTextNode(' ' + text));
  } else {
    btn.textContent = text;
  }
}

function applyI18n() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  const tabMap = { overview: 'tab_overview', summary: 'tab_summary', rollouts: 'tab_rollouts', notes: 'tab_notes', settings: 'tab_settings' };
  for (const btn of $('mainTabs')?.querySelectorAll('.tab') || []) {
    if (tabMap[btn.dataset.view]) btn.textContent = t(tabMap[btn.dataset.view]);
  }
  if ($('btnUnlock')) $('btnUnlock').textContent = t('btn_unlock');
  if ($('btnRefresh')) {
    $('btnRefresh').title = t('btn_refresh');
    $('btnRefresh').setAttribute('aria-label', t('btn_refresh'));
  }
  if ($('btnHotReload')) {
    $('btnHotReload').title = t('btn_hot_reload');
    $('btnHotReload').setAttribute('aria-label', t('btn_hot_reload'));
  }

  const mLabels = document.querySelectorAll('#view-overview .metric-lbl > span:first-child');
  if (mLabels[0]) mLabels[0].textContent = t('m_tracked');
  if (mLabels[1]) mLabels[1].textContent = t('m_bytes');
  if (mLabels[2]) mLabels[2].textContent = t('m_queue');

  const ovCards = document.querySelectorAll('#view-overview > .card .card-head h2');
  if (ovCards[0]) ovCards[0].textContent = t('heat_title');
  if (ovCards[1]) ovCards[1].textContent = t('cap_title');
  if (ovCards[2]) ovCards[2].textContent = t('queue_title');

  const hBytesTab = document.querySelector('#heatmapTabs [data-hmode="bytes"]');
  if (hBytesTab) hBytesTab.textContent = t('heat_bytes');

  const capThs = document.querySelectorAll('#view-overview > .card:nth-of-type(3) thead th');
  if (capThs[0]) capThs[0].textContent = t('th_scope');
  if (capThs[1]) capThs[1].textContent = t('th_usage');
  if (capThs[2]) capThs[2].textContent = t('th_budget');
  if (capThs[4]) capThs[4].textContent = t('th_notes');

  const prevTab = document.querySelector('#modeTabs [data-mode="preview"]');
  const editTab = document.querySelector('#modeTabs [data-mode="edit"]');
  if (prevTab) prevTab.textContent = t('mode_preview');
  if (editTab) editTab.textContent = t('mode_edit');
  if ($('btnSaveSummary')) $('btnSaveSummary').textContent = t('btn_save_summary');
  if ($('rolloutSearch')) $('rolloutSearch').placeholder = t('search_ph');

  const notesH2 = document.querySelector('#view-notes .card-head h2');
  if (notesH2) notesH2.textContent = t('notes_title');
  if ($('noteInput')) $('noteInput').placeholder = t('note_ph');
  if ($('btnAddNote')) $('btnAddNote').textContent = t('btn_add_note');

  const setCards = document.querySelectorAll('#view-settings > .card .card-head h2');
  if (setCards[0]) setCards[0].textContent = t('set_sm_card');
  if (setCards[1]) setCards[1].textContent = t('set_sched_card');
  if (setCards[2]) setCards[2].textContent = t('set_cap_card');
  if (setCards[3]) setCards[3].textContent = t('set_upd_card');

  const setTitles = document.querySelectorAll('#view-settings .setting-title');
  const setDescs = document.querySelectorAll('#view-settings .setting-desc');
  if (setTitles[0]) setTitles[0].textContent = t('set_sm_title');
  if (setTitles[1]) setTitles[1].textContent = t('set_time_title');
  if (setDescs[1]) setDescs[1].textContent = t('set_time_desc');
  if (setTitles[2]) setTitles[2].textContent = t('set_model_title');
  if (setDescs[2]) setDescs[2].textContent = t('set_model_desc');
  if (setTitles[3]) setTitles[3].textContent = t('set_bytes_title');
  if (setDescs[3]) setDescs[3].textContent = t('set_bytes_desc');
  if (setTitles[4]) setTitles[4].textContent = t('set_ratio_title');
  if (setDescs[4]) setDescs[4].textContent = t('set_ratio_desc');

  if ($('btnSaveConfig')) $('btnSaveConfig').textContent = t('btn_save_cfg');
  if ($('btnCheckUpdate') && !$('btnCheckUpdate').disabled) $('btnCheckUpdate').textContent = t('btn_check_upd');
  if ($('btnApplyUpdate') && !$('btnApplyUpdate').disabled) $('btnApplyUpdate').textContent = t('btn_apply_upd');
  if ($('updModalTitle')) $('updModalTitle').textContent = t('modal_upd_title');
  if ($('btnDismissUpdModal')) $('btnDismissUpdModal').textContent = t('modal_upd_later');
  if ($('btnConfirmUpdModal') && !$('btnConfirmUpdModal').disabled) $('btnConfirmUpdModal').textContent = t('modal_upd_now');
  if ($('cToastTitle')) $('cToastTitle').textContent = t('ctoast_title');

  for (const btn of $('langTabs')?.querySelectorAll('.tab') || []) {
    btn.setAttribute('aria-selected', btn.dataset.lang === currentLang ? 'true' : 'false');
  }
}

function showConsolidationToast(data) {
  const el = $('consolidationToast');
  const body = $('cToastBody');
  if (!el || !body) return;
  const totalRollouts = (data.scopes || []).reduce((a, s) => a + (s.rollout_count || 0), 0);
  const qCount = data.queue_count ?? 0;
  const timeStr = fmtTime(data.last_successful_run_at);
  body.textContent = currentLang === 'en'
    ? `${timeStr} · ${totalRollouts} Rollouts · ${qCount === 0 ? 'Queue cleared' : `${qCount} queued`}`
    : `${timeStr} · 共 ${totalRollouts} 条 Rollouts · ${qCount === 0 ? '队列已清空' : `剩余 ${qCount} 条待整理`}`;
  el.classList.add('show');
  if (cToastTimer) clearTimeout(cToastTimer);
  cToastTimer = setTimeout(() => el.classList.remove('show'), 8000);
}

function openUpdateModal(info) {
  if (!info) return;
  const backdrop = $('updateModalBackdrop');
  if (!backdrop) return;
  $('updModalTitle').textContent = info.release_name || t('modal_upd_title');
  $('updModalTag').textContent = `${info.latest_tag} (v${info.current_version} → ${info.latest_tag})`;
  $('updModalNotes').innerHTML = renderMarkdown(info.release_notes || t('modal_no_notes'));
  backdrop.hidden = false;
}

function closeUpdateModal(rememberDismiss = false) {
  const backdrop = $('updateModalBackdrop');
  if (backdrop) backdrop.hidden = true;
  if (rememberDismiss && cachedUpdateInfo?.latest_tag) {
    try { localStorage.setItem('memory_dismissed_update_tag', cachedUpdateInfo.latest_tag); } catch {}
  }
}

async function runAutoCheckUpdate(forceOpenModal = false) {
  try {
    const info = await callServer('memory_check_update', {});
    if (info?.has_update) {
      cachedUpdateInfo = info;
      let dismissed = '';
      try { dismissed = localStorage.getItem('memory_dismissed_update_tag') || ''; } catch {}
      if (forceOpenModal || dismissed !== info.latest_tag) {
        openUpdateModal(info);
      }
    }
  } catch {
    // silent auto-check
  }
}

const MODEL_FAMILIES = [
  {
    id: 'gemini-4-carbon',
    label: 'Gemini Carbon',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
    ],
    defaultEffort: 'medium',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini Neon',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Extra High'],
    ],
    defaultEffort: 'medium',
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Extra High'],
    ],
    defaultEffort: 'medium',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini Hydrogen',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Extra High'],
    ],
    defaultEffort: 'medium',
  },
];

function getModelFamily(id) {
  return MODEL_FAMILIES.find((m) => m.id === id) || MODEL_FAMILIES[3];
}

function parseModelId(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/^gemini-4-helium/, 'gemini-helium');
  for (const fam of MODEL_FAMILIES) {
    if (s === fam.id) return { family: fam.id, effort: fam.defaultEffort };
    if (s.startsWith(`${fam.id}-`)) {
      const eff = s.slice(fam.id.length + 1);
      const valid = fam.efforts.some(([e]) => e === eff);
      return { family: fam.id, effort: valid ? eff : fam.defaultEffort };
    }
  }
  return { family: 'gemini-4-hydrogen', effort: 'medium' };
}

function composeModelId(familyId, effortId) {
  const fam = getModelFamily(familyId);
  const eff = fam.efforts.some(([e]) => e === effortId) ? effortId : fam.defaultEffort;
  return `${fam.id}-${eff}`;
}

function formatModelLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const { family, effort } = parseModelId(s);
  const fam = getModelFamily(family);
  const matchedEff = fam.efforts.find(([e]) => e === effort);
  const norm = s.toLowerCase().replace(/^gemini-4-helium/, 'gemini-helium');
  if (norm === fam.id || norm.startsWith(`${fam.id}-`)) {
    return `${fam.label} (${matchedEff ? matchedEff[1] : effort})`;
  }
  return s;
}

const $ = (id) => document.getElementById(id);

const SCOPE_TONES = ['blue', 'emerald', 'violet', 'amber', 'cyan'];

function getScopeTone(name) {
  if (name === 'global') return 'violet';
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return SCOPE_TONES[hash % SCOPE_TONES.length];
}

function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderMarkdown(md) {
  const src = String(md || '').trim();
  if (!src) return '<div class="empty">当前空间暂无内容</div>';
  const lines = src.split(/\r?\n/);
  const out = [];
  let inList = false;

  const fmtInline = (line) =>
    escapeHtml(line)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      if (inList) { out.push('</ul>'); inList = false; }
      continue;
    }
    const h3 = line.match(/^###\s+(.+)/);
    const h2 = line.match(/^##\s+(.+)/);
    const h1 = line.match(/^#\s+(.+)/);
    const li = line.match(/^\s*[-*]\s+(.+)/);

    if (h1 || h2 || h3) {
      if (inList) { out.push('</ul>'); inList = false; }
      if (h1) out.push(`<h1>${fmtInline(h1[1])}</h1>`);
      else if (h2) out.push(`<h2>${fmtInline(h2[1])}</h2>`);
      else out.push(`<h3>${fmtInline(h3[1])}</h3>`);
    } else if (li) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${fmtInline(li[1])}</li>`);
    } else {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<p>${fmtInline(line)}</p>`);
    }
  }
  if (inList) out.push('</ul>');
  return out.join('');
}

function fmtTime(iso) {
  if (!iso) return '尚未运行';
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}

async function callServer(name, args = {}) {
  const res = await app.callServerTool({ name, arguments: args });
  if (res?.isError) {
    throw new Error(res.content?.[0]?.text || '操作失败');
  }
  return res?.structuredContent;
}

function getAvailableScopesForView(view) {
  const all = overview?.scopes || [];
  if (view === 'rollouts') {
    return all.filter((s) => s.name !== 'global');
  }
  return all;
}

function closeAllDropdowns() {
  openDropdown = null;
  for (const [popId, btnId] of [
    ['scopePopover', 'scopeTrigger'],
    ['modelPopover', 'modelTrigger'],
    ['effortPopover', 'effortTrigger'],
    ['timePopover', 'timeTrigger'],
  ]) {
    const pop = $(popId);
    const btn = $(btnId);
    if (pop) pop.classList.remove('open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
}

function toggleDropdown(key, popId, btnId) {
  const willOpen = openDropdown !== key;
  closeAllDropdowns();
  if (willOpen) {
    openDropdown = key;
    $(popId)?.classList.add('open');
    $(btnId)?.setAttribute('aria-expanded', 'true');
  }
}

function closeScopeDropdown() {
  closeAllDropdowns();
}

function renderScopeSelect() {
  if (!overview) return;
  const wrap = $('scopeSelectWrap');
  const label = $('scopeTriggerLabel');
  const dot = $('scopeTriggerDot');
  const pop = $('scopePopover');
  const scopes = getAvailableScopesForView(currentView);

  if (scopes.length > 0 && !scopes.some((s) => s.name === currentScope)) {
    currentScope = scopes[0].name;
  }

  wrap.hidden = currentView === 'overview' || currentView === 'queue' || currentView === 'settings' || scopes.length === 0;
  if ($('btnDeleteScope')) {
    $('btnDeleteScope').hidden = currentScope === 'global';
  }
  if (wrap.hidden) {
    closeScopeDropdown();
    return;
  }

  label.textContent = currentScope === 'global' ? 'Global' : currentScope;
  dot.dataset.tone = getScopeTone(currentScope);

  pop.innerHTML = '';
  for (const s of scopes) {
    const active = s.name === currentScope;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'dd-option';
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', active ? 'true' : 'false');
    item.innerHTML = `
      <span class="dd-opt-left">
        <span class="dd-dot" data-tone="${getScopeTone(s.name)}"></span>
        <span>${escapeHtml(s.name === 'global' ? 'Global' : s.name)}</span>
      </span>
      ${active ? '<svg class="dd-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
    `;
    item.onclick = async () => {
      closeScopeDropdown();
      if (s.name === currentScope) return;
      currentScope = s.name;
      selectedRolloutFile = '';
      renderScopeSelect();
      try {
        const detail = await callServer('memory_get_scope', { scope: currentScope });
        renderScope(detail);
      } catch (err) {
        showToast('加载失败：' + err.message);
      }
    };
    pop.appendChild(item);
  }
}

async function switchView(view) {
  currentView = view;
  for (const btn of $('mainTabs').querySelectorAll('.tab')) {
    btn.setAttribute('aria-selected', btn.dataset.view === view ? 'true' : 'false');
  }
  $('view-overview').hidden = view !== 'overview';
  if ($('view-queue')) $('view-queue').hidden = view !== 'queue';
  $('view-summary').hidden = view !== 'summary';
  $('view-rollouts').hidden = view !== 'rollouts';
  $('view-notes').hidden = view !== 'notes';
  $('view-settings').hidden = view !== 'settings';

  const prevScope = currentScope;
  renderScopeSelect();

  if (view !== 'overview' && view !== 'queue' && view !== 'settings' && currentScope && (currentScope !== prevScope || !scopeDetail || scopeDetail.scope !== currentScope)) {
    selectedRolloutFile = '';
    try {
      const detail = await callServer('memory_get_scope', { scope: currentScope });
      renderScope(detail);
    } catch (err) {
      showToast('加载失败：' + err.message);
    }
  }
}

function updateBudget(text, budget) {
  const bytes = new TextEncoder().encode(text || '').length;
  const pct = Math.min(100, Math.round((bytes / budget) * 100));
  const pill = $('budgetText');
  pill.textContent = `${fmtBytes(bytes)} / ${fmtBytes(budget)} (${pct}%)`;
  const tone = bytes > budget ? 'danger' : pct > 80 ? 'busy' : 'info';
  pill.dataset.tone = tone;

  const ring = $('budgetRingArc');
  if (ring) {
    const r = 6.5;
    const c = 2 * Math.PI * r;
    ring.style.strokeDasharray = `${c.toFixed(2)}`;
    ring.style.strokeDashoffset = `${(c * (1 - pct / 100)).toFixed(2)}`;
    ring.dataset.tone = tone;
  }
}

function updateRatioPreview() {
  const total = Math.max(3000, Math.min(32000, Number($('cfgMaxBytes').value) || 8900));
  const ratio = Math.max(10, Math.min(80, Number($('cfgGlobalRatio').value) || 33));
  const gBytes = Math.round(total * (ratio / 100));
  const pBytes = Math.max(1000, total - gBytes);
  $('cfgRatioVal').textContent = `Global ${ratio}% (${fmtBytes(gBytes)}) / Project ${100 - ratio}% (${fmtBytes(pBytes)})`;
  const pctEl = $('cfgRatioPct');
  if (pctEl) pctEl.textContent = `${ratio}%`;
  const slider = $('cfgGlobalRatio');
  if (slider) {
    const pct = ((ratio - 10) / (80 - 10)) * 100;
    slider.style.setProperty('--pct', `${pct.toFixed(1)}%`);
  }
}

function renderModelDropdown() {
  const label = $('modelTriggerLabel');
  const pop = $('modelPopover');
  if (!label || !pop) return;
  const fam = getModelFamily(cfgModelFamily);
  label.textContent = fam.label;
  pop.innerHTML = '';
  for (const m of MODEL_FAMILIES) {
    const active = m.id === cfgModelFamily;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'dd-option';
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', active ? 'true' : 'false');
    item.innerHTML = `
      <span>${escapeHtml(m.label)}</span>
      ${active ? '<svg class="dd-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
    `;
    item.onclick = () => {
      cfgModelFamily = m.id;
      if (!m.efforts.some(([e]) => e === cfgModelEffort)) {
        cfgModelEffort = cfgModelEffort === 'xhigh' && m.efforts.some(([e]) => e === 'high') ? 'high' : m.defaultEffort;
      }
      cfgModelValue = composeModelId(cfgModelFamily, cfgModelEffort);
      renderModelDropdown();
      renderEffortDropdown();
      closeAllDropdowns();
    };
    pop.appendChild(item);
  }
}

function renderEffortDropdown() {
  const label = $('effortTriggerLabel');
  const pop = $('effortPopover');
  if (!label || !pop) return;
  const fam = getModelFamily(cfgModelFamily);
  const matched = fam.efforts.find(([e]) => e === cfgModelEffort) || fam.efforts[0];
  label.textContent = matched ? matched[1] : cfgModelEffort;
  pop.innerHTML = '';
  for (const [val, name] of fam.efforts) {
    const active = val === cfgModelEffort;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'dd-option';
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', active ? 'true' : 'false');
    item.innerHTML = `
      <span>${escapeHtml(name)}</span>
      ${active ? '<svg class="dd-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
    `;
    item.onclick = () => {
      cfgModelEffort = val;
      cfgModelValue = composeModelId(cfgModelFamily, cfgModelEffort);
      renderEffortDropdown();
      closeAllDropdowns();
    };
    pop.appendChild(item);
  }
}

function renderTimeDropdown() {
  const label = $('timeTriggerLabel');
  const hCol = $('timeHours');
  const mCol = $('timeMinutes');
  if (!label || !hCol || !mCol) return;
  const [curH, curM] = (cfgTimeValue || '23:30').split(':');
  label.textContent = `${curH || '23'}:${curM || '30'}`;

  hCol.innerHTML = '';
  for (let h = 0; h < 24; h++) {
    const hh = String(h).padStart(2, '0');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dd-option time-opt';
    btn.setAttribute('aria-selected', hh === curH ? 'true' : 'false');
    btn.textContent = hh;
    btn.onclick = () => {
      cfgTimeValue = `${hh}:${curM || '30'}`;
      renderTimeDropdown();
    };
    hCol.appendChild(btn);
  }

  mCol.innerHTML = '';
  for (const mm of ['00', '10', '15', '20', '30', '40', '45', '50']) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dd-option time-opt';
    btn.setAttribute('aria-selected', mm === curM ? 'true' : 'false');
    btn.textContent = mm;
    btn.onclick = () => {
      cfgTimeValue = `${curH || '23'}:${mm}`;
      renderTimeDropdown();
      closeAllDropdowns();
    };
    mCol.appendChild(btn);
  }
}

function renderSettings(data) {
  const mcp = data.supermemory_mcp || {};
  const cfg = data.config || {};
  const badge = $('smStatusPill');
  const detail = $('smStatusDetail');
  if (badge && detail) {
    if (mcp.connected) {
      badge.dataset.tone = 'ok';
      badge.innerHTML = `<span class="dot"></span>已连接 (${mcp.schema_count} 工具)`;
      detail.textContent = `${mcp.transport === 'remote' ? 'Remote MCP' : 'Stdio MCP'} · ${mcp.endpoint || 'supermemory'}`;
    } else if (mcp.configured) {
      badge.dataset.tone = 'busy';
      badge.innerHTML = '<span class="dot"></span>已配置未激活';
      detail.textContent = `已在 mcp_config.json 中检测到，但尚未加载工具 Schema`;
    } else {
      badge.dataset.tone = 'danger';
      badge.innerHTML = '<span class="dot"></span>未检测到 MCP';
      detail.textContent = `未在 mcp_config.json 中找到 supermemory 配置`;
    }
  }
  $('cfgSmEnabled').checked = cfg.supermemory_enabled !== false;
  if ($('cfgAutoUpdate')) $('cfgAutoUpdate').checked = cfg.auto_check_update !== false;
  if ($('cfgConsolidationToast')) $('cfgConsolidationToast').checked = cfg.consolidation_toast !== false;
  currentLang = cfg.language === 'en' ? 'en' : 'zh';
  applyI18n();
  cfgTimeValue = cfg.schedule_time || '23:30';
  cfgModelValue = cfg.model || 'gemini-4-hydrogen-medium';
  const parsedModel = parseModelId(cfgModelValue);
  cfgModelFamily = parsedModel.family;
  cfgModelEffort = parsedModel.effort;
  renderTimeDropdown();
  renderModelDropdown();
  renderEffortDropdown();
  $('cfgMaxBytes').value = String(cfg.max_inject_bytes || 8900);
  $('cfgGlobalRatio').value = String(cfg.global_ratio || 33);
  updateRatioPreview();
}

function showHoverTip(e, text) {
  const tip = $('hoverTip');
  if (!tip || !text) return;
  tip.textContent = text;
  tip.classList.add('show');
  const pad = 12;
  const w = tip.offsetWidth || 160;
  const h = tip.offsetHeight || 28;
  let x = e.clientX + pad;
  let y = e.clientY - h - 10;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
  if (y < 8) y = e.clientY + 14;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

function hideHoverTip() {
  const tip = $('hoverTip');
  if (tip) tip.classList.remove('show');
}

function renderSpark(el, items, valueKey, formatVal) {
  if (!el) return;
  const arr = items.length >= 2 ? items : [{ date: '', label: '', [valueKey]: 0 }, ...items];
  const values = arr.map((d) => d[valueKey] || 0);
  const max = Math.max(1, ...values);
  const pts = arr.map((d, i) => ({
    x: (i / (arr.length - 1)) * 300,
    y: 34 - ((d[valueKey] || 0) / max) * 28,
    date: d.date || d.label || '',
    val: d[valueKey] || 0
  }));
  const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  el.innerHTML = `
    <svg viewBox="0 0 300 36" class="pt-spark" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="0,36 ${line} 300,36" fill="currentColor" opacity="0.09" />
      <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" />
      <line class="spark-cursor" x1="0" y1="2" x2="0" y2="36" hidden />
      <circle class="spark-dot" cx="0" cy="0" r="3" hidden />
    </svg>
  `;
  const svg = el.querySelector('svg');
  const cursor = svg.querySelector('.spark-cursor');
  const dot = svg.querySelector('.spark-dot');
  svg.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(ratio * (pts.length - 1));
    const p = pts[idx];
    if (!p) return;
    cursor.setAttribute('x1', p.x.toFixed(1));
    cursor.setAttribute('x2', p.x.toFixed(1));
    cursor.removeAttribute('hidden');
    dot.setAttribute('cx', p.x.toFixed(1));
    dot.setAttribute('cy', p.y.toFixed(1));
    dot.removeAttribute('hidden');
    showHoverTip(e, `${p.date} · ${formatVal(p.val)}`);
  });
  svg.addEventListener('mouseleave', () => {
    cursor.setAttribute('hidden', '');
    dot.setAttribute('hidden', '');
    hideHoverTip();
  });
}

function renderUptimeStrip(host, points) {
  if (!host) return;
  const slice = (points || []).slice(-14);
  if (slice.length === 0) {
    host.innerHTML = '';
    return;
  }
  const maxR = Math.max(1, ...slice.map((d) => d.rollouts || 0));
  host.innerHTML = `<div class="uptime-strip">${slice.map((d) => {
    const r = d.rollouts || 0;
    const active = r > 0;
    const h = active ? Math.max(8, Math.round((r / maxR) * 26)) : 3;
    const tip = `${d.date} · ${active ? `${r} 条整理产出` : '无整理产出'}`;
    return `<span class="uptime-bar${active ? ' active' : ''}" style="height:${h}px" data-tip="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}"></span>`;
  }).join('')}</div>`;
  const strip = host.querySelector('.uptime-strip');
  if (strip) {
    strip.onmousemove = (e) => {
      const bar = e.target.closest('.uptime-bar');
      if (bar?.dataset.tip) showHoverTip(e, bar.dataset.tip);
      else hideHoverTip();
    };
    strip.onmouseleave = () => hideHoverTip();
  }
}

function renderHeatmap() {
  const grid = $('heatmapGrid');
  const axis = $('heatmapAxis');
  if (!grid || !overview) return;

  const map = overview.activity_by_date || {};
  const qStartMonth = (heatmapQuarter - 1) * 3; // 0, 3, 6, 9

  // First pass: find maxVal & activeDays across the quarter
  let maxVal = 0;
  let activeDays = 0;
  const monthBuckets = [];
  for (let offset = 0; offset < 3; offset++) {
    const m = qStartMonth + offset;
    const daysInMonth = new Date(heatmapYear, m + 1, 0).getDate();
    const firstDow = new Date(heatmapYear, m, 1).getDay();
    const days = [];
    let mActive = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const mm = String(m + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      const key = `${heatmapYear}-${mm}-${dd}`;
      const info = map[key] || { rollouts: 0, bytes: 0 };
      const val = heatmapMode === 'bytes' ? info.bytes : info.rollouts;
      if (val > maxVal) maxVal = val;
      if (val > 0) {
        activeDays++;
        mActive++;
      }
      days.push({ day, key, rollouts: info.rollouts, bytes: info.bytes, val });
    }
    monthBuckets.push({ m, firstDow, days, mActive });
  }

  if ($('heatQuarterLabel')) {
    $('heatQuarterLabel').textContent = `${heatmapYear} Q${heatmapQuarter}`;
  }
  const now = new Date();
  const curY = now.getFullYear();
  const curQ = Math.floor(now.getMonth() / 3) + 1;
  if ($('btnHeatNext')) {
    $('btnHeatNext').disabled = heatmapYear > curY || (heatmapYear === curY && heatmapQuarter >= curQ);
  }
  if ($('heatSummaryPill')) {
    $('heatSummaryPill').textContent = currentLang === 'en'
      ? `${activeDays} active days`
      : `本季 ${activeDays} 天活跃`;
  }

  const monthNamesZh = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
  const monthNamesEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const wdZh = ['日', '一', '二', '三', '四', '五', '六'];
  const wdEn = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const mNames = currentLang === 'en' ? monthNamesEn : monthNamesZh;
  const wds = currentLang === 'en' ? wdEn : wdZh;

  grid.className = 'q-months';
  grid.innerHTML = monthBuckets.map((mb) => {
    const blanks = Array.from({ length: mb.firstDow }, () => '<span class="pt-heat-cell is-empty" aria-hidden="true"></span>').join('');
    const dayCells = mb.days.map((c) => {
      let style = '';
      let cls = 'pt-heat-cell';
      if (c.val > 0 && maxVal > 0) {
        const ratio = c.val / maxVal;
        const pct = ratio > 0.75 ? 92 : ratio > 0.45 ? 72 : ratio > 0.2 ? 52 : 34;
        style = `style="background:color-mix(in srgb, var(--chart-1) ${pct}%, var(--subtle))"`;
        cls += ' is-active';
      }
      const tip = `${c.key} · ${c.rollouts} 条记录 · ${fmtBytes(c.bytes)}`;
      return `<span class="${cls}" ${style} data-tip="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">${c.day}</span>`;
    }).join('');
    const subText = mb.mActive > 0
      ? (currentLang === 'en' ? `${mb.mActive}d` : `${mb.mActive} 天`)
      : '';
    return `
      <div class="q-month">
        <div class="q-month-head"><span>${mNames[mb.m]}</span><span class="q-month-sub">${subText}</span></div>
        <div class="q-weekdays">${wds.map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="q-days">${blanks}${dayCells}</div>
      </div>`;
  }).join('');

  if (axis) axis.innerHTML = '';

  grid.onmousemove = (e) => {
    const cell = e.target.closest('.pt-heat-cell:not(.is-empty)');
    if (cell?.dataset.tip) showHoverTip(e, cell.dataset.tip);
    else hideHoverTip();
  };
  grid.onmouseleave = () => hideHoverTip();
}

function renderOverview(data) {
  const prevRunAt = lastSeenRunAt;
  if (data.last_successful_run_at) {
    lastSeenRunAt = data.last_successful_run_at;
  }
  overview = data;
  if (prevRunAt && data.last_successful_run_at && data.last_successful_run_at !== prevRunAt && data.config?.consolidation_toast !== false) {
    showConsolidationToast(data);
  }
  const scopes = data.scopes || [];
  const totalRollouts = scopes.reduce((a, s) => a + (s.rollout_count || 0), 0);
  const totalBytes = scopes.reduce((a, s) => a + (s.bytes || 0), 0);
  const totalBudget = scopes.reduce((a, s) => a + (s.budget || 0), 0);
  const usedPct = totalBudget > 0 ? Math.round((totalBytes / totalBudget) * 100) : 0;

  $('mTracked').textContent = String(data.tracked_conversations ?? 0);
  $('mTrackedSub').innerHTML = `<span class="kpi-dot" style="background:var(--success)"></span>${totalRollouts} Rollouts <span class="kpi-dot" style="background:var(--chart-1);margin-left:8px"></span>${scopes.length} 空间`;

  $('mTotalBytes').textContent = fmtBytes(totalBytes);
  $('mTotalBytesSub').innerHTML = `总预算 ${fmtBytes(totalBudget)} · 占用 <strong style="color:${usedPct > 80 ? 'var(--warning)' : 'var(--success)'}">${usedPct}%</strong>`;

  $('mQueue').textContent = String(data.queue_count ?? 0);
  $('mQueueSub').textContent = `上次整理 ${fmtTime(data.last_successful_run_at)}`;

  const trend = data.daily_trend || [];
  renderSpark($('sparkTracked'), trend, 'rollouts', (v) => `${v} 条记录`);
  renderSpark($('sparkBytes'), trend, 'bytes', (v) => fmtBytes(v));
  renderUptimeStrip($('sparkQueue'), trend);

  $('modelPill').textContent = formatModelLabel(data.model || 'gemini-4-hydrogen-medium');

  const busy = Boolean(data.lock?.active);
  $('statusPill').dataset.tone = busy ? 'busy' : 'ok';
  $('statusText').textContent = busy ? t('status_busy') : t('status_ok');
  $('btnUnlock').hidden = !(data.lock?.active || data.lock?.stale);

  const names = scopes.map((s) => s.name);
  if (!names.includes(currentScope)) {
    currentScope = names.find((n) => n !== 'global') || 'global';
  }
  renderScopeSelect();
  renderHeatmap();
  renderSettings(data);
  if ($('overviewCapPill') && data.config?.max_inject_bytes) {
    $('overviewCapPill').textContent = `开场拼装上限 ${data.config.max_inject_bytes.toLocaleString()} B`;
  }

  // Scopes table
  const tbody = $('scopesTableBody');
  tbody.innerHTML = '';
  for (const s of data.scopes || []) {
    const pct = Math.min(100, Math.round((s.bytes / s.budget) * 100));
    const cls = s.bytes > s.budget ? 'over' : pct > 80 ? 'warn' : '';
    const tone = getScopeTone(s.name);
    const tr = document.createElement('tr');
    tr.style.cursor = 'pointer';
    tr.innerHTML = `
      <td><span class="scope-tag" data-tone="${tone}"><span class="dot"></span>${escapeHtml(s.name === 'global' ? 'Global' : s.name)}</span></td>
      <td><div class="bar"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div></td>
      <td class="num">${fmtBytes(s.bytes)} / ${fmtBytes(s.budget)}</td>
      <td class="num">${s.rollout_count}</td>
      <td class="num">${s.note_count}</td>
    `;
    tr.onclick = async () => {
      currentScope = s.name;
      await switchView('summary');
      const detail = await callServer('memory_get_scope', { scope: currentScope });
      renderScope(detail);
    };
    tbody.appendChild(tr);
  }

  // Queue table
  const items = data.queue_items || [];
  const badge = $('queueBadge');
  badge.textContent = `${items.length} 条`;
  badge.dataset.tone = items.length > 0 ? 'busy' : 'ok';
  const tabBadge = $('queueTabBadge');
  if (tabBadge) {
    tabBadge.textContent = String(items.length);
    tabBadge.hidden = items.length === 0;
  }
  const qWrap = $('queueTableWrap');
  if (items.length === 0) {
    qWrap.innerHTML = `<div class="empty">${currentLang === 'en' ? 'No pending conversations to consolidate' : '当前没有待整理的新对话'}</div>`;
  } else {
    qWrap.innerHTML = `
      <table class="queue-table">
        <colgroup>
          <col />
          <col style="width:155px" />
          <col style="width:100px" />
          <col style="width:154px" />
        </colgroup>
        <thead><tr><th>${t('th_conv')}</th><th>${t('th_scope')}</th><th class="num">${t('th_time')}</th><th class="num">${currentLang === 'en' ? 'Ignore' : '屏蔽'}</th></tr></thead>
        <tbody>
          ${items.map((it) => {
            const fullTitle = (it.title || it.conversation_id || '').trim();
            const ns = it.namespace || 'global';
            const tip = it.title && it.title !== it.conversation_id
              ? `${fullTitle}\nID: ${it.conversation_id}`
              : it.conversation_id;
            return `
            <tr>
              <td class="queue-title-cell"><span class="queue-title" title="${escapeHtml(tip)}">${escapeHtml(fullTitle)}</span></td>
              <td class="queue-scope-cell"><span class="scope-tag" data-tone="${getScopeTone(ns)}"><span class="dot"></span>${escapeHtml(ns)}</span></td>
              <td class="num queue-time-cell" style="color:var(--fg-muted)">${fmtTime(it.queued_at)}</td>
              <td class="num" style="white-space:nowrap">
                <button type="button" class="btn btn-ignore-conv" style="height:24px;padding:0 7px;font-size:11px" data-id="${escapeHtml(it.conversation_id)}" data-title="${escapeHtml(fullTitle)}" data-ns="${escapeHtml(ns)}">${currentLang === 'en' ? 'Chat' : '屏蔽对话'}</button>
                ${ns !== 'global' ? `<button type="button" class="btn btn-ignore-scope" style="height:24px;padding:0 7px;font-size:11px;margin-left:4px" data-ns="${escapeHtml(ns)}">${currentLang === 'en' ? 'Space' : '屏蔽空间'}</button>` : ''}
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    `;
    for (const btn of qWrap.querySelectorAll('.btn-ignore-conv')) {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          await callServer('memory_ignore_conversation', {
            conversation_id: btn.dataset.id,
            title: btn.dataset.title,
            namespace: btn.dataset.ns
          });
          showToast(currentLang === 'en' ? 'Conversation ignored' : '已屏蔽该对话，不再收集记忆');
          await refreshAll();
        } catch (err) {
          showToast((currentLang === 'en' ? 'Failed: ' : '操作失败：') + err.message);
          btn.disabled = false;
        }
      };
    }
    for (const btn of qWrap.querySelectorAll('.btn-ignore-scope')) {
      btn.onclick = async () => {
        const ns = (btn.dataset.ns || '').trim().toLowerCase();
        if (!ns || ns === 'global') return;
        btn.disabled = true;
        const cur = overview?.config?.ignored_scopes || [];
        const next = cur.includes(ns) ? cur : [...cur, ns];
        try {
          await callServer('memory_save_config', { ignored_scopes: next });
          showToast(currentLang === 'en' ? `Excluded space ${ns}` : `已屏蔽项目空间：${ns}`);
          await refreshAll();
        } catch (err) {
          showToast((currentLang === 'en' ? 'Failed: ' : '操作失败：') + err.message);
          btn.disabled = false;
        }
      };
    }
  }

  // Ignored tab (both ignored project spaces + ignored conversations)
  const ignoredItems = data.ignored_items || [];
  const ignoredScopes = data.config?.ignored_scopes || [];
  const totalIgnored = ignoredItems.length + ignoredScopes.length;
  const ignBadge = $('ignoredCountBadge');
  if (ignBadge) {
    ignBadge.textContent = String(totalIgnored);
    ignBadge.hidden = totalIgnored === 0;
  }
  const ignWrap = $('ignoredTableWrap');
  if (ignWrap) {
    const scopesBarHtml = ignoredScopes.length > 0 ? `
      <div style="padding:12px 16px;border-bottom:1px solid var(--border-soft);display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="font-size:12px;color:var(--fg-muted);font-weight:500">${currentLang === 'en' ? 'Ignored spaces:' : '已屏蔽空间：'}</span>
        ${ignoredScopes.map((sc) => `
          <span class="pill" data-tone="busy" style="gap:6px;padding-right:6px">
            <span>${escapeHtml(sc)}</span>
            <button type="button" class="btn-rm-ign-scope" data-scope="${escapeHtml(sc)}" style="border:none;background:transparent;color:inherit;cursor:pointer;padding:0 2px;font-size:13px;line-height:1" aria-label="Remove">×</button>
          </span>
        `).join('')}
      </div>
    ` : '';

    if (ignoredItems.length === 0 && ignoredScopes.length === 0) {
      ignWrap.innerHTML = `<div class="empty">${currentLang === 'en' ? 'No ignored conversations or spaces' : '当前没有已屏蔽的对话或空间'}</div>`;
    } else if (ignoredItems.length === 0) {
      ignWrap.innerHTML = scopesBarHtml + `<div class="empty">${currentLang === 'en' ? 'No ignored conversations' : '暂无单独屏蔽的对话'}</div>`;
    } else {
      ignWrap.innerHTML = scopesBarHtml + `
        <table class="queue-table">
          <colgroup>
            <col />
            <col style="width:170px" />
            <col style="width:110px" />
            <col style="width:92px" />
          </colgroup>
          <thead><tr><th>${t('th_conv')}</th><th>${t('th_scope')}</th><th class="num">${currentLang === 'en' ? 'Ignored At' : '屏蔽时间'}</th><th class="num"></th></tr></thead>
          <tbody>
            ${ignoredItems.map((it) => {
              const fullTitle = (it.title || it.conversation_id || '').trim();
              return `
              <tr>
                <td class="queue-title-cell"><span class="queue-title" title="${escapeHtml(it.conversation_id)}">${escapeHtml(fullTitle)}</span></td>
                <td class="queue-scope-cell"><span class="scope-tag" data-tone="${getScopeTone(it.namespace || 'global')}"><span class="dot"></span>${escapeHtml(it.namespace || 'global')}</span></td>
                <td class="num queue-time-cell" style="color:var(--fg-muted)">${fmtTime(it.ignored_at)}</td>
                <td class="num"><button type="button" class="btn btn-unignore-conv" style="height:24px;padding:0 8px;font-size:11.5px" data-id="${escapeHtml(it.conversation_id)}">${currentLang === 'en' ? 'Restore' : '取消屏蔽'}</button></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      `;
    }
    for (const btn of ignWrap.querySelectorAll('.btn-unignore-conv')) {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          await callServer('memory_unignore_conversation', { conversation_id: btn.dataset.id });
          showToast(currentLang === 'en' ? 'Conversation restored' : '已取消屏蔽');
          await refreshAll();
        } catch (err) {
          showToast((currentLang === 'en' ? 'Failed: ' : '操作失败：') + err.message);
          btn.disabled = false;
        }
      };
    }
    for (const btn of ignWrap.querySelectorAll('.btn-rm-ign-scope')) {
      btn.onclick = async () => {
        const target = btn.dataset.scope;
        const next = ignoredScopes.filter((s) => s !== target);
        try {
          await callServer('memory_save_config', { ignored_scopes: next });
          showToast(currentLang === 'en' ? `Restored space ${target}` : `已取消屏蔽空间：${target}`);
          await refreshAll();
        } catch (err) {
          showToast((currentLang === 'en' ? 'Failed: ' : '保存失败：') + err.message);
        }
      };
    }
  }
}

function renderRolloutList() {
  const list = $('rolloutList');
  const query = ($('rolloutSearch').value || '').trim().toLowerCase();
  const rollouts = (scopeDetail?.rollouts || []).filter(
    (r) => !query || r.title.toLowerCase().includes(query) || (r.date || '').includes(query)
  );

  list.innerHTML = '';
  if (rollouts.length === 0) {
    list.innerHTML = '<div class="empty">暂无匹配的 Rollout 记录</div>';
    if (!selectedRolloutFile) {
      $('rolloutDetailBody').innerHTML = '<div class="empty">整理完成后，对话提炼历史将显示在这里</div>';
    }
    return;
  }

  for (const r of rollouts) {
    const row = document.createElement('div');
    row.className = 'rollout-row';
    row.dataset.file = r.file;
    row.dataset.active = r.file === selectedRolloutFile ? 'true' : 'false';
    const timeLabel = r.date || fmtTime(r.mtime);
    row.innerHTML = `
      <div style="min-width:0;flex:1">
        <div class="rollout-title">${escapeHtml(r.title)}</div>
        <div class="rollout-tags">
          <span class="mini-tag" data-tone="time">${escapeHtml(timeLabel)}</span>
          <span class="mini-tag" data-tone="size">${fmtBytes(r.bytes)}</span>
        </div>
      </div>
      <button type="button" class="row-del-btn" title="删除记录" aria-label="删除记录">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
      </button>
    `;
    row.onclick = () => selectRollout(r);
    row.querySelector('.row-del-btn').onclick = async (e) => {
      e.stopPropagation();
      try {
        await callServer('memory_delete_rollout', { scope: currentScope, file: r.file });
        if (selectedRolloutFile === r.file) selectedRolloutFile = '';
        showToast('已删除记录');
        await refreshAll();
      } catch (err) {
        showToast('删除失败：' + err.message);
      }
    };
    list.appendChild(row);
  }

  if (!selectedRolloutFile && rollouts.length > 0) {
    selectRollout(rollouts[0]);
  }
}

async function selectRollout(r) {
  selectedRolloutFile = r.file;
  for (const row of $('rolloutList').querySelectorAll('.rollout-row')) {
    row.dataset.active = row.dataset.file === r.file ? 'true' : 'false';
  }
  $('rolloutDetailBody').innerHTML = '<div class="empty">加载中…</div>';
  try {
    const res = await callServer('memory_read_rollout', { scope: currentScope, file: r.file });
    $('rolloutDetailBody').innerHTML = renderMarkdown(res?.content || '');
  } catch (err) {
    $('rolloutDetailBody').innerHTML = `<div class="empty">读取失败：${escapeHtml(err.message)}</div>`;
  }
}

function renderScope(detail) {
  if (!detail) return;
  scopeDetail = detail;
  currentScope = detail.scope || currentScope;
  renderScopeSelect();

  // Summary view
  $('summaryTitle').textContent = `${currentScope === 'global' ? 'Global' : currentScope} · memory_summary.md`;
  $('summaryEditor').value = detail.summary || '';
  $('summaryEditor').dataset.budget = String(detail.budget || 6000);
  $('summaryPreview').innerHTML = renderMarkdown(detail.summary);
  updateBudget(detail.summary, detail.budget || 6000);

  // Notes view
  const notes = detail.notes || [];
  $('notesCountPill').textContent = `${notes.length} 条待合并`;
  const nList = $('notesList');
  nList.innerHTML = '';
  if (notes.length === 0) {
    nList.innerHTML = '<div class="empty">暂无待合并便签</div>';
  } else {
    for (const n of notes) {
      const row = document.createElement('div');
      row.className = 'rollout-row';
      row.style.cursor = 'default';
      row.innerHTML = `
        <div style="min-width:0;flex:1">
          <div class="rollout-title">${escapeHtml(n.content)}</div>
          <div class="rollout-tags"><span class="mini-tag" data-tone="time">${fmtTime(n.mtime)}</span></div>
        </div>
        <button class="btn danger">删除</button>
      `;
      row.querySelector('button').onclick = async () => {
        try {
          await callServer('memory_delete_note', { scope: currentScope, file: n.file });
          showToast('已删除便签');
          const fresh = await callServer('memory_get_scope', { scope: currentScope });
          renderScope(fresh);
        } catch (err) {
          showToast('删除失败：' + err.message);
        }
      };
      nList.appendChild(row);
    }
  }

  // Rollouts view
  renderRolloutList();
}

async function refreshAll() {
  const ov = await callServer('memory_get_overview', {});
  renderOverview(ov);
  const detail = await callServer('memory_get_scope', { scope: currentScope });
  renderScope(detail);
}

function bindEvents() {
  for (const btn of $('mainTabs').querySelectorAll('.tab')) {
    btn.onclick = () => switchView(btn.dataset.view);
  }

  $('scopeTrigger').onclick = (e) => {
    e.stopPropagation();
    toggleDropdown('scope', 'scopePopover', 'scopeTrigger');
  };

  $('modelTrigger').onclick = (e) => {
    e.stopPropagation();
    toggleDropdown('model', 'modelPopover', 'modelTrigger');
  };

  $('effortTrigger').onclick = (e) => {
    e.stopPropagation();
    toggleDropdown('effort', 'effortPopover', 'effortTrigger');
  };

  $('timeTrigger').onclick = (e) => {
    e.stopPropagation();
    toggleDropdown('time', 'timePopover', 'timeTrigger');
  };

  document.addEventListener('click', (e) => {
    if (!openDropdown) return;
    const wraps = ['scopeSelectWrap', 'modelSelectWrap', 'effortSelectWrap', 'timeSelectWrap'];
    if (!wraps.some((id) => $(id)?.contains(e.target))) {
      closeAllDropdowns();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openDropdown) closeAllDropdowns();
  });

  for (const btn of $('heatmapTabs').querySelectorAll('.tab')) {
    btn.onclick = () => {
      heatmapMode = btn.dataset.hmode;
      for (const b of $('heatmapTabs').querySelectorAll('.tab')) {
        b.setAttribute('aria-selected', b.dataset.hmode === heatmapMode ? 'true' : 'false');
      }
      renderHeatmap();
    };
  }

  for (const btn of $('modeTabs').querySelectorAll('.tab')) {
    btn.onclick = () => {
      summaryMode = btn.dataset.mode;
      for (const b of $('modeTabs').querySelectorAll('.tab')) {
        b.setAttribute('aria-selected', b.dataset.mode === summaryMode ? 'true' : 'false');
      }
      const isEdit = summaryMode === 'edit';
      $('summaryPreview').hidden = isEdit;
      $('summaryEditor').hidden = !isEdit;
      $('btnSaveSummary').hidden = !isEdit;
    };
  }

  $('summaryEditor').addEventListener('input', () => {
    updateBudget($('summaryEditor').value, Number($('summaryEditor').dataset.budget || 6000));
  });

  $('btnSaveSummary').onclick = async () => {
    try {
      const content = $('summaryEditor').value;
      await callServer('memory_save_summary', { scope: currentScope, content });
      $('summaryPreview').innerHTML = renderMarkdown(content);
      showToast('已保存 memory_summary.md');
      await refreshAll();
    } catch (err) {
      showToast('保存失败：' + err.message);
    }
  };

  for (const chip of document.querySelectorAll('.chip[data-prefix]')) {
    chip.onclick = () => {
      const input = $('noteInput');
      if (!input.value.startsWith(chip.dataset.prefix)) {
        input.value = chip.dataset.prefix + input.value;
      }
      input.focus();
    };
  }

  $('btnAddNote').onclick = async () => {
    const text = $('noteInput').value.trim();
    if (!text) return;
    try {
      await callServer('memory_add_note', { scope: currentScope, content: text });
      $('noteInput').value = '';
      showToast('已添加便签');
      await refreshAll();
    } catch (err) {
      showToast('添加失败：' + err.message);
    }
  };

  $('noteInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btnAddNote').click();
  });

  $('rolloutSearch').addEventListener('input', () => renderRolloutList());

  $('cfgMaxBytes').addEventListener('input', updateRatioPreview);
  $('cfgGlobalRatio').addEventListener('input', updateRatioPreview);

  $('btnBytesDec').onclick = () => {
    const cur = Number($('cfgMaxBytes').value) || 8900;
    $('cfgMaxBytes').value = String(Math.max(3000, cur - 500));
    updateRatioPreview();
  };
  $('btnBytesInc').onclick = () => {
    const cur = Number($('cfgMaxBytes').value) || 8900;
    $('cfgMaxBytes').value = String(Math.min(32000, cur + 500));
    updateRatioPreview();
  };

  $('btnSaveConfig').onclick = async () => {
    try {
      await callServer('memory_save_config', {
        supermemory_enabled: $('cfgSmEnabled').checked,
        schedule_time: cfgTimeValue || '23:30',
        model: cfgModelValue || 'gemini-4-hydrogen-medium',
        max_inject_bytes: Number($('cfgMaxBytes').value) || 8900,
        global_ratio: Number($('cfgGlobalRatio').value) || 33,
        auto_check_update: $('cfgAutoUpdate') ? $('cfgAutoUpdate').checked : true,
        consolidation_toast: $('cfgConsolidationToast') ? $('cfgConsolidationToast').checked : true,
        language: currentLang
      });
      showToast(currentLang === 'en' ? 'Settings saved' : '设置已保存');
      await refreshAll();
    } catch (err) {
      showToast((currentLang === 'en' ? 'Save failed: ' : '保存失败：') + err.message);
    }
  };

  for (const btn of $('langTabs')?.querySelectorAll('.tab') || []) {
    btn.onclick = () => {
      currentLang = btn.dataset.lang === 'en' ? 'en' : 'zh';
      applyI18n();
      if (overview) renderOverview(overview);
    };
  }

  if ($('btnCloseUpdModal')) $('btnCloseUpdModal').onclick = () => closeUpdateModal(true);
  if ($('btnDismissUpdModal')) $('btnDismissUpdModal').onclick = () => closeUpdateModal(true);
  if ($('updateModalBackdrop')) {
    $('updateModalBackdrop').onclick = (e) => {
      if (e.target === $('updateModalBackdrop')) closeUpdateModal(true);
    };
  }
  if ($('btnConfirmUpdModal')) {
    $('btnConfirmUpdModal').onclick = async () => {
      const btn = $('btnConfirmUpdModal');
      btn.disabled = true;
      btn.textContent = currentLang === 'en' ? 'Updating...' : '更新中...';
      try {
        const tag = cachedUpdateInfo?.latest_tag || latestUpdateTag;
        const res = await callServer('memory_apply_update', { tag });
        closeUpdateModal(false);
        showToast(res?.message || (currentLang === 'en' ? 'Updated! Click Hot Reload.' : '更新完成，请点击热重载'));
      } catch (err) {
        showToast((currentLang === 'en' ? 'Update failed: ' : '自动更新失败：') + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = t('modal_upd_now');
      }
    };
  }
  if ($('btnCloseCToast')) {
    $('btnCloseCToast').onclick = () => $('consolidationToast')?.classList.remove('show');
  }

  for (const btn of $('queueSubTabs')?.querySelectorAll('.tab') || []) {
    btn.onclick = () => {
      queueSubView = btn.dataset.qtab === 'ignored' ? 'ignored' : 'pending';
      for (const b of $('queueSubTabs').querySelectorAll('.tab')) {
        b.setAttribute('aria-selected', b.dataset.qtab === queueSubView ? 'true' : 'false');
      }
      if ($('queueTableWrap')) $('queueTableWrap').hidden = queueSubView !== 'pending';
      if ($('ignoredTableWrap')) $('ignoredTableWrap').hidden = queueSubView !== 'ignored';
    };
  }

  const addIgnoredScope = async () => {
    const input = $('ignoredScopeInput');
    const val = (input?.value || '').trim().toLowerCase();
    if (!val) return;
    if (val === 'global') {
      showToast(currentLang === 'en' ? 'Cannot ignore global space' : '不能屏蔽 global 全局空间');
      return;
    }
    const cur = overview?.config?.ignored_scopes || [];
    if (cur.includes(val)) {
      input.value = '';
      return;
    }
    try {
      await callServer('memory_save_config', { ignored_scopes: [...cur, val] });
      input.value = '';
      showToast(currentLang === 'en' ? `Excluded ${val}` : `已屏蔽项目空间：${val}`);
      await refreshAll();
    } catch (err) {
      showToast((currentLang === 'en' ? 'Failed: ' : '保存失败：') + err.message);
    }
  };
  if ($('btnAddIgnoredScope')) $('btnAddIgnoredScope').onclick = addIgnoredScope;
  if ($('ignoredScopeInput')) {
    $('ignoredScopeInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addIgnoredScope();
      }
    });
  }

  if ($('btnHeatPrev')) {
    $('btnHeatPrev').onclick = () => {
      heatmapQuarter--;
      if (heatmapQuarter < 1) {
        heatmapQuarter = 4;
        heatmapYear--;
      }
      renderHeatmap();
    };
  }
  if ($('btnHeatNext')) {
    $('btnHeatNext').onclick = () => {
      const now = new Date();
      const curY = now.getFullYear();
      const curQ = Math.floor(now.getMonth() / 3) + 1;
      if (heatmapYear > curY || (heatmapYear === curY && heatmapQuarter >= curQ)) return;
      heatmapQuarter++;
      if (heatmapQuarter > 4) {
        heatmapQuarter = 1;
        heatmapYear++;
      }
      renderHeatmap();
    };
  }

  const closeDelScopeModal = () => {
    if ($('deleteScopeModalBackdrop')) $('deleteScopeModalBackdrop').hidden = true;
  };
  if ($('btnDeleteScope')) {
    $('btnDeleteScope').onclick = () => {
      if (!currentScope || currentScope === 'global') return;
      const body = $('delScopeModalBody');
      if (body) {
        body.innerHTML = currentLang === 'en'
          ? `Delete local memory space <strong>${escapeHtml(currentScope)}</strong>?<br><span style="color:var(--fg-muted);font-size:12px">This removes its summary, rollouts, notes, and queued items. Cloud Supermemory data is not affected.</span>`
          : `确认删除本地记忆空间 <strong>${escapeHtml(currentScope)}</strong>？<br><span style="color:var(--fg-muted);font-size:12px">将删除该空间的摘要、历史记录、便签及待整理队列项（不影响云端 Supermemory 数据）。</span>`;
      }
      if ($('deleteScopeModalBackdrop')) $('deleteScopeModalBackdrop').hidden = false;
    };
  }
  if ($('btnCloseDelScopeModal')) $('btnCloseDelScopeModal').onclick = closeDelScopeModal;
  if ($('btnCancelDelScope')) $('btnCancelDelScope').onclick = closeDelScopeModal;
  if ($('deleteScopeModalBackdrop')) {
    $('deleteScopeModalBackdrop').onclick = (e) => {
      if (e.target === $('deleteScopeModalBackdrop')) closeDelScopeModal();
    };
  }
  if ($('btnConfirmDelScope')) {
    $('btnConfirmDelScope').onclick = async () => {
      const target = currentScope;
      if (!target || target === 'global') return;
      const btn = $('btnConfirmDelScope');
      btn.disabled = true;
      try {
        await callServer('memory_delete_scope', { scope: target });
        closeDelScopeModal();
        currentScope = 'global';
        selectedRolloutFile = '';
        showToast(currentLang === 'en' ? `Deleted space ${target}` : `已删除空间 ${target}`);
        await refreshAll();
      } catch (err) {
        showToast((currentLang === 'en' ? 'Delete failed: ' : '删除失败：') + err.message);
      } finally {
        btn.disabled = false;
      }
    };
  }

  $('btnUnlock').onclick = async () => {
    try {
      await callServer('memory_unlock', {});
      showToast('已释放锁');
      await refreshAll();
    } catch (err) {
      showToast('释放失败：' + err.message);
    }
  };

  $('btnRefresh').onclick = async () => {
    try {
      await refreshAll();
      showToast('数据已刷新');
    } catch (err) {
      showToast('刷新失败：' + err.message);
    }
  };

  $('btnHotReload').onclick = async () => {
    try {
      const res = await callServer('memory_reload_ui', {});
      if (!res?.html) throw new Error('未获取到最新界面 HTML');
      document.open();
      document.write(res.html);
      document.close();
    } catch (err) {
      showToast('热重载失败：' + err.message);
    }
  };

  let latestUpdateTag = '';

  $('btnCheckUpdate').onclick = async () => {
    const btn = $('btnCheckUpdate');
    const pill = $('updStatusPill');
    const detail = $('updDetail');
    const banner = $('updateBanner');
    const applyBtn = $('btnApplyUpdate');
    btn.disabled = true;
    btn.textContent = '检查中...';
    try {
      const info = await callServer('memory_check_update', {});
      if (info?.error) {
        pill.dataset.tone = 'busy';
        pill.textContent = `当前 v${info.current_version}`;
        detail.textContent = `检查失败：${info.error}`;
        banner.hidden = true;
        applyBtn.hidden = true;
      } else if (info?.has_update) {
        latestUpdateTag = info.latest_tag;
        pill.dataset.tone = 'ok';
        pill.textContent = `发现新版本 ${info.latest_tag}`;
        detail.textContent = `当前版本 v${info.current_version}，可一键更新至 ${info.latest_tag}`;
        $('updNewTagPill').textContent = info.latest_tag;
        $('updReleaseName').textContent = info.release_name || info.latest_tag;
        $('updReleaseNotes').textContent = info.release_notes || '暂无更新说明';
        banner.hidden = false;
        applyBtn.hidden = false;
        showToast(`发现新版本 ${info.latest_tag}`);
      } else {
        pill.dataset.tone = 'ok';
        pill.textContent = `已是最新 v${info.current_version}`;
        detail.textContent = `上次检查：${fmtTime(info.checked_at)}`;
        banner.hidden = true;
        applyBtn.hidden = true;
        showToast('当前已是最新版本');
      }
    } catch (err) {
      showToast('检查更新失败：' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '检查更新';
    }
  };

  $('btnApplyUpdate').onclick = async () => {
    const btn = $('btnApplyUpdate');
    btn.disabled = true;
    btn.textContent = '更新中...';
    try {
      const res = await callServer('memory_apply_update', { tag: latestUpdateTag });
      showToast(res?.message || '更新完成，请点击热重载');
      $('updStatusPill').dataset.tone = 'ok';
      $('updStatusPill').textContent = `已更新至 ${res?.updated_to || latestUpdateTag}`;
      $('updDetail').textContent = '更新完成，点击顶部「热重载」即可立即生效';
      $('updateBanner').hidden = true;
      btn.hidden = true;
    } catch (err) {
      showToast('自动更新失败：' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '立即更新';
    }
  };
}

let hydrated = false;

app.ontoolresult = (result) => {
  const sc = result?.structuredContent;
  if (sc?.overview) {
    hydrated = true;
    renderOverview(sc.overview);
    if (sc.detail) renderScope(sc.detail);
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  bindEvents();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (!hydrated) {
    try {
      await refreshAll();
    } catch (err) {
      showToast('初始化加载失败：' + err.message);
    }
  }

  if (!autoUpdateChecked && overview?.config?.auto_check_update !== false) {
    autoUpdateChecked = true;
    runAutoCheckUpdate(false);
  }

  if (window.__memoryAutoRefreshTimer) {
    clearInterval(window.__memoryAutoRefreshTimer);
  }
  let autoRefreshInFlight = false;
  window.__memoryAutoRefreshTimer = setInterval(async () => {
    if (autoRefreshInFlight || document.hidden) return;
    if (currentView === 'settings') return;
    if (currentView === 'summary' && summaryMode === 'edit') return;
    autoRefreshInFlight = true;
    try {
      await refreshAll();
    } catch {
      // silent background refresh
    } finally {
      autoRefreshInFlight = false;
    }
  }, 60 * 1000);
}

init().catch((err) => showToast('连接失败：' + (err?.message || err)));
