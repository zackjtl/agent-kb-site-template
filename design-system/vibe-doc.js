/**
 * Vibe KB — Unified HTML Knowledge Document Runtime
 * Included automatically by all AI-generated HTML knowledge documents.
 * Handles: theme sync (standalone & Console iframe), topbar injection,
 * automatic TOC + scroll-spy, interactive tabs, and code copy buttons.
 */
(() => {
  const THEME_KEY = 'vibe-kb-theme';
  const params = new URLSearchParams(window.location.search);
  const isEmbedded =
    window.__VIBE_EMBEDDED__ === true ||
    (window.__VIBE_EMBEDDED__ !== false && (params.get('embed') === '1' || window.self !== window.top));

  function isCanvasLayout() {
    const layoutMeta = (
      document.querySelector('meta[name="vibe-layout"]')?.getAttribute('content') || ''
    )
      .trim()
      .toLowerCase();
    if (layoutMeta === 'canvas' || layoutMeta === 'freeform' || layoutMeta === 'full') return true;
    return !document.querySelector('.vibe-doc-shell');
  }

  function applyTheme(theme) {
    const valid = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', valid);
    try {
      localStorage.setItem(THEME_KEY, valid);
    } catch (_) {}
    const toggleBtn = document.getElementById('vibe-doc-theme-btn');
    if (toggleBtn) {
      toggleBtn.textContent = valid === 'dark' ? '☀ Light' : '☾ Dark';
    }
    try {
      window.dispatchEvent(new CustomEvent('vibe-theme-change', { detail: { theme: valid } }));
    } catch (_) {}
  }

  function initTheme() {
    const paramTheme = window.__VIBE_THEME__ || params.get('theme');
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch (_) {}
    applyTheme(paramTheme || saved || 'dark');

    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'vibe-theme') {
        applyTheme(event.data.theme);
      }
    });
  }

  function slugify(text) {
    return (text || '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-') || 'section';
  }

  function injectTopbar() {
    if (isCanvasLayout()) {
      document.body.classList.add('vibe-canvas-doc');
      if (isEmbedded) document.body.classList.add('vibe-embedded');
      return;
    }
    document.body.classList.add('vibe-html-doc');
    if (isEmbedded) {
      document.body.classList.add('vibe-embedded');
      return;
    }
    if (document.querySelector('.vibe-doc-topbar')) return;

    const rootMeta = document.querySelector('meta[name="vibe-kb-root"]');
    const projectMeta = document.querySelector('meta[name="vibe-project"]');
    const rootHref = (rootMeta && rootMeta.getAttribute('content')) || '../../';
    const projectName = (projectMeta && projectMeta.getAttribute('content')) || 'projects';
    const docTitle = document.title || 'Knowledge Doc';

    const consoleUrl =
      window.__VIBE_CONSOLE_URL__ ||
      (rootHref.endsWith('/') ? `${rootHref}index.html` : `${rootHref}/index.html`);
    const projectHash = projectName !== 'projects' ? `#/project/${encodeURIComponent(projectName)}` : '';

    const bar = document.createElement('header');
    bar.className = 'vibe-doc-topbar';
    bar.innerHTML = `
      <div class="vibe-doc-crumb">
        <a href="${consoleUrl}" title="Return to Vibe KB Console">vibe-kb</a>
        <span>/</span>
        <a href="${consoleUrl}${projectHash}">${escapeHtml(projectName)}</a>
        <span>/</span>
        <span style="color: var(--text-primary);">${escapeHtml(docTitle)}</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
        <span class="vibe-badge html">HTML DOC</span>
        <button id="vibe-doc-theme-btn" class="vibe-btn sm" type="button" aria-label="Toggle theme"></button>
        <a class="vibe-btn sm" href="${consoleUrl}${projectHash}">← Console</a>
      </div>
    `;
    document.body.prepend(bar);

    const themeBtn = document.getElementById('vibe-doc-theme-btn');
    if (themeBtn) {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      themeBtn.textContent = current === 'dark' ? '☀ Light' : '☾ Dark';
      themeBtn.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
      });
    }
  }

  function buildToc() {
    const shell = document.querySelector('.vibe-doc-shell');
    const prose = document.querySelector('.vibe-prose');
    if (!shell || !prose) return;

    const headings = Array.from(prose.querySelectorAll('h2, h3'));
    if (headings.length < 2) {
      shell.classList.add('no-toc');
      return;
    }

    const used = new Set();
    headings.forEach((h) => {
      if (!h.id) {
        let base = slugify(h.textContent);
        let candidate = base;
        let idx = 2;
        while (used.has(candidate)) {
          candidate = `${base}-${idx++}`;
        }
        h.id = candidate;
      }
      used.add(h.id);
    });

    let toc = shell.querySelector('.vibe-doc-toc');
    if (!toc) {
      toc = document.createElement('aside');
      toc.className = 'vibe-doc-toc';
      shell.appendChild(toc);
    }

    toc.innerHTML = `
      <div class="vibe-doc-toc-title">On This Page</div>
      <ul>
        ${headings
          .map(
            (h) =>
              `<li class="depth-${h.tagName === 'H3' ? '3' : '2'}"><a href="#${encodeURIComponent(h.id)}">${escapeHtml(
                h.textContent.trim()
              )}</a></li>`
          )
          .join('')}
      </ul>
    `;

    const links = Array.from(toc.querySelectorAll('a'));
    const linkMap = new Map(links.map((a) => [decodeURIComponent(a.getAttribute('href').slice(1)), a]));

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              links.forEach((l) => l.classList.remove('active'));
              const activeLink = linkMap.get(entry.target.id);
              if (activeLink) activeLink.classList.add('active');
            }
          });
        },
        { rootMargin: '-15% 0px -70% 0px', threshold: 0 }
      );
      headings.forEach((h) => observer.observe(h));
    }
  }

  function enhanceCodeBlocks() {
    document.querySelectorAll('pre').forEach((pre) => {
      if (pre.dataset.vibeEnhanced === '1') return;
      pre.dataset.vibeEnhanced = '1';

      const code = pre.querySelector('code');
      const rawText = (code ? code.textContent : pre.textContent) || '';
      const langClass = code ? Array.from(code.classList).find((c) => c.startsWith('language-')) : '';
      const lang = pre.dataset.lang || (langClass ? langClass.replace('language-', '') : 'code');

      const header = document.createElement('div');
      header.className = 'vibe-code-header';
      header.innerHTML = `
        <span>${escapeHtml(pre.dataset.filename || lang)}</span>
        <button type="button" class="vibe-copy-btn">Copy</button>
      `;

      const btn = header.querySelector('.vibe-copy-btn');
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(rawText);
          btn.textContent = 'Copied';
          btn.classList.add('copied');
          setTimeout(() => {
            btn.textContent = 'Copy';
            btn.classList.remove('copied');
          }, 1600);
        } catch (_) {
          btn.textContent = 'Failed';
        }
      });

      pre.parentNode.insertBefore(header, pre);
    });
  }

  /**
   * In-page anchors when the doc is embedded (iframe / srcdoc).
   * A srcdoc document has no URL of its own, so href="#section" resolves
   * against the parent page and navigates the whole iframe to the Console
   * (which then embeds the doc again — endless nesting). Intercept those
   * clicks and scroll the document instead.
   */
  function initAnchorScroll() {
    if (!isEmbedded) return;

    document.addEventListener('click', (event) => {
      const node = event.target instanceof Element ? event.target : event.target && event.target.parentElement;
      const link = node && node.closest ? node.closest('a[href^="#"]') : null;
      if (!link) return;

      const raw = (link.getAttribute('href') || '').slice(1);
      if (!raw) return;

      let id = raw;
      try {
        id = decodeURIComponent(raw);
      } catch (_) {
        id = raw;
      }

      const target = document.getElementById(id);
      if (!target) return;

      event.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function initTabs() {
    document.querySelectorAll('.vibe-tabs').forEach((tabs) => {
      const buttons = Array.from(tabs.querySelectorAll('.vibe-tab-btn'));
      const panels = Array.from(tabs.querySelectorAll('.vibe-tab-panel'));
      if (!buttons.length || !panels.length) return;

      buttons.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
          const targetId = btn.dataset.tab;
          buttons.forEach((b) => b.classList.remove('active'));
          panels.forEach((p) => p.classList.remove('active'));
          btn.classList.add('active');
          const panel = targetId ? panels.find((p) => p.dataset.tab === targetId) : panels[idx];
          if (panel) panel.classList.add('active');
        });
      });
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  initTheme();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  function initCrossDocNav() {
    if (!isEmbedded) return;
    document.addEventListener('click', (event) => {
      const node = event.target instanceof Element ? event.target : event.target && event.target.parentElement;
      const link = node && node.closest ? node.closest('a[data-vibe-doc-nav]') : null;
      if (!link) return;
      const target = link.getAttribute('data-vibe-doc-nav') || '';
      const slashIdx = target.indexOf('/');
      if (slashIdx <= 0) return;
      event.preventDefault();
      try {
        window.parent.postMessage(
          {
            type: 'vibe-open-doc',
            slug: target.slice(0, slashIdx),
            relPath: target.slice(slashIdx + 1),
          },
          '*'
        );
      } catch (_) {}
    });
  }

  function boot() {
    const canvasMode = isCanvasLayout();
    injectTopbar();
    if (!canvasMode) {
      buildToc();
      enhanceCodeBlocks();
    }
    initTabs();
    initAnchorScroll();
    initCrossDocNav();
  }
})();
