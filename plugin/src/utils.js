export const SCOPE_TONES = ['blue', 'emerald', 'violet', 'amber', 'cyan'];

export function getScopeTone(name) {
  if (name === 'global') return 'violet';
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return SCOPE_TONES[hash % SCOPE_TONES.length];
}

export function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderMarkdown(md) {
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

export function fmtTime(iso) {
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

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}
