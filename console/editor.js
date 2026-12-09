/**
 * Vibe KB — In-Browser Markdown Split-Pane Editor & Save Engine
 * Supports:
 *   1. Local dev server direct disk save (POST /api/save-md via scripts/dev.mjs)
 *   2. Direct GitHub Contents API commit from GitHub Pages (via Fine-grained PAT in localStorage)
 *   3. Zero-auth fallback: local draft auto-save, live preview, Copy MD, Download .md
 */

const GH_CFG_KEY = 'vibe-kb-gh-config';
const DRAFT_PREFIX = 'vibe-kb-draft:';

// In-memory cache of recently saved docs so user sees changes immediately
// before GitHub Pages finishes its ~10s redeploy.
export const sessionDocOverrides = new Map();

let localApiAvailable = false;
let oauthSessionActive = false;

export function setOAuthSessionActive(active) {
  oauthSessionActive = Boolean(active);
}

export function isOAuthSessionActive() {
  return oauthSessionActive;
}

export async function detectLocalDevApi() {
  try {
    const res = await fetch('./api/health', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      localApiAvailable = Boolean(data && data.ok && data.writable);
    }
  } catch (_) {
    localApiAvailable = false;
  }
  return localApiAvailable;
}

export function isLocalDevWritable() {
  return localApiAvailable;
}

export function getGhConfig(manifest) {
  const defaults = parseRepoDefaults(manifest);
  try {
    const raw = sessionStorage.getItem(GH_CFG_KEY) || localStorage.getItem(GH_CFG_KEY);
    if (!raw) return { ...defaults, token: '' };
    const parsed = JSON.parse(raw);
    return {
      repo: parsed.repo || defaults.repo,
      branch: parsed.branch || defaults.branch,
      token: parsed.token || '',
    };
  } catch (_) {
    return { ...defaults, token: '' };
  }
}

export function saveGhConfig(cfg, { persist = true } = {}) {
  const payload = JSON.stringify(cfg);
  try {
    if (persist) {
      localStorage.setItem(GH_CFG_KEY, payload);
      sessionStorage.removeItem(GH_CFG_KEY);
    } else {
      sessionStorage.setItem(GH_CFG_KEY, payload);
      localStorage.removeItem(GH_CFG_KEY);
    }
  } catch (_) {}
}

export function clearGhToken(manifest) {
  const cur = getGhConfig(manifest);
  try {
    sessionStorage.removeItem(GH_CFG_KEY);
    localStorage.setItem(GH_CFG_KEY, JSON.stringify({ ...cur, token: '' }));
  } catch (_) {}
}

function parseRepoDefaults(manifest) {
  const url = manifest?.repoUrl || 'https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>';
  const match = url.match(/github\.com\/([^/]+\/[^/]+?)(?:\.git|\/)?$/);
  return {
    repo: match ? match[1] : '<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>',
    branch: manifest?.defaultBranch || 'main',
  };
}

export function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function verifyGitHubConfig(cfg) {
  if (!cfg.token) return { ok: false, message: '請先輸入 GitHub Fine-grained PAT。' };
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}`, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return { ok: false, message: `GitHub 驗證失敗 (${res.status}): ${err.message || res.statusText}` };
  }
  const data = await res.json();
  const canPush = data.permissions ? data.permissions.push : true;
  if (!canPush) {
    return { ok: false, message: 'Token 可讀取倉庫，但缺少 Contents: Read and write 寫入權限。' };
  }
  return { ok: true, message: `已連線 ${data.full_name}（支援直接 Commit 到 ${cfg.branch}）` };
}

export async function saveMarkdownDocument({ slug, relPath, content, commitMessage, manifest }) {
  const repoPath = `projects/${slug}/${relPath}`;

  // 1. Prefer Local Dev Server disk write when running `npm run dev`
  if (localApiAvailable) {
    const res = await fetch('./api/save-md', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, relPath, content }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Local save failed (${res.status})`);
    }
    const data = await res.json();
    sessionDocOverrides.set(`${slug}/${relPath}`, content);
    return { mode: 'local', message: `已寫入本機 ${repoPath} 並重建索引`, data };
  }

  // 2. OAuth HttpOnly Session Proxy Commit (Cloudflare Pages /api/kb/save)
  if (oauthSessionActive) {
    const res = await fetch('/api/kb/save', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        relPath,
        content,
        commitMessage: commitMessage || `docs(${slug}): update ${relPath}`,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `GitHub OAuth Commit 失敗 (${res.status})`);
    }
    const result = await res.json();
    sessionDocOverrides.set(`${slug}/${relPath}`, content);
    return {
      mode: 'oauth',
      message: `已透過 GitHub OAuth 直接 Commit 至 ${repoPath}`,
      commitUrl: result.commitUrl || '',
      sha: result.sha || '',
    };
  }

  // 3. Direct GitHub Contents API Commit (PAT fallback mode)
  const cfg = getGhConfig(manifest);
  if (!cfg.token) {
    const err = new Error('NEED_TOKEN');
    err.code = 'NEED_TOKEN';
    throw err;
  }

  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const apiBase = `https://api.github.com/repos/${cfg.repo}/contents/${encodedPath}`;
  const headers = {
    Authorization: `Bearer ${cfg.token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  // Check if file already exists to retrieve latest SHA
  let existingSha = null;
  const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(cfg.branch)}`, { headers });
  if (getRes.ok) {
    const existing = await getRes.json();
    existingSha = existing.sha;
  } else if (getRes.status !== 404) {
    const errData = await getRes.json().catch(() => ({}));
    throw new Error(`無法檢查遠端檔案 (${getRes.status}): ${errData.message || getRes.statusText}`);
  }

  const payload = {
    message: commitMessage || `docs(${slug}): update ${relPath}`,
    content: utf8ToBase64(content),
    branch: cfg.branch,
  };
  if (existingSha) payload.sha = existingSha;

  const putRes = await fetch(apiBase, {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });

  if (!putRes.ok) {
    const errData = await putRes.json().catch(() => ({}));
    throw new Error(`GitHub Commit 失敗 (${putRes.status}): ${errData.message || putRes.statusText}`);
  }

  const result = await putRes.json();
  sessionDocOverrides.set(`${slug}/${relPath}`, content);
  return {
    mode: 'github',
    message: `已 Commit 至 ${cfg.repo} (${cfg.branch})`,
    commitUrl: result.commit?.html_url || '',
  };
}

export function showToast(message, type = 'info', link = null) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span>${escapeHtml(message)}</span>
    ${link ? `<a href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer" style="font-family:var(--font-mono);font-size:12px;white-space:nowrap;">${escapeHtml(link.label)} ↗</a>` : ''}
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 220ms ease';
    setTimeout(() => toast.remove(), 240);
  }, 4200);
}

/**
 * Mounts the full split-pane Markdown Editor inside the Console viewport.
 */
export function mountMarkdownEditor({
  slug,
  relPath,
  initialContent,
  isNew = false,
  viewport,
  topbarActions,
  manifest,
  renderMarkdown,
  enhanceRenderedProse,
  onOpenSettings,
  onDone,
}) {
  const draftKey = `${DRAFT_PREFIX}${slug}/${relPath}`;
  let savedDraft = null;
  try {
    savedDraft = localStorage.getItem(draftKey);
  } catch (_) {}

  let mode = window.innerWidth <= 900 ? 'write' : 'split';
  let isDirty = isNew;
  let saving = false;

  const defaultCommitMsg = isNew
    ? `docs(${slug}): add ${relPath}`
    : `docs(${slug}): update ${relPath}`;

  const saveLabel = isLocalDevWritable()
    ? 'Save to Disk (⌘S)'
    : oauthSessionActive || getGhConfig(manifest).token
      ? 'Commit to GitHub (⌘S)'
      : 'Save / Commit (⌘S)';

  const targetText = isLocalDevWritable()
    ? 'Target: Local Disk'
    : oauthSessionActive
      ? `Target: GitHub OAuth (${parseRepoDefaults(manifest).repo})`
      : getGhConfig(manifest).token
        ? `Target: GitHub (${getGhConfig(manifest).repo})`
        : 'Target: No PAT (Configure GitHub or Download)';

  topbarActions.innerHTML = `
    <span class="vibe-badge amber">EDITING MD</span>
    <button id="ed-download-btn" class="vibe-btn sm" type="button" title="Download .md file">Download</button>
    <button id="ed-cancel-btn" class="vibe-btn sm" type="button">Cancel</button>
    <button id="ed-save-btn" class="vibe-btn primary sm" type="button">${saveLabel}</button>
  `;

  viewport.classList.add('is-editor-view');
  viewport.innerHTML = `
    <div class="md-editor-shell">
      <div class="md-editor-toolbar">
        <div class="md-toolbar-group" role="toolbar" aria-label="Markdown Formatting">
          <button type="button" class="md-tool-btn" data-insert="h2" title="Heading 2">H2</button>
          <button type="button" class="md-tool-btn" data-insert="h3" title="Heading 3">H3</button>
          <span class="md-tool-sep"></span>
          <button type="button" class="md-tool-btn" data-insert="bold" title="Bold"><strong>B</strong></button>
          <button type="button" class="md-tool-btn" data-insert="italic" title="Italic"><em>I</em></button>
          <button type="button" class="md-tool-btn" data-insert="code" title="Inline Code">&lt;/&gt;</button>
          <button type="button" class="md-tool-btn" data-insert="codeblock" title="Code Block">\`\`\`</button>
          <span class="md-tool-sep"></span>
          <button type="button" class="md-tool-btn" data-insert="callout" title="Callout Block">Callout</button>
          <button type="button" class="md-tool-btn" data-insert="table" title="Markdown Table">Table</button>
          <button type="button" class="md-tool-btn" data-insert="task" title="Checklist">- [ ]</button>
          <button type="button" class="md-tool-btn" data-insert="wikilink" title="Wikilink">[[Wiki]]</button>
        </div>

        <div class="md-toolbar-group" role="group" aria-label="Editor View Mode">
          <button type="button" class="md-tool-btn ${mode === 'write' ? 'active' : ''}" data-mode="write">Write</button>
          <button type="button" class="md-tool-btn ${mode === 'split' ? 'active' : ''}" data-mode="split">Split</button>
          <button type="button" class="md-tool-btn ${mode === 'preview' ? 'active' : ''}" data-mode="preview">Preview</button>
        </div>
      </div>

      <div id="ed-draft-banner" class="md-draft-banner" ${savedDraft && savedDraft !== initialContent ? '' : 'hidden'}>
        <span>偵測到此文件有尚未儲存的本機草稿（Local Draft）。</span>
        <div style="display:flex;gap:8px;">
          <button id="ed-restore-draft-btn" class="vibe-btn sm primary" type="button">復原草稿</button>
          <button id="ed-discard-draft-btn" class="vibe-btn sm" type="button">捨棄</button>
        </div>
      </div>

      <div id="ed-panes" class="md-editor-panes" data-mode="${mode}">
        <div class="md-write-pane">
          <textarea id="ed-textarea" class="md-textarea" spellcheck="false" aria-label="Markdown Source Editor"></textarea>
        </div>
        <div class="md-preview-pane">
          <article id="ed-preview" class="vibe-prose"></article>
        </div>
      </div>

      <div class="md-editor-statusbar">
        <div class="md-commit-bar">
          <span>commit:</span>
          <input id="ed-commit-msg" class="md-commit-input" type="text" value="${escapeHtml(defaultCommitMsg)}" placeholder="Commit message..." />
        </div>
        <div style="display:flex;align-items:center;gap:14px;">
          <span id="ed-save-target">${escapeHtml(targetText)}</span>
          <span id="ed-stats">0 lines · 0 chars</span>
        </div>
      </div>
    </div>
  `;

  const textarea = document.getElementById('ed-textarea');
  const preview = document.getElementById('ed-preview');
  const panes = document.getElementById('ed-panes');
  const statsEl = document.getElementById('ed-stats');
  const commitInput = document.getElementById('ed-commit-msg');
  const saveBtn = document.getElementById('ed-save-btn');
  const cancelBtn = document.getElementById('ed-cancel-btn');
  const downloadBtn = document.getElementById('ed-download-btn');
  const draftBanner = document.getElementById('ed-draft-banner');

  textarea.value = initialContent;

  let previewTimer = null;
  function updatePreview() {
    const val = textarea.value;
    const stripped = val.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
    preview.innerHTML = renderMarkdown(stripped, slug);
    enhanceRenderedProse(preview);

    const lines = val.split('\n').length;
    statsEl.textContent = `${lines} lines · ${val.length} chars${isDirty ? ' · modified' : ''}`;
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 120);
  }

  textarea.addEventListener('input', () => {
    isDirty = textarea.value !== initialContent || isNew;
    try {
      localStorage.setItem(draftKey, textarea.value);
    } catch (_) {}
    schedulePreview();
  });

  // Tab indentation support
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = textarea.value.slice(0, start) + '  ' + textarea.value.slice(end);
      textarea.selectionStart = textarea.selectionEnd = start + 2;
      textarea.dispatchEvent(new Event('input'));
    }
  });

  // Toolbar formatting snippets
  viewport.querySelectorAll('[data-insert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.insert;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const sel = textarea.value.slice(start, end);
      let replacement = sel;

      const snippets = {
        h2: `\n## ${sel || '章節標題'}\n`,
        h3: `\n### ${sel || '小節標題'}\n`,
        bold: `**${sel || '粗體重點'}**`,
        italic: `*${sel || '斜體文字'}*`,
        code: `\`${sel || 'inline_code'}\``,
        codeblock: `\n\`\`\`ts\n${sel || '// code here'}\n\`\`\`\n`,
        callout: `\n> [!NOTE]\n> ${sel || '重點說明或設計考量'}\n`,
        table: `\n| 欄位 A | 欄位 B | 說明 |\n| --- | --- | --- |\n| 值 1 | 值 2 | 備註 |\n`,
        task: `\n- [ ] ${sel || '待辦事項'}`,
        wikilink: `[[${sel || '目標筆記名稱'}]]`,
      };
      replacement = snippets[kind] ?? sel;

      textarea.setRangeText(replacement, start, end, 'end');
      textarea.focus();
      textarea.dispatchEvent(new Event('input'));
    });
  });

  // View mode toggle
  viewport.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      panes.dataset.mode = mode;
      viewport.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b === btn));
      if (mode !== 'write') updatePreview();
    });
  });

  // Draft restore / discard
  document.getElementById('ed-restore-draft-btn')?.addEventListener('click', () => {
    if (savedDraft !== null) {
      textarea.value = savedDraft;
      isDirty = true;
      updatePreview();
    }
    draftBanner.hidden = true;
  });

  document.getElementById('ed-discard-draft-btn')?.addEventListener('click', () => {
    try {
      localStorage.removeItem(draftKey);
    } catch (_) {}
    draftBanner.hidden = true;
  });

  // Download .md fallback
  downloadBtn.addEventListener('click', () => {
    const blob = new Blob([textarea.value], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = relPath.split('/').pop() || 'document.md';
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已下載 ${a.download}`, 'success');
  });

  // Save handler
  async function handleSave() {
    if (saving) return;
    saving = true;
    saveBtn.disabled = true;
    const prevText = saveBtn.textContent;
    saveBtn.textContent = 'Saving...';

    try {
      const result = await saveMarkdownDocument({
        slug,
        relPath,
        content: textarea.value,
        commitMessage: commitInput.value.trim() || defaultCommitMsg,
        manifest,
      });
      try {
        localStorage.removeItem(draftKey);
      } catch (_) {}
      isDirty = false;
      showToast(
        result.message,
        'success',
        result.commitUrl ? { href: result.commitUrl, label: 'Commit' } : null
      );
      cleanup();
      onDone({ saved: true, content: textarea.value, mode: result.mode });
    } catch (err) {
      if (err.code === 'NEED_TOKEN') {
        showToast('請先設定 GitHub Fine-grained PAT（或點選 Download 下載檔案）', 'warning');
        onOpenSettings();
      } else {
        showToast(err.message || '儲存失敗', 'error');
      }
    } finally {
      saving = false;
      saveBtn.disabled = false;
      saveBtn.textContent = prevText;
    }
  }

  saveBtn.addEventListener('click', handleSave);
  cancelBtn.addEventListener('click', () => {
    if (isDirty && !window.confirm('目前有未提交的修改（已暫存於本機草稿），確定離開編輯器嗎？')) {
      return;
    }
    cleanup();
    onDone({ saved: false });
  });

  function onKeydown(e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSave();
    }
  }
  window.addEventListener('keydown', onKeydown);

  function cleanup() {
    window.removeEventListener('keydown', onKeydown);
    viewport.classList.remove('is-editor-view');
  }

  updatePreview();
  textarea.focus();

  return cleanup;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
