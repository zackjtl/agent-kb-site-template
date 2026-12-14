/**
 * Vibe KB — Developer Knowledge Console SPA
 * Zero-framework, ultra-fast static app for GitHub Pages.
 * Features:
 *   - Multi-project directory tree (1 folder = 1 project)
 *   - Unified Markdown reader (GFM, callouts, syntax highlight, Mermaid, [[wikilinks]], TOC)
 *   - Seamless theme-synced HTML knowledge document viewer
 *   - Instant Cmd+K full-text search powered by search-index.json
 */

import {
  detectLocalDevApi,
  isLocalDevWritable,
  setOAuthSessionActive,
  getGhConfig,
  saveGhConfig,
  clearGhToken,
  verifyGitHubConfig,
  mountMarkdownEditor,
  sessionDocOverrides,
  showToast,
} from './editor.js';
import {
  verifyPrivateRepoAccess,
  loadManifestFromGitHub,
  fetchGitHubBlobText,
  fetchGitHubBlobBytes,
  fetchGitHubFileByPath,
  fetchOAuthSession,
  logoutOAuthSession,
  fetchOAuthFileText,
  getOAuthDownloadUrl,
  loadManifestFromOAuthProxy,
  enrichDocMetadataFromText,
  preparePrivateHtmlDocument,
  prepareEmbeddedWidgetHtml,
  resolveRepoRelativePath,
  clearPrivateCache,
} from './github-provider.js';

const THEME_KEY = 'vibe-kb-theme';
const EXPANDED_KEY = 'vibe-kb-expanded-projects';

const state = {
  appConfig: { mode: 'local-static', repo: '<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>', defaultBranch: 'main' },
  privateMode: false,
  oauthMode: false,
  oauthUser: null,
  manifest: null,
  searchIndex: null,
  searchLoading: false,
  typeFilter: 'all', // 'all' | 'md' | 'html' | 'other'
  sidebarFilter: '',
  expandedProjects: new Set(),
  currentRoute: { kind: 'home' },
  cmdOpen: false,
  cmdSelectedIdx: 0,
  cmdItems: [],
  mermaidPromise: null,
  editorCleanup: null,
  activeMdDoc: null, // { slug, relPath, rawMd }
};

const els = {
  authGate: document.getElementById('auth-gate'),
  authOauthPanel: document.getElementById('auth-oauth-panel'),
  authPatPanel: document.getElementById('auth-pat-panel'),
  authGateForm: document.getElementById('auth-gate-form'),
  authRepoInput: document.getElementById('auth-repo-input'),
  authBranchInput: document.getElementById('auth-branch-input'),
  authPatInput: document.getElementById('auth-pat-input'),
  authPatToggle: document.getElementById('auth-pat-toggle'),
  authRememberCheckbox: document.getElementById('auth-remember-checkbox'),
  authError: document.getElementById('auth-error'),
  authSubmitBtn: document.getElementById('auth-submit-btn'),
  brandModeTag: document.getElementById('brand-mode-tag'),
  refreshKbBtn: document.getElementById('refresh-kb-btn'),
  lockConsoleBtn: document.getElementById('lock-console-btn'),
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  mobileMenuBtn: document.getElementById('mobile-menu-btn'),
  mobileCloseBtn: document.getElementById('mobile-close-btn'),
  projectTree: document.getElementById('project-tree'),
  projectCountLabel: document.getElementById('project-count-label'),
  toggleAllProjectsBtn: document.getElementById('toggle-all-projects-btn'),
  totalDocsPill: document.getElementById('total-docs-pill'),
  sidebarProjectFilter: document.getElementById('sidebar-project-filter'),
  breadcrumb: document.getElementById('breadcrumb'),
  topbarActions: document.getElementById('topbar-actions'),
  viewport: document.getElementById('viewport'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),
  repoLinkFooter: document.getElementById('repo-link-footer'),
  cmdTriggerBtn: document.getElementById('cmd-trigger-btn'),
  cmdModal: document.getElementById('cmd-modal'),
  cmdInput: document.getElementById('cmd-input'),
  cmdResults: document.getElementById('cmd-results'),
  syncHelpBtn: document.getElementById('sync-help-btn'),
  helpModal: document.getElementById('help-modal'),
  helpCloseBtn: document.getElementById('help-close-btn'),
  newMdNavBtn: document.getElementById('new-md-nav-btn'),
  ghTokenBtn: document.getElementById('gh-token-btn'),
  ghTokenDot: document.getElementById('gh-token-dot'),
  ghSettingsModal: document.getElementById('gh-settings-modal'),
  ghSettingsCloseBtn: document.getElementById('gh-settings-close-btn'),
  ghSettingsForm: document.getElementById('gh-settings-form'),
  ghRepoInput: document.getElementById('gh-repo-input'),
  ghBranchInput: document.getElementById('gh-branch-input'),
  ghPatInput: document.getElementById('gh-pat-input'),
  ghPatClearBtn: document.getElementById('gh-pat-clear-btn'),
  ghSettingsStatus: document.getElementById('gh-settings-status'),
  newDocModal: document.getElementById('new-doc-modal'),
  newDocCloseBtn: document.getElementById('new-doc-close-btn'),
  newDocCancelBtn: document.getElementById('new-doc-cancel-btn'),
  newDocForm: document.getElementById('new-doc-form'),
  newDocProject: document.getElementById('new-doc-project'),
  newDocFilename: document.getElementById('new-doc-filename'),
  newDocTitle: document.getElementById('new-doc-title'),
  newDocTags: document.getElementById('new-doc-tags'),
  existingProjectsDatalist: document.getElementById('existing-projects-datalist'),
};

/* ==========================================================================
   Theme Management (Syncs Console + Embedded HTML Knowledge Docs)
   ========================================================================== */

function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (_) {}
  els.themeToggleLabel.textContent = next === 'dark' ? '☀ Light' : '☾ Dark';

  // Propagate to any embedded HTML knowledge doc iframe and inline Markdown widgets
  const iframe = document.getElementById('vibe-html-iframe');
  if (iframe && iframe.contentWindow) {
    iframe.contentWindow.postMessage({ type: 'vibe-theme', theme: next }, '*');
  }
  document.querySelectorAll('iframe.vibe-embed-iframe').forEach((wIframe) => {
    try {
      wIframe.contentWindow?.postMessage({ type: 'vibe-theme', theme: next }, '*');
    } catch (_) {}
  });

  // Re-render any Mermaid diagrams with matching contrast
  const mermaidNodes = Array.from(document.querySelectorAll('.mermaid[data-mermaid-src]'));
  if (mermaidNodes.length) {
    renderMermaidBlocks(mermaidNodes);
  }
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch (_) {}
  applyTheme(saved || 'dark');
}

/* ==========================================================================
   Data Fetching (Local Static, OAuth Proxy, OR Zero-Leak PAT API)
   ========================================================================== */

async function loadAppConfig() {
  try {
    const res = await fetch('./app-config.json', { cache: 'no-cache' });
    if (res.ok) {
      state.appConfig = await res.json();
    }
  } catch (_) {}

  const params = new URLSearchParams(window.location.search);
  const forceOauth = params.get('oauth') === '1';
  const forceLock = params.get('lock') === '1';

  state.oauthMode = forceOauth || (state.appConfig.mode === 'oauth-proxy' && !isLocalDevWritable());
  state.privateMode = state.oauthMode || forceLock || (state.appConfig.mode === 'private-github' && !isLocalDevWritable());

  if (state.privateMode) {
    els.brandModeTag.textContent = state.oauthMode ? 'OAUTH' : 'PRIVATE';
    els.brandModeTag.style.color = state.oauthMode ? 'var(--accent-teal)' : 'var(--accent-amber)';
    els.brandModeTag.style.background = state.oauthMode ? 'var(--accent-teal-soft)' : 'var(--accent-amber-soft)';
    els.brandModeTag.style.borderColor = state.oauthMode ? 'var(--accent-teal-border)' : 'var(--accent-amber-border)';
    els.refreshKbBtn.hidden = false;
    els.lockConsoleBtn.hidden = false;
    if (state.oauthMode) {
      els.lockConsoleBtn.querySelector('span').textContent = 'Sign Out';
      els.lockConsoleBtn.title = 'Sign out from GitHub OAuth session';
    }
  }
}

async function loadManifest() {
  if (state.oauthMode) {
    const { manifest, searchIndex } = await loadManifestFromOAuthProxy();
    state.manifest = manifest;
    state.searchIndex = searchIndex;
  } else if (state.privateMode) {
    const cfg = getGhConfig({
      repoUrl: state.appConfig.repoUrl || `https://github.com/${state.appConfig.repo}`,
      defaultBranch: state.appConfig.defaultBranch || 'main',
    });
    if (!cfg.token) {
      throw new Error('LOCKED');
    }
    const { manifest, searchIndex } = await loadManifestFromGitHub(cfg);
    state.manifest = manifest;
    state.searchIndex = searchIndex;
  } else {
    const res = await fetch('./manifest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Failed to load manifest.json (${res.status})`);
    state.manifest = await res.json();
  }

  if (state.manifest.repoUrl) {
    els.repoLinkFooter.href = state.manifest.repoUrl;
  }

  restoreExpandedProjects();
}

function restoreExpandedProjects() {
  state.expandedProjects.clear();
  try {
    const raw = localStorage.getItem(EXPANDED_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        list.forEach((slug) => state.expandedProjects.add(String(slug)));
      }
    }
  } catch (_) {}
}

function persistExpandedProjects() {
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify(Array.from(state.expandedProjects)));
  } catch (_) {}
}

async function ensureSearchIndex() {
  if (state.searchIndex || state.searchLoading) return;
  if (state.privateMode) {
    state.searchIndex = state.searchIndex || [];
    return;
  }
  state.searchLoading = true;
  try {
    const res = await fetch('./search-index.json', { cache: 'no-cache' });
    if (res.ok) {
      state.searchIndex = await res.json();
    }
  } catch (_) {
    state.searchIndex = [];
  } finally {
    state.searchLoading = false;
  }
}

async function fetchDocContent(proj, doc) {
  const override = sessionDocOverrides.get(`${proj.slug}/${doc.relPath}`);
  if (override !== undefined) return override;

  if (state.oauthMode) {
    const raw = await fetchOAuthFileText({
      sha: doc.sha,
      repoPath: `projects/${proj.slug}/${doc.relPath}`,
    });
    enrichDocMetadataFromText(doc, raw);
    return raw;
  }

  if (state.privateMode) {
    const cfg = getGhConfig(state.manifest);
    let raw = '';
    if (doc.sha) {
      raw = await fetchGitHubBlobText({ repo: cfg.repo, sha: doc.sha, token: cfg.token });
    } else {
      const fetched = await fetchGitHubFileByPath({
        repo: cfg.repo,
        branch: cfg.branch,
        repoPath: `projects/${proj.slug}/${doc.relPath}`,
        token: cfg.token,
      });
      raw = fetched.text;
      doc.sha = fetched.sha;
    }
    enrichDocMetadataFromText(doc, raw);
    return raw;
  }

  const res = await fetch(`./${doc.url}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

/* ==========================================================================
   Routing
   ========================================================================== */

function parseRoute() {
  const hash = (window.location.hash || '#/').replace(/^#/, '');
  const clean = hash.startsWith('/') ? hash : `/${hash}`;

  if (clean === '/' || clean === '') {
    return { kind: 'home' };
  }
  if (clean === '/docs') {
    return { kind: 'docs' };
  }
  if (clean.startsWith('/project/')) {
    const slug = decodeURIComponent(clean.slice('/project/'.length).replace(/\/+$/, ''));
    return { kind: 'project', slug };
  }
  if (clean.startsWith('/doc/')) {
    const rest = clean.slice('/doc/'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx > 0) {
      const slug = decodeURIComponent(rest.slice(0, slashIdx));
      const relPath = rest
        .slice(slashIdx + 1)
        .split('/')
        .map((s) => decodeURIComponent(s))
        .join('/');
      return { kind: 'doc', slug, relPath };
    }
  }
  return { kind: 'home' };
}

function docHashUrl(projectSlug, relPath) {
  const encodedPath = relPath.split('/').map(encodeURIComponent).join('/');
  return `#/doc/${encodeURIComponent(projectSlug)}/${encodedPath}`;
}

function projectHashUrl(projectSlug) {
  return `#/project/${encodeURIComponent(projectSlug)}`;
}

function findProject(slug) {
  return state.manifest?.projects.find((p) => p.slug === slug) || null;
}

function findDoc(slug, relPath) {
  const proj = findProject(slug);
  if (!proj) return null;
  return proj.docs.find((d) => d.relPath === relPath) || null;
}

/* ==========================================================================
   Sidebar Rendering
   ========================================================================== */

function renderSidebar() {
  if (!state.manifest) return;

  const { projects, stats } = state.manifest;
  els.totalDocsPill.textContent = String(stats.totalDocs);

  // Active state on primary links
  document.querySelectorAll('.sidebar-nav-primary .nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.route === state.currentRoute.kind);
  });

  const q = state.sidebarFilter.trim().toLowerCase();
  const filteredProjects = projects.filter((p) => {
    const docs = filterDocsByType(p.docs);
    if (state.typeFilter !== 'all' && docs.length === 0) return false;
    if (!q) return true;
    const matchProject =
      p.name.toLowerCase().includes(q) ||
      p.slug.toLowerCase().includes(q) ||
      (p.tags || []).some((t) => t.toLowerCase().includes(q));
    const matchDoc = docs.some((d) => d.title.toLowerCase().includes(q) || d.relPath.toLowerCase().includes(q));
    return matchProject || matchDoc;
  });

  els.projectCountLabel.textContent = String(filteredProjects.length);

  if (els.toggleAllProjectsBtn) {
    const anyExpanded = filteredProjects.some((p) => state.expandedProjects.has(p.slug));
    els.toggleAllProjectsBtn.textContent = anyExpanded ? '收折全部' : '展開全部';
    els.toggleAllProjectsBtn.dataset.action = anyExpanded ? 'collapse' : 'expand';
  }

  if (!filteredProjects.length) {
    els.projectTree.innerHTML = `<div class="empty-state" style="padding:24px 8px;">No matching projects</div>`;
    return;
  }

  els.projectTree.innerHTML = filteredProjects
    .map((proj) => {
      const docs = filterDocsByType(proj.docs);
      const isActiveProj =
        (state.currentRoute.kind === 'project' || state.currentRoute.kind === 'doc') &&
        state.currentRoute.slug === proj.slug;
      const isExpanded = state.expandedProjects.has(proj.slug) || Boolean(q);

      const isProjectOverviewActive =
        state.currentRoute.kind === 'project' && state.currentRoute.slug === proj.slug;

      const overviewLinkHtml = `
        <a class="tree-doc-link tree-overview-link ${isProjectOverviewActive ? 'active' : ''}" href="${projectHashUrl(proj.slug)}" title="Project Overview &amp; Last Push">
          <span class="tree-overview-icon" aria-hidden="true">◈</span>
          <span class="tree-doc-title">Overview</span>
        </a>
      `;

      const docsHtml =
        overviewLinkHtml +
        docs
          .map((doc) => {
            const isActiveDoc =
              state.currentRoute.kind === 'doc' &&
              state.currentRoute.slug === proj.slug &&
              state.currentRoute.relPath === doc.relPath;
            return `
            <a class="tree-doc-link ${isActiveDoc ? 'active' : ''}" href="${docHashUrl(proj.slug, doc.relPath)}" title="${escapeHtml(doc.relPath)}">
              <span class="doc-dot ${doc.type}"></span>
              <span class="tree-doc-title">${escapeHtml(doc.title)}</span>
            </a>
          `;
          })
          .join('');

      return `
        <div class="tree-project ${isExpanded ? 'expanded' : ''}" data-slug="${escapeHtml(proj.slug)}">
          <button class="tree-project-row ${isActiveProj ? 'active' : ''}" type="button" data-toggle-project="${escapeHtml(proj.slug)}" aria-expanded="${isExpanded}">
            <span class="tree-chevron" aria-hidden="true">▸</span>
            <span class="tree-project-link">${escapeHtml(proj.name)}</span>
            <span class="tree-project-count">${docs.length}</span>
          </button>
          <div class="tree-docs">${docsHtml}</div>
        </div>
      `;
    })
    .join('');

  els.projectTree.querySelectorAll('[data-toggle-project]').forEach((row) => {
    row.addEventListener('click', (e) => {
      e.preventDefault();
      const slug = row.dataset.toggleProject;
      const wasExpanded = state.expandedProjects.has(slug);
      if (wasExpanded) {
        state.expandedProjects.delete(slug);
        persistExpandedProjects();
        renderSidebar();
      } else {
        state.expandedProjects.add(slug);
        persistExpandedProjects();
        renderSidebar();
        if (state.currentRoute.slug !== slug) {
          window.location.hash = projectHashUrl(slug);
        }
      }
    });
  });
}

function filterDocsByType(docs) {
  if (state.typeFilter === 'all') return docs;
  return docs.filter((d) => d.type === state.typeFilter);
}

/* ==========================================================================
   Main View Router
   ========================================================================== */

async function renderRoute() {
  if (!state.manifest) return;
  if (state.editorCleanup) {
    state.editorCleanup();
    state.editorCleanup = null;
  }
  state.activeMdDoc = null;

  const route = parseRoute();
  state.currentRoute = route;
  closeMobileSidebar();
  renderSidebar();

  els.viewport.classList.remove('is-html-view', 'is-editor-view');
  els.viewport.scrollTop = 0;

  if (route.kind === 'home') {
    renderHomeView();
  } else if (route.kind === 'docs') {
    renderAllDocsView();
  } else if (route.kind === 'project') {
    await renderProjectView(route.slug);
  } else if (route.kind === 'doc') {
    await renderDocView(route.slug, route.relPath);
  }
}

/* 1. Overview View */
function renderHomeView() {
  const { projects, stats, generatedAt, repoUrl } = state.manifest;
  document.title = 'Vibe KB — Developer Knowledge Console';

  setBreadcrumb([{ label: 'vibe-kb', href: '#/' }, { label: 'Overview' }]);
  els.topbarActions.innerHTML = `
    <span class="vibe-badge teal">${stats.totalProjects} PROJECTS</span>
    <span class="vibe-badge">${stats.mdCount} MD · ${stats.htmlCount} HTML · ${stats.otherCount || 0} Others</span>
  `;

  const allDocs = projects
    .flatMap((p) => p.docs.map((d) => ({ ...d, projectName: p.name })))
    .filter((d) => state.typeFilter === 'all' || d.type === state.typeFilter)
    .sort((a, b) => (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || ''))
    .slice(0, 12);

  els.viewport.innerHTML = `
    <div class="view-container">
      <div class="view-header">
        <div>
          <div class="view-eyebrow">VIBE CODING KNOWLEDGE BASE</div>
          <h1 class="view-title">Developer Knowledge Console</h1>
          <p class="view-subtitle">所有 AI Agents 跨專案同步的技術決策、規格、互動知識文件與簡報／文件檔中心（一個目錄對應一個 Project）。</p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button class="vibe-btn" id="home-search-btn" type="button">⌘K Search</button>
          <a class="vibe-btn" href="${escapeHtml(repoUrl || 'https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>')}" target="_blank" rel="noopener noreferrer">Open Repo ↗</a>
        </div>
      </div>

      <div class="vibe-kpi-row">
        <div class="vibe-kpi">
          <div class="vibe-kpi-label">Projects</div>
          <div class="vibe-kpi-value teal">${stats.totalProjects}</div>
          <div class="vibe-kpi-sub">projects/&lt;slug&gt;/</div>
        </div>
        <div class="vibe-kpi">
          <div class="vibe-kpi-label">Markdown Docs</div>
          <div class="vibe-kpi-value">${stats.mdCount}</div>
          <div class="vibe-kpi-sub">Specs, ADRs & Notes</div>
        </div>
        <div class="vibe-kpi">
          <div class="vibe-kpi-label">HTML Knowledge Docs</div>
          <div class="vibe-kpi-value amber">${stats.htmlCount}</div>
          <div class="vibe-kpi-sub">Unified Console Theme</div>
        </div>
        <div class="vibe-kpi">
          <div class="vibe-kpi-label">Others</div>
          <div class="vibe-kpi-value blue">${stats.otherCount || 0}</div>
          <div class="vibe-kpi-sub">PDF · Word · PPT</div>
        </div>
      </div>

      <div class="section-heading">
        <h2>Projects Directory</h2>
        <span style="font-family:var(--font-mono);font-size:11.5px;color:var(--text-muted);">${projects.length} directories</span>
      </div>
      <div class="projects-grid">
        ${projects
          .map((p) => {
            const latestDate =
              p.lastPush?.pushedAt && p.lastPush.pushedAt > (p.updatedAt || '')
                ? p.lastPush.pushedAt
                : p.updatedAt;
            return `
          <a class="project-card" href="${projectHashUrl(p.slug)}">
            <div class="project-card-top">
              <span class="project-card-name">
                <span class="status-dot ${escapeHtml(p.status || 'active')}"></span>
                ${escapeHtml(p.name)}
              </span>
              <span class="vibe-badge">${p.docCount} docs</span>
            </div>
            <p class="project-card-desc">${escapeHtml(p.description || `projects/${p.slug}/`)}</p>
            ${
              p.tags && p.tags.length
                ? `<div class="tag-row">${p.tags.slice(0, 4).map((t) => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}</div>`
                : ''
            }
            <div class="project-card-meta">
              <span>${p.mdCount} MD · ${p.htmlCount} HTML · ${p.otherCount || 0} Others</span>
              <span>Updated ${formatShortDate(latestDate)}</span>
            </div>
          </a>
        `;
          })
          .join('')}
      </div>

      <div class="section-heading">
        <h2>Recently Updated</h2>
        <a href="#/docs" style="font-family:var(--font-mono);font-size:12px;">View all →</a>
      </div>
      <div class="doc-list">
        ${
          allDocs.length
            ? allDocs.map((d) => renderDocRow(d, true)).join('')
            : `<div class="empty-state">No documents yet. Sync your first .md, .html, or PDF/Word/PPT file under projects/&lt;project&gt;/</div>`
        }
      </div>
    </div>
  `;

  document.getElementById('home-search-btn')?.addEventListener('click', openCommandPalette);
}

function buildStagePrompt(stage = 'full') {
  const repoUrl = (
    state.manifest?.repoUrl ||
    state.appConfig?.repoUrl ||
    'https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>'
  ).replace(/\/$/, '');
  const ownerRepoMatch = repoUrl.match(/github\.com\/([^/]+\/[^/]+?)(?:\.git)?$/);
  const ownerRepo =
    state.appConfig?.repo || (ownerRepoMatch ? ownerRepoMatch[1] : '<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>');
  const repoName = ownerRepo.split('/')[1] || 'vibe-kb';
  const branch = state.manifest?.defaultBranch || state.appConfig?.defaultBranch || 'main';
  const existingProjects = (state.manifest?.projects || []).map((p) => p.slug);
  const existingList = existingProjects.length ? existingProjects.join(', ') : '(尚無專案)';

  if (stage === 'install') {
    return `請先拉取我的知識庫 ${repoUrl}（分支 ${branch}；本機 Mac/Linux: ~/Git/${repoName}、Win: D:\\Git\\${repoName}），完整閱讀裡面的 \`skills/vibe-kb/SKILL.md\`，並執行 \`scripts/install-skills.sh\`（或 Windows \`scripts/install-skills.ps1\`）安裝 Skill。完成後簡短回報即可。`;
  }

  if (stage === 'sync') {
    return `請先拉取並閱讀 \`${ownerRepo}\`（${repoUrl}）裡的 \`skills/vibe-kb/SKILL.md\`（目前已有專案：${existingList}）。請完全依照該文件規定，將我們本次討論／開發的重點整理成知識文件同步到對應專案目錄，並一併更新 \`project.json\` 的 \`lastPush\`（Agent、本機電腦名稱＋Working Space、最新進度簡述）後推送至 \`${branch}\`。`;
  }

  if (stage === 'html') {
    return `請先閱讀 \`${ownerRepo}\`（${repoUrl}）裡的 \`skills/vibe-kb/SKILL.md\` 與 \`design-system/STYLE_GUIDE.md\`（目前已有專案：${existingList}）。請依照全站統一風格或 Canvas 模式將本次內容產出為 HTML 知識文件，存入對應專案目錄並更新 \`project.json\` 的 \`lastPush\` 後推送至 \`${branch}\`。`;
  }

  return `開發本專案時請先拉取我的知識庫 ${repoUrl}（分支 ${branch}；本機 Mac/Linux: ~/Git/${repoName}、Win: D:\\Git\\${repoName}；目前已有專案：${existingList}），完整閱讀並嚴格遵守裡面的 \`skills/vibe-kb/SKILL.md\` 與 \`design-system/STYLE_GUIDE.md\`（若本機尚未安裝 Skill 請順手執行 \`scripts/install-skills\`），後續依規則同步知識文件並更新 \`project.json\` 的 \`lastPush\`。`;
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (_) {
    return false;
  }
}

function isHttpUrl(val) {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim());
}

function formatDisplayUrl(url) {
  return String(url || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '');
}

function renderProjectMetaStrip(proj) {
  const repo = typeof proj.repo === 'string' ? proj.repo.trim() : '';
  const sites = (Array.isArray(proj.publishSite) ? proj.publishSite : proj.publishSite ? [proj.publishSite] : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  const platforms = (Array.isArray(proj.deployPlatforms) ? proj.deployPlatforms : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  const stack = (Array.isArray(proj.techStack) ? proj.techStack : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const items = [];

  if (repo) {
    const repoHtml = isHttpUrl(repo)
      ? `<a class="project-meta-link" href="${escapeHtml(repo)}" target="_blank" rel="noopener noreferrer">${escapeHtml(formatDisplayUrl(repo))} ↗</a>`
      : `<span class="project-meta-text">${escapeHtml(repo)}</span>`;
    items.push(`
      <div class="project-meta-item">
        <div class="last-push-label">Remote Repo</div>
        <div class="project-meta-val">${repoHtml}</div>
      </div>
    `);
  }

  if (sites.length) {
    const sitesHtml = sites
      .map((site) =>
        isHttpUrl(site)
          ? `<a class="project-meta-link teal" href="${escapeHtml(site)}" target="_blank" rel="noopener noreferrer">${escapeHtml(formatDisplayUrl(site))} ↗</a>`
          : `<span class="project-meta-text">${escapeHtml(site)}</span>`
      )
      .join('');
    items.push(`
      <div class="project-meta-item">
        <div class="last-push-label">Publish Site</div>
        <div class="project-meta-val project-meta-links">${sitesHtml}</div>
      </div>
    `);
  }

  if (platforms.length) {
    items.push(`
      <div class="project-meta-item">
        <div class="last-push-label">Deploy Platforms</div>
        <div class="project-meta-chips">
          ${platforms.map((p) => `<span class="meta-chip platform">${escapeHtml(p)}</span>`).join('')}
        </div>
      </div>
    `);
  }

  if (stack.length) {
    items.push(`
      <div class="project-meta-item">
        <div class="last-push-label">Tech Stack</div>
        <div class="project-meta-chips">
          ${stack.map((t) => `<span class="meta-chip stack">${escapeHtml(t)}</span>`).join('')}
        </div>
      </div>
    `);
  }

  if (!items.length) return '';

  return `
    <section class="project-meta-strip" aria-label="Project Metadata">
      <div class="project-meta-grid">
        ${items.join('')}
      </div>
    </section>
  `;
}

function renderProjectLastPushBanner(lp) {
  if (!lp) return '';
  return `
    <section class="last-push-banner" aria-label="Last Push Telemetry">
      <div class="last-push-grid">
        <div>
          <div class="last-push-label">Last Agent</div>
          <div class="last-push-value teal">${escapeHtml(lp.agent || 'Unknown Agent')}</div>
        </div>
        <div>
          <div class="last-push-label">Host / Machine</div>
          <div class="last-push-value">${escapeHtml(lp.machine || (lp.environment === 'cloud' ? 'Cloud VM' : '—'))}</div>
        </div>
        ${
          lp.workspace
            ? `<div>
                <div class="last-push-label">Working Space</div>
                <div class="last-push-value mono-wrap">${escapeHtml(lp.workspace)}</div>
              </div>`
            : ''
        }
        <div>
          <div class="last-push-label">Last Pushed</div>
          <div class="last-push-value">${escapeHtml(formatDateTime(lp.pushedAt))}</div>
        </div>
      </div>
      ${
        lp.summary
          ? `<div class="last-push-summary-row">
              <span class="last-push-label" style="margin-bottom:0;">Latest Status</span>
              <p class="last-push-summary-text">${escapeHtml(lp.summary)}</p>
            </div>`
          : ''
      }
    </section>
  `;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const s = String(iso);
  if (s.length >= 16 && s.includes('T')) {
    return `${s.slice(0, 10)} ${s.slice(11, 16)}`;
  }
  return s.slice(0, 10);
}

/* 2. All Documents View */
function renderAllDocsView() {
  const { projects } = state.manifest;
  document.title = 'All Documents — Vibe KB';
  setBreadcrumb([{ label: 'vibe-kb', href: '#/' }, { label: 'All Documents' }]);
  els.topbarActions.innerHTML = '';

  const allDocs = projects
    .flatMap((p) => p.docs.map((d) => ({ ...d, projectName: p.name })))
    .sort((a, b) => (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || ''));

  els.viewport.innerHTML = `
    <div class="view-container">
      <div class="view-header">
        <div>
          <div class="view-eyebrow">GLOBAL INDEX</div>
          <h1 class="view-title">All Documents</h1>
          <p class="view-subtitle">依專案、格式或關鍵字快速篩選全站所有 Markdown、HTML 與 Others（PDF / Word / PPT）文件。</p>
        </div>
      </div>

      <div class="docs-toolbar">
        <input id="all-docs-query" class="docs-search-input" type="search" placeholder="Filter by title, path, tag..." />
        <select id="all-docs-project" class="docs-select">
          <option value="all">All Projects</option>
          ${projects.map((p) => `<option value="${escapeHtml(p.slug)}">${escapeHtml(p.name)}</option>`).join('')}
        </select>
        <select id="all-docs-type" class="docs-select">
          <option value="all">All Formats</option>
          <option value="md">Markdown (.md)</option>
          <option value="html">HTML (.html)</option>
          <option value="other">Others (PDF / Word / PPT)</option>
        </select>
      </div>

      <div id="all-docs-list" class="doc-list"></div>
    </div>
  `;

  const queryEl = document.getElementById('all-docs-query');
  const projEl = document.getElementById('all-docs-project');
  const typeEl = document.getElementById('all-docs-type');
  const listEl = document.getElementById('all-docs-list');

  if (state.typeFilter !== 'all') {
    typeEl.value = state.typeFilter;
  }

  function updateList() {
    const q = queryEl.value.trim().toLowerCase();
    const pVal = projEl.value;
    const tVal = typeEl.value;

    const matched = allDocs.filter((d) => {
      if (pVal !== 'all' && d.project !== pVal) return false;
      if (tVal !== 'all' && d.type !== tVal) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.relPath.toLowerCase().includes(q) ||
        (d.summary || '').toLowerCase().includes(q) ||
        (d.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });

    listEl.innerHTML = matched.length
      ? matched.map((d) => renderDocRow(d, true)).join('')
      : `<div class="empty-state">No documents match your filter.</div>`;
  }

  queryEl.addEventListener('input', updateList);
  projEl.addEventListener('change', updateList);
  typeEl.addEventListener('change', updateList);
  updateList();
}

/* 3. Project Directory View */
async function renderProjectView(slug) {
  const proj = findProject(slug);
  if (!proj) {
    renderNotFound(`Project "${slug}" not found.`);
    return;
  }

  document.title = `${proj.name} — Vibe KB`;
  setBreadcrumb([
    { label: 'vibe-kb', href: '#/' },
    { label: 'projects', href: '#/' },
    { label: proj.slug },
  ]);

  const primaryPublishSite = Array.isArray(proj.publishSite)
    ? proj.publishSite.find((s) => isHttpUrl(s))
    : isHttpUrl(proj.publishSite)
      ? proj.publishSite
      : '';

  els.topbarActions.innerHTML = `
    <button id="proj-new-md-btn" class="vibe-btn primary sm" type="button">+ New MD</button>
    ${
      primaryPublishSite
        ? `<a class="vibe-btn sm" href="${escapeHtml(primaryPublishSite)}" target="_blank" rel="noopener noreferrer">Live Site ↗</a>`
        : ''
    }
    ${
      proj.repo && isHttpUrl(proj.repo)
        ? `<a class="vibe-btn sm" href="${escapeHtml(proj.repo)}" target="_blank" rel="noopener noreferrer">Project Repo ↗</a>`
        : ''
    }
    <a class="vibe-btn sm" href="${githubTreeUrl(`projects/${proj.slug}`)}" target="_blank" rel="noopener noreferrer">Folder on GitHub ↗</a>
  `;

  document.getElementById('proj-new-md-btn')?.addEventListener('click', () => {
    openNewDocModal(proj.slug);
  });

  const docs = filterDocsByType(proj.docs);
  const readmeDoc = proj.docs.find((d) => d.isIndex);

  els.viewport.innerHTML = `
    <div class="view-container">
      <div class="view-header">
        <div>
          <div class="view-eyebrow">projects/${escapeHtml(proj.slug)}/</div>
          <h1 class="view-title">${escapeHtml(proj.name)}</h1>
          <p class="view-subtitle">${escapeHtml(proj.description || 'Project knowledge directory')}</p>
        </div>
        <div class="tag-row">
          <span class="vibe-badge ${proj.status === 'active' ? 'green' : ''}">${escapeHtml((proj.status || 'active').toUpperCase())}</span>
          ${(proj.tags || []).map((t) => `<span class="vibe-badge">${escapeHtml(t)}</span>`).join('')}
        </div>
      </div>

      ${renderProjectMetaStrip(proj)}
      ${renderProjectLastPushBanner(proj.lastPush)}

      <div class="section-heading">
        <h2>Documents (${docs.length})</h2>
        <span style="font-family:var(--font-mono);font-size:11.5px;color:var(--text-muted);">${proj.mdCount} MD · ${proj.htmlCount} HTML · ${proj.otherCount || 0} Others</span>
      </div>

      <div class="doc-list">
        ${
          docs.length
            ? docs.map((d) => renderDocRow({ ...d, projectName: proj.name }, false)).join('')
            : `<div class="empty-state">No documents matching current filter.</div>`
        }
      </div>

      ${
        readmeDoc
          ? `
        <div class="section-heading" style="margin-top:36px;">
          <h2>README.md Overview</h2>
          <a href="${docHashUrl(proj.slug, readmeDoc.relPath)}" style="font-family:var(--font-mono);font-size:12px;">Open full view →</a>
        </div>
        <section id="project-readme-box" class="vibe-card" style="padding:26px 30px;">
          <div class="loading-state" style="padding:24px;"><span class="pulse-dot"></span><span>Rendering README.md...</span></div>
        </section>
      `
          : `
        <div class="section-heading" style="margin-top:36px;">
          <h2>README.md Overview</h2>
        </div>
        <section class="vibe-card" style="padding:20px 24px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
          <div style="font-size:13px;color:var(--text-secondary);">此專案尚未建立 <code>README.md</code> Overview 頁面；下次同步時 AI Agent 會依 <code>SKILL.md</code> 自動補建，或可立即在站內新增。</div>
          <button id="proj-create-readme-btn" class="vibe-btn sm primary" type="button">+ 建立 README.md</button>
        </section>
      `
      }
    </div>
  `;

  document.getElementById('proj-create-readme-btn')?.addEventListener('click', () => {
    openNewDocModal(proj.slug);
    const fnInput = document.getElementById('new-doc-filename');
    if (fnInput) fnInput.value = 'README.md';
  });

  if (readmeDoc) {
    try {
      const raw = await fetchDocContent(proj, readmeDoc);
      if (state.currentRoute.kind !== 'project' || state.currentRoute.slug !== proj.slug) return;
      const box = document.getElementById('project-readme-box');
      if (box) {
        const { body } = stripFrontmatter(raw);
        box.innerHTML = `<article class="vibe-prose">${renderMarkdown(body, proj.slug)}</article>`;
        enhanceRenderedProse(box, { projectSlug: proj.slug, docRelPath: readmeDoc.relPath });
      }
    } catch (err) {
      const box = document.getElementById('project-readme-box');
      if (box) {
        box.innerHTML = `<div class="empty-state" style="padding:20px;">Failed to load README.md: ${escapeHtml(err?.message || 'Unknown error')}</div>`;
      }
    }
  }
}

/* 4. Document Reader View (Markdown, Unified HTML, OR Download-Only Others) */
async function renderDocView(slug, relPath) {
  const proj = findProject(slug);
  const doc = findDoc(slug, relPath);
  if (!proj || !doc) {
    renderNotFound(`Document "${slug}/${relPath}" not found.`);
    return;
  }

  document.title = `${doc.title} — ${proj.name} · Vibe KB`;
  setBreadcrumb([
    { label: 'vibe-kb', href: '#/' },
    { label: proj.slug, href: projectHashUrl(proj.slug) },
    { label: relPath },
  ]);

  if (doc.type === 'html') {
    await renderHtmlDocView(proj, doc);
    return;
  }

  if (doc.type === 'other') {
    renderOtherDocView(proj, doc);
    return;
  }

  // Markdown Reader
  els.topbarActions.innerHTML = `
    <span class="vibe-badge md">MD</span>
    <button id="edit-md-btn" class="vibe-btn primary sm" type="button" title="Edit Markdown (Shortcut: e)">✎ Edit</button>
    <button id="copy-raw-md-btn" class="vibe-btn sm" type="button">Copy MD</button>
    <a class="vibe-btn sm" href="${githubBlobUrl(`projects/${proj.slug}/${doc.relPath}`)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
  `;

  els.viewport.innerHTML = `<div class="loading-state"><span class="pulse-dot"></span><span>Loading ${escapeHtml(doc.relPath)}...</span></div>`;

  let rawMd = '';
  try {
    rawMd = await fetchDocContent(proj, doc);
  } catch (err) {
    renderNotFound(`Could not load document: ${err.message}`);
    return;
  }

  state.activeMdDoc = { slug: proj.slug, relPath: doc.relPath, rawMd };

  const { body } = stripFrontmatter(rawMd);
  const htmlBody = renderMarkdown(body, proj.slug);

  // Prev / Next within same project
  const idx = proj.docs.findIndex((d) => d.relPath === doc.relPath);
  const prevDoc = idx > 0 ? proj.docs[idx - 1] : null;
  const nextDoc = idx >= 0 && idx < proj.docs.length - 1 ? proj.docs[idx + 1] : null;

  els.viewport.innerHTML = `
    <div id="reader-layout" class="reader-layout">
      <div class="reader-main">
        <div class="reader-header">
          <div class="reader-meta-row">
            <span class="vibe-badge md">MARKDOWN</span>
            <span>${escapeHtml(proj.name)}</span>
            ${doc.date ? `<span>•</span><span>${escapeHtml(doc.date)}</span>` : ''}
            <span>•</span>
            <span>${doc.readingMinutes || 1} min read</span>
            ${(doc.tags || []).map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`).join('')}
          </div>
        </div>
        <article id="md-article" class="vibe-prose">${htmlBody}</article>
        ${
          prevDoc || nextDoc
            ? `
          <nav class="reader-pager" aria-label="Adjacent documents">
            ${
              prevDoc
                ? `<a class="pager-link prev" href="${docHashUrl(proj.slug, prevDoc.relPath)}">
                    <span class="pager-dir">← Previous</span>
                    <span class="pager-title">${escapeHtml(prevDoc.title)}</span>
                  </a>`
                : '<div></div>'
            }
            ${
              nextDoc
                ? `<a class="pager-link next" href="${docHashUrl(proj.slug, nextDoc.relPath)}">
                    <span class="pager-dir">Next →</span>
                    <span class="pager-title">${escapeHtml(nextDoc.title)}</span>
                  </a>`
                : '<div></div>'
            }
          </nav>
        `
            : ''
        }
      </div>
      <aside id="reader-toc" class="reader-toc"></aside>
    </div>
  `;

  const articleEl = document.getElementById('md-article');
  enhanceRenderedProse(articleEl, { projectSlug: proj.slug, docRelPath: doc.relPath });
  buildReaderToc(articleEl, document.getElementById('reader-toc'), document.getElementById('reader-layout'));

  document.getElementById('edit-md-btn')?.addEventListener('click', () => {
    enterMarkdownEditor({ slug: proj.slug, relPath: doc.relPath, initialContent: rawMd, isNew: false });
  });

  document.getElementById('copy-raw-md-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText(rawMd);
      btn.textContent = 'Copied ✓';
      setTimeout(() => (btn.textContent = 'Copy MD'), 1600);
    } catch (_) {}
  });
}

function enterMarkdownEditor({ slug, relPath, initialContent, isNew }) {
  if (state.editorCleanup) {
    state.editorCleanup();
    state.editorCleanup = null;
  }

  document.title = `Editing ${relPath} — Vibe KB`;
  setBreadcrumb([
    { label: 'vibe-kb', href: '#/' },
    { label: slug, href: projectHashUrl(slug) },
    { label: `${relPath} (editing)` },
  ]);

  state.editorCleanup = mountMarkdownEditor({
    slug,
    relPath,
    initialContent,
    isNew,
    viewport: els.viewport,
    topbarActions: els.topbarActions,
    manifest: state.manifest,
    renderMarkdown,
    enhanceRenderedProse: (el) => enhanceRenderedProse(el, { projectSlug: slug, docRelPath: relPath }),
    onOpenSettings: openGhSettingsModal,
    onDone: async ({ saved, content, mode }) => {
      state.editorCleanup = null;
      if (saved) {
        if (mode === 'local') {
          await loadManifest();
          state.searchIndex = null;
        } else {
          upsertDocInLocalManifest(slug, relPath, content);
        }
        renderSidebar();
        const targetHash = docHashUrl(slug, relPath);
        if (window.location.hash !== targetHash) {
          window.location.hash = targetHash;
        } else {
          await renderDocView(slug, relPath);
        }
      } else {
        await renderRoute();
      }
    },
  });
}

function upsertDocInLocalManifest(slug, relPath, content) {
  if (!state.manifest) return;
  let proj = findProject(slug);
  const nowIso = new Date().toISOString();
  const titleMatch = content.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : relPath.replace(/\.md$/i, '');

  if (!proj) {
    proj = {
      slug,
      name: slug,
      description: `projects/${slug}/`,
      status: 'active',
      tags: [],
      updatedAt: nowIso,
      docCount: 0,
      mdCount: 0,
      htmlCount: 0,
      docs: [],
    };
    state.manifest.projects.unshift(proj);
    state.manifest.stats.totalProjects += 1;
  }

  const existing = proj.docs.find((d) => d.relPath === relPath);
  if (existing) {
    existing.title = title;
    existing.updatedAt = nowIso;
  } else {
    proj.docs.push({
      id: `${slug}/${relPath}`,
      project: slug,
      relPath,
      url: `projects/${slug}/${relPath}`,
      type: 'md',
      title,
      date: nowIso.slice(0, 10),
      updatedAt: nowIso,
      tags: [],
      summary: '',
      readingMinutes: Math.max(1, Math.ceil(content.length / 600)),
      isIndex: relPath.toLowerCase() === 'readme.md',
    });
    proj.docCount += 1;
    proj.mdCount += 1;
    state.manifest.stats.totalDocs += 1;
    state.manifest.stats.mdCount += 1;
  }
  proj.updatedAt = nowIso;
  state.expandedProjects.add(slug);
}

async function renderHtmlDocView(proj, doc) {
  els.viewport.classList.add('is-html-view');

  const makeBadgeHtml = (layout) =>
    layout === 'canvas'
      ? `<span class="vibe-badge amber">HTML · CANVAS</span>`
      : `<span class="vibe-badge html">HTML DOC</span>`;

  if (state.privateMode) {
    els.topbarActions.innerHTML = `
      ${makeBadgeHtml(doc.layout)}
      <button id="private-html-standalone-btn" class="vibe-btn sm" type="button">Standalone ↗</button>
      <a class="vibe-btn sm" href="${githubBlobUrl(`projects/${proj.slug}/${doc.relPath}`)}" target="_blank" rel="noopener noreferrer">Source ↗</a>
    `;
    els.viewport.innerHTML = `<div class="loading-state"><span class="pulse-dot"></span><span>Decrypting & loading ${escapeHtml(doc.relPath)} from private repo...</span></div>`;

    let rawHtml = '';
    try {
      rawHtml = await fetchDocContent(proj, doc);
    } catch (err) {
      els.viewport.classList.remove('is-html-view');
      renderNotFound(`Could not load private HTML doc: ${err.message}`);
      return;
    }

    // Refresh badge after doc.layout is hydrated from rawHtml
    const badgeEl = els.topbarActions.querySelector('.vibe-badge');
    if (badgeEl && doc.layout === 'canvas') {
      badgeEl.className = 'vibe-badge amber';
      badgeEl.textContent = 'HTML · CANVAS';
    }

    const htmlOpts = {
      theme: getTheme(),
      projectSlug: proj.slug,
      docRelPath: doc.relPath,
      oauthMode: state.oauthMode,
    };
    const embeddedHtml = preparePrivateHtmlDocument(rawHtml, { ...htmlOpts, embedded: true });
    els.viewport.innerHTML = `
      <div class="html-frame-wrap">
        <iframe id="vibe-html-iframe" class="html-frame" title="${escapeHtml(doc.title)}"></iframe>
      </div>
    `;
    const iframe = document.getElementById('vibe-html-iframe');
    iframe.addEventListener('load', () => {
      try {
        iframe.contentWindow.postMessage({ type: 'vibe-theme', theme: getTheme() }, '*');
      } catch (_) {}
    });
    iframe.srcdoc = embeddedHtml;

    document.getElementById('private-html-standalone-btn')?.addEventListener('click', () => {
      const standaloneHtml = preparePrivateHtmlDocument(rawHtml, { ...htmlOpts, embedded: false });
      const blob = new Blob([standaloneHtml], { type: 'text/html;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener');
    });
    return;
  }

  const standaloneUrl = `./${doc.url}`;
  const embedUrl = `${standaloneUrl}?embed=1&theme=${encodeURIComponent(getTheme())}`;

  els.topbarActions.innerHTML = `
    ${makeBadgeHtml(doc.layout)}
    <a class="vibe-btn sm" href="${escapeHtml(standaloneUrl)}" target="_blank" rel="noopener noreferrer">Standalone ↗</a>
    <a class="vibe-btn sm" href="${githubBlobUrl(`projects/${proj.slug}/${doc.relPath}`)}" target="_blank" rel="noopener noreferrer">Source ↗</a>
  `;

  els.viewport.innerHTML = `
    <div class="html-frame-wrap">
      <iframe
        id="vibe-html-iframe"
        class="html-frame"
        src="${escapeHtml(embedUrl)}"
        title="${escapeHtml(doc.title)}"
      ></iframe>
    </div>
  `;

  const iframe = document.getElementById('vibe-html-iframe');
  iframe.addEventListener('load', () => {
    try {
      iframe.contentWindow.postMessage({ type: 'vibe-theme', theme: getTheme() }, '*');
    } catch (_) {}
  });
}

function renderOtherDocView(proj, doc) {
  const filename = doc.relPath.split('/').pop() || doc.relPath;
  const formatLabel = doc.formatLabel || 'FILE';
  const sizeLabel = formatBytes(doc.size);

  els.topbarActions.innerHTML = `
    <span class="vibe-badge other">${escapeHtml(formatLabel)}</span>
    <button id="topbar-download-other-btn" class="vibe-btn primary sm" type="button">↓ Download</button>
    <a class="vibe-btn sm" href="${githubBlobUrl(`projects/${proj.slug}/${doc.relPath}`)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
  `;

  els.viewport.innerHTML = `
    <div class="download-view-wrap">
      <section class="download-card">
        <div class="download-card-top">
          <span class="vibe-badge other">${escapeHtml(formatLabel)}</span>
          <span class="vibe-badge">OTHERS</span>
          <span style="font-family:var(--font-mono);font-size:12px;color:var(--text-muted);">${escapeHtml(proj.name)}</span>
        </div>
        <h1 class="download-card-title">${escapeHtml(filename)}</h1>
        <p class="download-card-note">
          此類型檔案（PDF / Word / PowerPoint）歸類於 <strong>Others</strong>，不在站內提供預覽，請點擊下方按鈕直接下載原始檔案。
        </p>

        <div class="download-meta-grid">
          <div>
            <div class="download-meta-label">Format</div>
            <div class="download-meta-val">${escapeHtml(formatLabel)}</div>
          </div>
          <div>
            <div class="download-meta-label">Size</div>
            <div class="download-meta-val">${escapeHtml(sizeLabel)}</div>
          </div>
          <div>
            <div class="download-meta-label">Date</div>
            <div class="download-meta-val">${escapeHtml(formatShortDate(doc.date || doc.updatedAt))}</div>
          </div>
          <div>
            <div class="download-meta-label">Path</div>
            <div class="download-meta-val">projects/${escapeHtml(proj.slug)}/${escapeHtml(doc.relPath)}</div>
          </div>
        </div>

        <div class="download-actions">
          ${
            state.oauthMode
              ? `<a id="main-download-other-btn" class="vibe-btn primary" href="${escapeHtml(
                  getOAuthDownloadUrl({
                    sha: doc.sha,
                    repoPath: `projects/${proj.slug}/${doc.relPath}`,
                    filename,
                  })
                )}">↓ 下載 ${escapeHtml(filename)}</a>`
              : state.privateMode
                ? `<button id="main-download-other-btn" class="vibe-btn primary" type="button">↓ 下載 ${escapeHtml(filename)}</button>`
                : `<a id="main-download-other-btn" class="vibe-btn primary" href="./${escapeHtml(doc.url)}" download="${escapeHtml(filename)}">↓ 下載 ${escapeHtml(filename)}</a>`
          }
          <a class="vibe-btn" href="${githubBlobUrl(`projects/${proj.slug}/${doc.relPath}`)}" target="_blank" rel="noopener noreferrer">在 GitHub 檢視 ↗</a>
          <a class="vibe-btn ghost" href="${projectHashUrl(proj.slug)}">← 返回 ${escapeHtml(proj.name)}</a>
        </div>
      </section>
    </div>
  `;

  async function triggerDownload(btnEl) {
    if (state.oauthMode) {
      window.location.href = getOAuthDownloadUrl({
        sha: doc.sha,
        repoPath: `projects/${proj.slug}/${doc.relPath}`,
        filename,
      });
      return;
    }

    if (!state.privateMode) {
      const a = document.createElement('a');
      a.href = `./${doc.url}`;
      a.download = filename;
      a.click();
      return;
    }

    const prevText = btnEl.textContent;
    btnEl.disabled = true;
    btnEl.textContent = 'Downloading...';
    try {
      const cfg = getGhConfig(state.manifest);
      const bytes = await fetchGitHubBlobBytes({ repo: cfg.repo, sha: doc.sha, token: cfg.token });
      const blob = new Blob([bytes], { type: doc.mime || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast(`已下載 ${filename}`, 'success');
    } catch (err) {
      showToast(`下載失敗：${err.message}`, 'error');
    } finally {
      btnEl.disabled = false;
      btnEl.textContent = prevText;
    }
  }

  document.getElementById('topbar-download-other-btn')?.addEventListener('click', (e) => {
    triggerDownload(e.currentTarget);
  });
  if (state.privateMode && !state.oauthMode) {
    document.getElementById('main-download-other-btn')?.addEventListener('click', (e) => {
      triggerDownload(e.currentTarget);
    });
  }
}

/* ==========================================================================
   Markdown Rendering (with GFM alerts, [[wikilinks]], copy buttons, Mermaid)
   ========================================================================== */

function stripFrontmatter(md) {
  const match = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { frontmatter: '', body: md };
  return { frontmatter: match[1], body: md.slice(match[0].length) };
}

function resolveWikilinks(md, currentProjectSlug) {
  // Replace ![[widget.html]] embeds and [[target]] wikilinks outside fenced code blocks and inline code spans
  const parts = md.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part; // keep fenced blocks and inline code untouched
      const withEmbeds = part.replace(
        /!\[\[([^\]|]+?\.html?)(?:\|([^\]]+))?\]\]/gi,
        (_, rawTarget, rawOpt) =>
          `<div class="vibe-md-embed" data-embed-src="${escapeHtml(rawTarget.trim())}" data-embed-opt="${escapeHtml((rawOpt || '').trim())}"></div>`
      );
      return withEmbeds.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, rawTarget, rawLabel) => {
        const target = rawTarget.trim();
        const label = (rawLabel || target).trim();
        const found = findWikilinkDoc(target, currentProjectSlug);
        if (found) {
          return `<a class="wikilink" href="${docHashUrl(found.project, found.relPath)}">${escapeHtml(label)}</a>`;
        }
        return `<span class="wikilink unresolved" title="Unresolved note: ${escapeHtml(target)}">${escapeHtml(label)}</span>`;
      });
    })
    .join('');
}

function findWikilinkDoc(target, currentProjectSlug) {
  if (!state.manifest) return null;
  const norm = target.toLowerCase().replace(/^\.\//, '').replace(/\.(md|html?)$/i, '');

  // Cross-project format: project/doc
  if (norm.includes('/')) {
    const [pSlug, ...rest] = norm.split('/');
    const docKey = rest.join('/');
    const proj = state.manifest.projects.find((p) => p.slug.toLowerCase() === pSlug);
    if (proj) {
      return proj.docs.find(
        (d) =>
          d.relPath.toLowerCase().replace(/\.(md|html?)$/i, '') === docKey ||
          d.title.toLowerCase() === docKey
      );
    }
  }

  // Same project first
  const curProj = findProject(currentProjectSlug);
  const matchIn = (proj) =>
    proj?.docs.find((d) => {
      const relNoExt = d.relPath.toLowerCase().replace(/\.(md|html?)$/i, '');
      const base = relNoExt.split('/').pop();
      return relNoExt === norm || base === norm || d.title.toLowerCase() === norm;
    });

  const localHit = matchIn(curProj);
  if (localHit) return localHit;

  // Global fallback
  for (const proj of state.manifest.projects) {
    const hit = matchIn(proj);
    if (hit) return hit;
  }
  return null;
}

function renderMarkdown(mdBody, projectSlug) {
  const withWiki = resolveWikilinks(mdBody, projectSlug);

  if (window.marked && typeof window.marked.parse === 'function') {
    window.marked.setOptions({
      gfm: true,
      breaks: false,
    });
    return transformCallouts(window.marked.parse(withWiki));
  }

  // Built-in zero-dependency fallback if CDN is blocked/offline
  return transformCallouts(fallbackMarkdownParse(withWiki));
}

function transformCallouts(html) {
  return html.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br\s*\/?>|\n)?([\s\S]*?)<\/blockquote>/gi,
    (_, kind, rest) => {
      const k = kind.toLowerCase();
      const cls = k === 'important' ? 'info' : k;
      return `<div class="vibe-callout ${cls}"><div class="vibe-callout-title">${kind.toUpperCase()}</div><p>${rest}</div>`;
    }
  );
}

function fallbackMarkdownParse(md) {
  let html = escapeHtml(md);
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    return `<pre><code class="language-${lang || 'text'}">${code}</code></pre>`;
  });
  html = html.replace(/^#### (.*)$/gm, '<h4>$1</h4>');
  html = html.replace(/^### (.*)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.*)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.*)$/gm, '<h1>$1</h1>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\n\n+/g, '</p><p>');
  return `<p>${html}</p>`;
}

function resolveConsoleAssetHref(repoPath) {
  if (state.oauthMode) {
    return `/api/kb/asset?path=${encodeURIComponent(repoPath)}`;
  }
  return `./${repoPath}`;
}

function enhanceRenderedProse(container, ctx = null) {
  if (!container) return;

  // Resolve project-relative images, media, and links inside Markdown prose
  if (ctx && ctx.projectSlug) {
    const { projectSlug, docRelPath = '' } = ctx;
    container.querySelectorAll('img[src], source[src], video[src], audio[src]').forEach((el) => {
      const raw = el.getAttribute('src') || '';
      const repoPath = resolveRepoRelativePath(projectSlug, docRelPath, raw);
      if (!repoPath) return;
      el.setAttribute('src', resolveConsoleAssetHref(repoPath));
      if (el.tagName === 'IMG' && !el.hasAttribute('loading')) {
        el.setAttribute('loading', 'lazy');
      }
    });

    container.querySelectorAll('a[href]').forEach((a) => {
      if (a.classList.contains('wikilink')) return;
      const raw = a.getAttribute('href') || '';
      const repoPath = resolveRepoRelativePath(projectSlug, docRelPath, raw);
      if (!repoPath) return;
      if (/\.(md|html|htm|pdf|docx?|pptx?)$/i.test(repoPath)) {
        const rest = repoPath.slice('projects/'.length);
        const slashIdx = rest.indexOf('/');
        if (slashIdx > 0) {
          a.setAttribute('href', docHashUrl(rest.slice(0, slashIdx), rest.slice(slashIdx + 1)));
          return;
        }
      }
      a.setAttribute('href', resolveConsoleAssetHref(repoPath));
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
  }

  // Wrap tables for clean horizontal scroll
  container.querySelectorAll('table').forEach((table) => {
    if (table.parentElement.classList.contains('vibe-table-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'vibe-table-wrap';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  // Syntax highlight + copy header + Mermaid detection
  const mermaidBlocks = [];
  container.querySelectorAll('pre').forEach((pre) => {
    const code = pre.querySelector('code');
    if (!code) return;
    const raw = code.textContent || '';
    const langClass = Array.from(code.classList).find((c) => c.startsWith('language-')) || '';
    const lang = langClass.replace('language-', '').toLowerCase();

    if (lang === 'mermaid') {
      const div = document.createElement('div');
      div.className = 'vibe-diagram mermaid';
      div.dataset.mermaidSrc = raw;
      div.textContent = raw;
      pre.replaceWith(div);
      mermaidBlocks.push(div);
      return;
    }

    if (lang === 'html-embed' || lang === 'html-widget') {
      const meta = parseInlineWidgetComment(raw);
      const frame = createEmbeddedWidgetFrame({
        title: meta.title || 'Interactive Widget',
        fixedHeight: meta.height,
        rawHtml: raw,
        projectSlug: ctx?.projectSlug || '',
        docRelPath: ctx?.docRelPath || '',
      });
      pre.replaceWith(frame);
      return;
    }

    if (window.hljs && lang) {
      try {
        window.hljs.highlightElement(code);
      } catch (_) {}
    }

    const header = document.createElement('div');
    header.className = 'vibe-code-header';
    header.innerHTML = `
      <span>${escapeHtml(lang || 'text')}</span>
      <button type="button" class="vibe-copy-btn">Copy</button>
    `;
    const btn = header.querySelector('.vibe-copy-btn');
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(raw);
        btn.textContent = 'Copied';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copy';
          btn.classList.remove('copied');
        }, 1600);
      } catch (_) {}
    });
    pre.parentNode.insertBefore(header, pre);
  });

  // Mount ![[widget.html]] file embeds
  container.querySelectorAll('.vibe-md-embed[data-embed-src]').forEach((slot) => {
    mountFileWidgetEmbed(slot, ctx);
  });

  if (mermaidBlocks.length > 0) {
    renderMermaidBlocks(mermaidBlocks);
  }
}

let widgetSeq = 0;

function parseInlineWidgetComment(raw) {
  const m = String(raw || '').match(/^\s*<!--\s*vibe-widget\s*:([\s\S]*?)-->/i);
  if (!m) return { title: '', height: 0 };
  const body = m[1];
  const titleMatch = body.match(/title\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;,\n]+))/i);
  const heightMatch = body.match(/height\s*=\s*(\d+)/i);
  return {
    title: (titleMatch?.[1] || titleMatch?.[2] || titleMatch?.[3] || '').trim(),
    height: heightMatch ? Math.max(80, Math.min(1400, Number(heightMatch[1]))) : 0,
  };
}

function createEmbeddedWidgetFrame({
  title = 'Interactive Widget',
  fixedHeight = 0,
  openHref = '',
  rawHtml = '',
  projectSlug = '',
  docRelPath = '',
}) {
  const widgetId = `vibe-w-${++widgetSeq}-${Date.now().toString(36)}`;
  const wrap = document.createElement('div');
  wrap.className = 'vibe-embed-frame';

  const bar = document.createElement('div');
  bar.className = 'vibe-embed-bar';
  bar.innerHTML = `
    <div class="vibe-embed-meta">
      <span class="vibe-badge amber">WIDGET</span>
      <span class="vibe-embed-title">${escapeHtml(title)}</span>
    </div>
    <div class="vibe-embed-actions">
      <button type="button" class="vibe-embed-btn" data-action="reload" title="Reset widget">↻ Reset</button>
      ${
        openHref
          ? `<a class="vibe-embed-btn" href="${escapeHtml(openHref)}" title="Open full HTML doc">Open ↗</a>`
          : ''
      }
    </div>
  `;

  const iframe = document.createElement('iframe');
  iframe.className = 'vibe-embed-iframe';
  iframe.dataset.widgetId = widgetId;
  if (fixedHeight > 0) {
    iframe.dataset.fixedHeight = '1';
    iframe.style.height = `${fixedHeight}px`;
  }
  iframe.title = title;
  iframe.loading = 'lazy';

  const buildSrcdoc = () =>
    prepareEmbeddedWidgetHtml(rawHtml, {
      widgetId,
      theme: getTheme(),
      projectSlug,
      docRelPath,
      oauthMode: state.oauthMode,
    });

  iframe.srcdoc = buildSrcdoc();

  bar.querySelector('[data-action="reload"]')?.addEventListener('click', () => {
    iframe.srcdoc = buildSrcdoc();
  });

  wrap.appendChild(bar);
  wrap.appendChild(iframe);
  return wrap;
}

async function mountFileWidgetEmbed(slot, ctx) {
  const target = (slot.dataset.embedSrc || '').trim();
  const opt = (slot.dataset.embedOpt || '').trim();
  if (!target) return;

  const heightMatch = opt.match(/^(\d+)(?:px)?$/i);
  const fixedHeight = heightMatch ? Math.max(80, Math.min(1400, Number(heightMatch[1]))) : 0;
  const customTitle = heightMatch ? '' : opt;

  slot.innerHTML = `<div class="vibe-embed-status"><span class="pulse-dot"></span><span>Loading widget ${escapeHtml(target)}...</span></div>`;

  const projectSlug = ctx?.projectSlug || '';
  const docRelPath = ctx?.docRelPath || '';

  try {
    let rawHtml = '';
    let widgetSlug = projectSlug;
    let widgetRelPath = target;
    let openHref = '';
    let resolvedTitle = customTitle || target.split('/').pop();

    const matchedDoc = findWikilinkDoc(target, projectSlug);
    if (matchedDoc && matchedDoc.type === 'html') {
      const targetProj = findProject(matchedDoc.project);
      if (targetProj) {
        rawHtml = await fetchDocContent(targetProj, matchedDoc);
        widgetSlug = targetProj.slug;
        widgetRelPath = matchedDoc.relPath;
        openHref = docHashUrl(targetProj.slug, matchedDoc.relPath);
        if (!customTitle && matchedDoc.title) resolvedTitle = matchedDoc.title;
      }
    }

    if (!rawHtml) {
      const repoPath = resolveRepoRelativePath(projectSlug, docRelPath, target);
      if (!repoPath) throw new Error(`無法解析元件路徑：${target}`);
      const rest = repoPath.slice('projects/'.length);
      const slashIdx = rest.indexOf('/');
      if (slashIdx > 0) {
        widgetSlug = rest.slice(0, slashIdx);
        widgetRelPath = rest.slice(slashIdx + 1);
      }

      if (state.oauthMode) {
        const res = await fetch(`/api/kb/asset?path=${encodeURIComponent(repoPath)}`, { cache: 'default' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        rawHtml = await res.text();
      } else if (state.privateMode) {
        const cfg = getGhConfig(state.manifest);
        const fetched = await fetchGitHubFileByPath({
          repo: cfg.repo,
          branch: cfg.branch,
          repoPath,
          token: cfg.token,
        });
        rawHtml = fetched.text;
      } else {
        const res = await fetch(`./${repoPath}`, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        rawHtml = await res.text();
      }
    }

    const frame = createEmbeddedWidgetFrame({
      title: resolvedTitle,
      fixedHeight,
      openHref,
      rawHtml,
      projectSlug: widgetSlug,
      docRelPath: widgetRelPath,
    });
    slot.replaceWith(frame);
  } catch (err) {
    slot.innerHTML = `<div class="vibe-embed-status error">無法載入內嵌元件 <code>${escapeHtml(target)}</code>（${escapeHtml(err?.message || 'Not found')}）</div>`;
  }
}

async function renderMermaidBlocks(nodes) {
  try {
    if (!state.mermaidPromise) {
      state.mermaidPromise = import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs');
    }
    const { default: mermaid } = await state.mermaidPromise;
    const isDark = getTheme() === 'dark';
    mermaid.initialize({
      startOnLoad: false,
      theme: 'base',
      securityLevel: 'loose',
      themeVariables: isDark
        ? {
            darkMode: true,
            background: '#161a21',
            primaryColor: '#1f2633',
            primaryTextColor: '#e6edf3',
            primaryBorderColor: '#2dd4bf',
            secondaryColor: '#1c212b',
            secondaryTextColor: '#e6edf3',
            tertiaryColor: '#161a21',
            lineColor: '#5eead4',
            textColor: '#e6edf3',
            edgeLabelBackground: '#161a21',
            nodeTextColor: '#e6edf3',
            fontFamily: 'Inter, Noto Sans TC, sans-serif',
          }
        : {
            darkMode: false,
            background: '#ffffff',
            primaryColor: '#f3f5f8',
            primaryTextColor: '#111827',
            primaryBorderColor: '#0d9488',
            secondaryColor: '#e9edf2',
            secondaryTextColor: '#111827',
            tertiaryColor: '#ffffff',
            lineColor: '#0d9488',
            textColor: '#111827',
            edgeLabelBackground: '#ffffff',
            nodeTextColor: '#111827',
            fontFamily: 'Inter, Noto Sans TC, sans-serif',
          },
    });
    nodes.forEach((n) => {
      if (n.dataset.mermaidSrc) {
        n.removeAttribute('data-processed');
        n.textContent = n.dataset.mermaidSrc;
      }
    });
    await mermaid.run({ nodes });
  } catch (_) {
    // Graceful fallback: keep readable diagram source text
  }
}

function buildReaderToc(articleEl, tocEl, layoutEl) {
  if (!articleEl || !tocEl || !layoutEl) return;
  const headings = Array.from(articleEl.querySelectorAll('h2, h3'));
  if (headings.length < 2) {
    layoutEl.classList.add('no-toc');
    tocEl.hidden = true;
    return;
  }

  const used = new Set();
  headings.forEach((h) => {
    const base = slugify(h.textContent);
    let id = base;
    let i = 2;
    while (used.has(id)) id = `${base}-${i++}`;
    h.id = id;
    used.add(id);
  });

  tocEl.innerHTML = `
    <div class="reader-toc-title">On This Page</div>
    <ul>
      ${headings
        .map(
          (h) =>
            `<li class="depth-${h.tagName === 'H3' ? '3' : '2'}">
              <a href="javascript:void(0)" data-scroll-to="${escapeHtml(h.id)}">${escapeHtml(h.textContent.trim())}</a>
            </li>`
        )
        .join('')}
    </ul>
  `;

  const links = Array.from(tocEl.querySelectorAll('a'));
  links.forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const target = document.getElementById(a.dataset.scrollTo);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  const linkMap = new Map(links.map((a) => [a.dataset.scrollTo, a]));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            links.forEach((l) => l.classList.remove('active'));
            const active = linkMap.get(entry.target.id);
            if (active) active.classList.add('active');
          }
        });
      },
      { root: els.viewport, rootMargin: '-12% 0px -72% 0px' }
    );
    headings.forEach((h) => io.observe(h));
  }
}

/* ==========================================================================
   Command Palette (Cmd+K / Ctrl+K)
   ========================================================================== */

async function openCommandPalette() {
  state.cmdOpen = true;
  els.cmdModal.hidden = false;
  els.cmdInput.value = '';
  els.cmdInput.focus();
  renderCmdResults('');
  await ensureSearchIndex();
  if (state.cmdOpen) {
    renderCmdResults(els.cmdInput.value);
  }
}

function closeCommandPalette() {
  state.cmdOpen = false;
  els.cmdModal.hidden = true;
}

function renderCmdResults(rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  const results = [];

  if (!state.manifest) return;

  // Match projects
  state.manifest.projects.forEach((p) => {
    const hay = `${p.name} ${p.slug} ${p.description || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
    if (!q || hay.includes(q)) {
      results.push({
        kind: 'project',
        score: !q ? 5 : p.name.toLowerCase().includes(q) ? 100 : 60,
        title: p.name,
        badge: 'PROJECT',
        badgeClass: 'teal',
        meta: `${p.docCount} docs`,
        snippet: p.description || `projects/${p.slug}/`,
        href: projectHashUrl(p.slug),
      });
    }
  });

  // Match documents (metadata + full-text index)
  const indexMap = new Map((state.searchIndex || []).map((entry) => [entry.id, entry.content || '']));
  state.manifest.projects.forEach((p) => {
    p.docs.forEach((d) => {
      const fullText = indexMap.get(d.id) || '';
      const metaHay = `${d.title} ${d.relPath} ${(d.tags || []).join(' ')} ${d.summary || ''}`.toLowerCase();
      const titleHit = q && d.title.toLowerCase().includes(q);
      const metaHit = !q || metaHay.includes(q);
      const bodyIdx = q ? fullText.toLowerCase().indexOf(q) : -1;

      if (metaHit || bodyIdx >= 0) {
        let snippet = d.summary || `${p.name} / ${d.relPath}`;
        if (q && bodyIdx >= 0) {
          const start = Math.max(0, bodyIdx - 42);
          const end = Math.min(fullText.length, bodyIdx + q.length + 78);
          snippet = (start > 0 ? '…' : '') + fullText.slice(start, end) + (end < fullText.length ? '…' : '');
        }
        results.push({
          kind: 'doc',
          score: !q ? 10 : titleHit ? 95 : metaHit ? 75 : 50,
          title: d.title,
          badge: docBadgeLabel(d),
          badgeClass: d.type,
          meta: p.slug,
          snippet,
          href: docHashUrl(p.slug, d.relPath),
        });
      }
    });
  });

  results.sort((a, b) => b.score - a.score);
  state.cmdItems = results.slice(0, 18);
  state.cmdSelectedIdx = 0;

  if (!state.cmdItems.length) {
    els.cmdResults.innerHTML = `<div class="empty-state" style="padding:32px;">No matches for "${escapeHtml(rawQuery)}"</div>`;
    return;
  }

  els.cmdResults.innerHTML = state.cmdItems
    .map(
      (item, idx) => `
      <a class="cmd-item ${idx === 0 ? 'selected' : ''}" href="${item.href}" data-cmd-idx="${idx}">
        <div style="min-width:0;flex:1;">
          <div class="cmd-item-title">${escapeHtml(item.title)}</div>
          <div class="cmd-item-snippet">${highlightQuery(item.snippet, q)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);">${escapeHtml(item.meta)}</span>
          <span class="vibe-badge ${item.badgeClass}">${item.badge}</span>
        </div>
      </a>
    `
    )
    .join('');

  els.cmdResults.querySelectorAll('.cmd-item').forEach((el) => {
    el.addEventListener('click', () => closeCommandPalette());
  });
}

function moveCmdSelection(delta) {
  if (!state.cmdItems.length) return;
  state.cmdSelectedIdx = (state.cmdSelectedIdx + delta + state.cmdItems.length) % state.cmdItems.length;
  els.cmdResults.querySelectorAll('.cmd-item').forEach((el, idx) => {
    el.classList.toggle('selected', idx === state.cmdSelectedIdx);
    if (idx === state.cmdSelectedIdx) el.scrollIntoView({ block: 'nearest' });
  });
}

/* ==========================================================================
   Shared Helpers
   ========================================================================== */

function docBadgeLabel(doc) {
  if (doc.type === 'other') return (doc.formatLabel || 'FILE').toUpperCase();
  return (doc.type || 'MD').toUpperCase();
}

function renderDocRow(doc, showProject) {
  const isOther = doc.type === 'other';
  const excerpt = isOther
    ? `${doc.relPath}${doc.size ? ` · ${formatBytes(doc.size)}` : ''} · 僅供下載`
    : doc.summary || doc.relPath;
  return `
    <a class="doc-row" href="${docHashUrl(doc.project, doc.relPath)}">
      <span class="vibe-badge ${doc.type}" style="justify-content:center;">${escapeHtml(docBadgeLabel(doc))}</span>
      <div class="doc-row-main">
        <div class="doc-row-title">${escapeHtml(doc.title)}</div>
        <div class="doc-row-excerpt">${escapeHtml(excerpt)}</div>
      </div>
      <div class="doc-row-right">
        ${showProject ? `<span class="tag-pill">${escapeHtml(doc.project)}</span>` : ''}
        <span>${isOther ? '↓ ' : ''}${formatShortDate(doc.date || doc.updatedAt)}</span>
      </div>
    </a>
  `;
}

function setBreadcrumb(items) {
  els.breadcrumb.innerHTML = items
    .map((item, idx) => {
      const isLast = idx === items.length - 1;
      const part = item.href && !isLast
        ? `<a href="${item.href}">${escapeHtml(item.label)}</a>`
        : `<span class="${isLast ? 'crumb-current' : ''}">${escapeHtml(item.label)}</span>`;
      return isLast ? part : `${part}<span>/</span>`;
    })
    .join('');
}

function renderNotFound(msg) {
  els.topbarActions.innerHTML = '';
  setBreadcrumb([{ label: 'vibe-kb', href: '#/' }, { label: 'Not Found' }]);
  els.viewport.innerHTML = `
    <div class="empty-state">
      <div style="font-size:15px;color:var(--text-primary);">${escapeHtml(msg)}</div>
      <a class="vibe-btn sm" href="#/">← Back to Overview</a>
    </div>
  `;
}

function githubBlobUrl(relRepoPath) {
  const base = (state.manifest?.repoUrl || 'https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>').replace(/\/$/, '');
  const branch = state.manifest?.defaultBranch || 'main';
  return `${base}/blob/${branch}/${relRepoPath}`;
}

function githubTreeUrl(relRepoPath) {
  const base = (state.manifest?.repoUrl || 'https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>').replace(/\/$/, '');
  const branch = state.manifest?.defaultBranch || 'main';
  return `${base}/tree/${branch}/${relRepoPath}`;
}

function formatShortDate(iso) {
  if (!iso) return '—';
  return String(iso).slice(0, 10);
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function slugify(str) {
  return (str || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-') || 'section';
}

function highlightQuery(text, q) {
  const safe = escapeHtml(text || '');
  if (!q) return safe;
  const escapedQ = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(`(${escapedQ})`, 'gi'), '<mark>$1</mark>');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openMobileSidebar() {
  els.sidebar.classList.add('open');
  els.sidebarBackdrop.hidden = false;
}

function closeMobileSidebar() {
  els.sidebar.classList.remove('open');
  els.sidebarBackdrop.hidden = true;
}

/* ==========================================================================
   Event Wiring & Boot
   ========================================================================== */

function bindEvents() {
  window.addEventListener('hashchange', renderRoute);

  // Allow embedded HTML knowledge docs to navigate to sibling KB docs and auto-size inline widgets
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'vibe-open-doc' && data.slug && data.relPath) {
      window.location.hash = docHashUrl(data.slug, data.relPath);
      return;
    }
    if (data.type === 'vibe-widget-height' && data.id && typeof data.height === 'number') {
      const target = document.querySelector(`iframe.vibe-embed-iframe[data-widget-id="${CSS.escape(data.id)}"]`);
      if (target && target.dataset.fixedHeight !== '1') {
        const clamped = Math.max(64, Math.min(1400, Math.ceil(data.height) + 2));
        target.style.height = `${clamped}px`;
      }
    }
  });

  els.themeToggleBtn.addEventListener('click', () => {
    applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
  });

  document.querySelectorAll('.filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.typeFilter = btn.dataset.type;
      document.querySelectorAll('.filter-chip').forEach((b) => b.classList.toggle('active', b === btn));
      renderSidebar();
      if (state.currentRoute.kind === 'home' || state.currentRoute.kind === 'project') {
        renderRoute();
      }
    });
  });

  els.sidebarProjectFilter.addEventListener('input', (e) => {
    state.sidebarFilter = e.target.value;
    renderSidebar();
  });

  els.toggleAllProjectsBtn?.addEventListener('click', () => {
    if (!state.manifest) return;
    const action = els.toggleAllProjectsBtn.dataset.action;
    if (action === 'collapse') {
      state.expandedProjects.clear();
    } else {
      state.manifest.projects.forEach((p) => state.expandedProjects.add(p.slug));
    }
    persistExpandedProjects();
    renderSidebar();
  });

  els.cmdTriggerBtn.addEventListener('click', openCommandPalette);
  els.cmdModal.addEventListener('click', (e) => {
    if (e.target === els.cmdModal) closeCommandPalette();
  });
  els.cmdInput.addEventListener('input', (e) => renderCmdResults(e.target.value));
  els.cmdInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveCmdSelection(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveCmdSelection(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = state.cmdItems[state.cmdSelectedIdx];
      if (chosen) {
        closeCommandPalette();
        window.location.hash = chosen.href;
      }
    } else if (e.key === 'Escape') {
      closeCommandPalette();
    }
  });

  // Topbar Right Prompts Popover
  const promptWrap = document.getElementById('prompt-menu-wrap');
  const promptBtn = document.getElementById('prompt-menu-btn');
  const promptPopover = document.getElementById('prompt-popover');

  function closePromptPopover() {
    if (!promptPopover || !promptBtn) return;
    promptPopover.hidden = true;
    promptBtn.setAttribute('aria-expanded', 'false');
  }

  promptBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = promptPopover.hidden;
    promptPopover.hidden = !willOpen;
    promptBtn.setAttribute('aria-expanded', String(willOpen));
  });

  promptPopover?.querySelectorAll('[data-prompt-stage]').forEach((item) => {
    item.addEventListener('click', async () => {
      const stage = item.dataset.promptStage;
      const stageName = item.querySelector('.prompt-stage-name')?.textContent || 'Prompt';
      const tag = item.querySelector('.prompt-copy-tag');
      const ok = await copyTextToClipboard(buildStagePrompt(stage));
      if (ok) {
        item.classList.add('copied');
        if (tag) tag.textContent = 'Copied ✓';
        showToast(`已複製「${stageName}」Prompt，可直接貼給 AI Agent！`, 'success');
        setTimeout(() => {
          item.classList.remove('copied');
          if (tag) tag.textContent = 'Copy';
          closePromptPopover();
        }, 650);
      } else {
        showToast('剪貼簿複製失敗，請確認瀏覽器剪貼簿權限', 'error');
      }
    });
  });

  document.addEventListener('click', (e) => {
    if (promptPopover && !promptPopover.hidden && promptWrap && !promptWrap.contains(e.target)) {
      closePromptPopover();
    }
  });

  els.syncHelpBtn.addEventListener('click', () => (els.helpModal.hidden = false));
  els.helpCloseBtn.addEventListener('click', () => (els.helpModal.hidden = true));
  els.helpModal.addEventListener('click', (e) => {
    if (e.target === els.helpModal) els.helpModal.hidden = true;
  });
  document.getElementById('sop-copy-prompt-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const ok = await copyTextToClipboard(buildStagePrompt('full'));
    if (ok) {
      btn.textContent = 'Copied ✓';
      showToast('已複製「完整整合版 Prompt」，可直接貼給 AI Agent！', 'success');
      setTimeout(() => (btn.textContent = 'Copy Agent Prompt'), 1800);
    } else {
      showToast('剪貼簿複製失敗', 'error');
    }
  });

  // GitHub Write Settings Modal
  els.ghTokenBtn.addEventListener('click', openGhSettingsModal);
  els.ghSettingsCloseBtn.addEventListener('click', () => (els.ghSettingsModal.hidden = true));
  els.ghSettingsModal.addEventListener('click', (e) => {
    if (e.target === els.ghSettingsModal) els.ghSettingsModal.hidden = true;
  });

  els.ghPatClearBtn.addEventListener('click', () => {
    clearGhToken(state.manifest);
    els.ghPatInput.value = '';
    els.ghSettingsStatus.className = 'settings-status';
    els.ghSettingsStatus.textContent = 'Token 已清除。';
    refreshWriteIndicator();
  });

  els.ghSettingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cfg = {
      repo: els.ghRepoInput.value.trim(),
      branch: els.ghBranchInput.value.trim() || 'main',
      token: els.ghPatInput.value.trim(),
    };
    saveGhConfig(cfg);
    els.ghSettingsStatus.className = 'settings-status';
    els.ghSettingsStatus.textContent = 'Verifying with GitHub API...';

    const check = await verifyGitHubConfig(cfg);
    els.ghSettingsStatus.className = `settings-status ${check.ok ? 'ok' : 'err'}`;
    els.ghSettingsStatus.textContent = check.message;
    refreshWriteIndicator();
    if (check.ok) {
      showToast(check.message, 'success');
    }
  });

  // New Markdown Modal
  els.newMdNavBtn.addEventListener('click', () => {
    const defaultProj = state.currentRoute.slug || state.manifest?.projects[0]?.slug || '';
    openNewDocModal(defaultProj);
  });
  els.newDocCloseBtn.addEventListener('click', () => (els.newDocModal.hidden = true));
  els.newDocCancelBtn.addEventListener('click', () => (els.newDocModal.hidden = true));
  els.newDocModal.addEventListener('click', (e) => {
    if (e.target === els.newDocModal) els.newDocModal.hidden = true;
  });

  els.newDocForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const slug = els.newDocProject.value.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '');
    let filename = els.newDocFilename.value.trim().replace(/^[\\/]+/, '');
    if (!slug || !filename) return;
    if (!filename.toLowerCase().endsWith('.md')) filename += '.md';

    const title = els.newDocTitle.value.trim() || filename.replace(/\.md$/i, '');
    const tags = els.newDocTags.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const today = new Date().toISOString().slice(0, 10);

    const template = `---
title: ${title}
date: ${today}
tags: [${tags.join(', ')}]
summary: ${title}
---

# ${title}

> 建立：${today}

## 背景與目標

- 

## 核心結論

- 

## 詳細設計 / 記錄



## 待辦 / 下一步

- [ ] 
`;

    els.newDocModal.hidden = true;
    closeMobileSidebar();
    enterMarkdownEditor({
      slug,
      relPath: filename,
      initialContent: template,
      isNew: true,
    });
  });

  els.mobileMenuBtn.addEventListener('click', openMobileSidebar);
  els.mobileCloseBtn.addEventListener('click', closeMobileSidebar);
  els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (els.authGate && !els.authGate.hidden) return;
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      state.cmdOpen ? closeCommandPalette() : openCommandPalette();
      return;
    }

    if (e.key === 'Escape') {
      if (state.cmdOpen) closeCommandPalette();
      if (!els.helpModal.hidden) els.helpModal.hidden = true;
      if (!els.ghSettingsModal.hidden) els.ghSettingsModal.hidden = true;
      if (!els.newDocModal.hidden) els.newDocModal.hidden = true;
      closePromptPopover();
      return;
    }

    if (isTyping) return;

    if (e.key === '/') {
      e.preventDefault();
      openCommandPalette();
    } else if (e.key === '?') {
      e.preventDefault();
      els.helpModal.hidden = !els.helpModal.hidden;
    } else if (e.key === 't') {
      applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
    } else if (e.key === 'e' && state.activeMdDoc && !state.editorCleanup) {
      e.preventDefault();
      enterMarkdownEditor({
        slug: state.activeMdDoc.slug,
        relPath: state.activeMdDoc.relPath,
        initialContent: state.activeMdDoc.rawMd,
        isNew: false,
      });
    }
  });

  // Private Auth Gate events
  els.authPatToggle?.addEventListener('click', () => {
    const isPwd = els.authPatInput.type === 'password';
    els.authPatInput.type = isPwd ? 'text' : 'password';
    els.authPatToggle.textContent = isPwd ? 'Hide' : 'Show';
  });

  els.authGateForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const repo = els.authRepoInput.value.trim();
    const branch = els.authBranchInput.value.trim() || 'main';
    const token = els.authPatInput.value.trim();
    const persist = Boolean(els.authRememberCheckbox?.checked);

    els.authError.hidden = true;
    els.authSubmitBtn.disabled = true;
    els.authSubmitBtn.textContent = 'Verifying with GitHub...';

    try {
      const check = await verifyPrivateRepoAccess({ repo, branch, token });
      if (!check.ok) {
        showAuthError(check.message);
        return;
      }

      saveGhConfig({ repo, branch: check.defaultBranch || branch, token }, { persist });
      els.authSubmitBtn.textContent = 'Loading Private Knowledge Base...';

      clearPrivateCache();
      sessionDocOverrides.clear();
      await loadManifest();
      hideAuthGate();
      refreshWriteIndicator();
      await renderRoute();

      const who = check.user?.login ? ` (${check.user.login})` : '';
      showToast(`已解鎖私有知識庫 ${check.repoFullName}${who}`, 'success');
    } catch (err) {
      showAuthError(err.message || '連線 GitHub 失敗，請確認網路與 Token 權限。');
    } finally {
      els.authSubmitBtn.disabled = false;
      els.authSubmitBtn.textContent = 'Unlock Private Console →';
    }
  });

  els.refreshKbBtn?.addEventListener('click', refreshFromGitHub);
  els.lockConsoleBtn?.addEventListener('click', lockPrivateConsole);
}

function showAuthError(msg) {
  if (!els.authError) return;
  els.authError.textContent = msg;
  els.authError.hidden = false;
}

function showAuthGate(errorMsg = '') {
  if (state.oauthMode) {
    if (els.authOauthPanel) els.authOauthPanel.hidden = false;
    if (els.authPatPanel) els.authPatPanel.hidden = true;
  } else {
    if (els.authOauthPanel) els.authOauthPanel.hidden = true;
    if (els.authPatPanel) els.authPatPanel.hidden = false;
    const cfg = getGhConfig({
      repoUrl: state.appConfig.repoUrl || `https://github.com/${state.appConfig.repo}`,
      defaultBranch: state.appConfig.defaultBranch || 'main',
    });
    els.authRepoInput.value = cfg.repo || state.appConfig.repo || '<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>';
    els.authBranchInput.value = cfg.branch || state.appConfig.defaultBranch || 'main';
    els.authPatInput.value = '';
  }

  if (errorMsg) {
    showAuthError(errorMsg);
  } else {
    els.authError.hidden = true;
  }
  els.authGate.hidden = false;
  if (!state.oauthMode) {
    setTimeout(() => els.authPatInput?.focus(), 30);
  }
}

function hideAuthGate() {
  els.authGate.hidden = true;
}

async function lockPrivateConsole() {
  if (state.oauthMode) {
    try {
      await logoutOAuthSession();
    } catch (_) {}
    state.oauthUser = null;
    setOAuthSessionActive(false);
  } else {
    clearGhToken(state.manifest);
  }
  clearPrivateCache();
  sessionDocOverrides.clear();
  state.manifest = null;
  state.searchIndex = null;
  state.activeMdDoc = null;
  if (state.editorCleanup) {
    state.editorCleanup();
    state.editorCleanup = null;
  }
  els.projectTree.innerHTML = '';
  els.totalDocsPill.textContent = '0';
  els.projectCountLabel.textContent = '0';
  els.topbarActions.innerHTML = '';
  els.breadcrumb.innerHTML = '';
  els.viewport.innerHTML = '';
  refreshWriteIndicator();
  showAuthGate();
  showToast(state.oauthMode ? '已登出 GitHub OAuth 階段' : '已鎖定並清除本機瀏覽器權杖', 'info');
}

async function refreshFromGitHub() {
  if (!state.privateMode) return;
  els.refreshKbBtn.disabled = true;
  try {
    clearPrivateCache();
    sessionDocOverrides.clear();
    await loadManifest();
    renderSidebar();
    await renderRoute();
    showToast('已從私有倉庫同步最新文件', 'success');
  } catch (err) {
    if (err.code === 'UNAUTHORIZED') {
      await lockPrivateConsole();
      return;
    }
    showToast(`同步失敗: ${err.message}`, 'error');
  } finally {
    els.refreshKbBtn.disabled = false;
  }
}

function openGhSettingsModal() {
  if (state.oauthMode && state.oauthUser) {
    showToast(`已透過 GitHub OAuth 登入為 @${state.oauthUser.login}，可直接讀寫私有倉庫`, 'info');
    return;
  }
  const cfg = getGhConfig(state.manifest);
  els.ghRepoInput.value = cfg.repo;
  els.ghBranchInput.value = cfg.branch;
  els.ghPatInput.value = cfg.token;
  els.ghSettingsStatus.className = 'settings-status';
  els.ghSettingsStatus.textContent = isLocalDevWritable()
    ? '目前處於本機開發模式 (npm run dev)：儲存將直接寫入本機磁碟，無需 PAT。'
    : cfg.token
      ? '已儲存 Fine-grained PAT，可直接讀寫私有倉庫。'
      : '';
  els.ghSettingsModal.hidden = false;
}

function openNewDocModal(defaultProjectSlug = '') {
  const today = new Date().toISOString().slice(0, 10);
  els.existingProjectsDatalist.innerHTML = (state.manifest?.projects || [])
    .map((p) => `<option value="${escapeHtml(p.slug)}"></option>`)
    .join('');
  els.newDocProject.value = defaultProjectSlug;
  els.newDocFilename.value = `${today}-notes.md`;
  els.newDocTitle.value = '';
  els.newDocTags.value = '';
  els.newDocModal.hidden = false;
  setTimeout(() => (defaultProjectSlug ? els.newDocTitle.focus() : els.newDocProject.focus()), 20);
}

function refreshWriteIndicator() {
  if (!els.ghTokenDot) return;
  els.ghTokenDot.classList.remove('connected', 'local');
  const labelSpan = els.ghTokenBtn?.querySelector('span:last-child');

  if (isLocalDevWritable()) {
    els.ghTokenDot.classList.add('local');
    els.ghTokenBtn.title = 'Local Dev Mode: Direct disk write enabled';
    if (labelSpan) labelSpan.textContent = 'Local';
  } else if (state.oauthMode && state.oauthUser) {
    els.ghTokenDot.classList.add('connected');
    els.ghTokenBtn.title = `Signed in via GitHub OAuth as @${state.oauthUser.login}`;
    if (labelSpan) labelSpan.textContent = `@${state.oauthUser.login}`;
  } else if (getGhConfig(state.manifest).token) {
    els.ghTokenDot.classList.add('connected');
    els.ghTokenBtn.title = 'GitHub PAT Connected: Private read/write enabled';
    if (labelSpan) labelSpan.textContent = 'GitHub';
  } else {
    els.ghTokenBtn.title = 'Configure GitHub PAT';
    if (labelSpan) labelSpan.textContent = 'GitHub';
  }
}

function formatAuthErrorCode(code) {
  const map = {
    unauthorized_user: '此 GitHub 帳號不在允許存取的白名單內，已拒絕登入。',
    invalid_state: 'OAuth 驗證狀態已逾時或無效，請重新點選 Sign in with GitHub。',
    access_denied: '已取消 GitHub 授權登入。',
    server_misconfigured: '伺服器尚未設定 GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET / SESSION_SECRET 環境變數。',
    token_exchange_failed: 'GitHub OAuth 權杖交換失敗，請檢查 Client ID 與 Secret 設定。',
  };
  return map[code] || `GitHub OAuth 登入失敗（${code}）。`;
}

async function init() {
  initTheme();
  bindEvents();
  await detectLocalDevApi();
  await loadAppConfig();
  refreshWriteIndicator();

  if (state.oauthMode) {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('auth_error');
    if (authError) {
      window.history.replaceState({}, '', window.location.pathname + window.location.hash);
      showAuthGate(formatAuthErrorCode(authError));
      return;
    }

    try {
      const me = await fetchOAuthSession();
      if (!me || !me.authenticated) {
        setOAuthSessionActive(false);
        showAuthGate(me?.error ? formatAuthErrorCode(me.error) : '');
        return;
      }

      state.oauthUser = me.user;
      setOAuthSessionActive(true);
      await loadManifest();
      hideAuthGate();
      refreshWriteIndicator();
      await renderRoute();
    } catch (err) {
      setOAuthSessionActive(false);
      showAuthGate(`OAuth 驗證階段異常（${err.message}），請重新登入。`);
    }
    return;
  }

  if (state.privateMode) {
    const cfg = getGhConfig({
      repoUrl: state.appConfig.repoUrl || `https://github.com/${state.appConfig.repo}`,
      defaultBranch: state.appConfig.defaultBranch || 'main',
    });
    if (!cfg.token) {
      showAuthGate();
      return;
    }
    try {
      await loadManifest();
      hideAuthGate();
      refreshWriteIndicator();
      await renderRoute();
    } catch (err) {
      showAuthGate(`自動解鎖失敗（${err.message}），請重新驗證 GitHub Token。`);
    }
    return;
  }

  try {
    await loadManifest();
    refreshWriteIndicator();
    await renderRoute();
  } catch (err) {
    els.viewport.innerHTML = `
      <div class="empty-state">
        <div style="color:var(--accent-red);">Failed to initialize Vibe KB Console</div>
        <div>${escapeHtml(err.message)}</div>
        <div style="margin-top:8px;">Run <code>npm run build</code> to generate <code>manifest.json</code>.</div>
      </div>
    `;
  }
}

init();
