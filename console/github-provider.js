/**
 * Vibe KB — Zero-Leak Private GitHub API Provider
 * Fetches projects/, Markdown docs, and HTML knowledge docs directly from
 * a private GitHub repository using the user's browser-stored Fine-grained PAT.
 * Nothing from projects/ is ever published to public GitHub Pages.
 */

const blobTextCache = new Map(); // sha -> decoded UTF-8 string

export const OTHER_FORMATS = {
  '.pdf': { format: 'pdf', label: 'PDF', mime: 'application/pdf' },
  '.doc': { format: 'word', label: 'WORD', mime: 'application/msword' },
  '.docx': {
    format: 'word',
    label: 'WORD',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.ppt': { format: 'ppt', label: 'PPT', mime: 'application/vnd.ms-powerpoint' },
  '.pptx': {
    format: 'ppt',
    label: 'PPT',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
};

function getOtherFormatInfo(relPath) {
  const lower = String(relPath || '').toLowerCase();
  for (const [ext, info] of Object.entries(OTHER_FORMATS)) {
    if (lower.endsWith(ext)) return { ext, ...info };
  }
  return null;
}

export function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToUtf8(b64) {
  return new TextDecoder('utf-8').decode(base64ToBytes(b64));
}

export function clearPrivateCache() {
  blobTextCache.clear();
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

/**
 * Verifies the PAT can access the target private repository.
 * Works with minimal Fine-grained PATs (only `Contents: Read and write` on this repo).
 */
export async function verifyPrivateRepoAccess({ repo, branch, token }) {
  if (!token || !token.trim()) {
    return { ok: false, message: '請輸入 GitHub Fine-grained Personal Access Token。' };
  }
  const cleanRepo = (repo || '').trim();
  const cleanBranch = (branch || 'main').trim();

  const repoRes = await fetch(`https://api.github.com/repos/${cleanRepo}`, {
    headers: ghHeaders(token.trim()),
    cache: 'no-store',
  });

  if (!repoRes.ok) {
    const err = await repoRes.json().catch(() => ({}));
    if (repoRes.status === 401) {
      return { ok: false, message: 'Token 無效或已過期（HTTP 401）。' };
    }
    if (repoRes.status === 404) {
      return { ok: false, message: `找不到倉庫 ${cleanRepo}，或此 Token 未授權存取該私有倉庫（HTTP 404）。` };
    }
    return { ok: false, message: `驗證失敗 (${repoRes.status}): ${err.message || repoRes.statusText}` };
  }

  const repoData = await repoRes.json();

  // Opportunistically fetch authenticated user profile if token allows it
  let user = null;
  try {
    const uRes = await fetch('https://api.github.com/user', {
      headers: ghHeaders(token.trim()),
      cache: 'no-store',
    });
    if (uRes.ok) {
      const u = await uRes.json();
      user = { login: u.login, avatarUrl: u.avatar_url };
    }
  } catch (_) {}

  return {
    ok: true,
    repoFullName: repoData.full_name,
    isPrivate: Boolean(repoData.private),
    canPush: repoData.permissions ? Boolean(repoData.permissions.push) : true,
    defaultBranch: cleanBranch || repoData.default_branch || 'main',
    user,
  };
}

/**
 * Fetches raw binary Uint8Array of a Git blob by SHA (supports up to 100 MB for PDF/Word/PPT).
 */
export async function fetchGitHubBlobBytes({ repo, sha, token }) {
  const res = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${sha}`, {
    headers: ghHeaders(token),
  });
  if (!res.ok) {
    throw new Error(`GitHub Blob API error (${res.status})`);
  }
  const data = await res.json();
  if (data.encoding === 'base64') {
    return base64ToBytes(data.content);
  }
  return new TextEncoder().encode(String(data.content || ''));
}

/**
 * Fetches UTF-8 text of a Git blob by SHA (with in-memory caching).
 */
export async function fetchGitHubBlobText({ repo, sha, token }) {
  if (sha && blobTextCache.has(sha)) {
    return blobTextCache.get(sha);
  }
  const res = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${sha}`, {
    headers: ghHeaders(token),
  });
  if (!res.ok) {
    throw new Error(`GitHub Blob API error (${res.status})`);
  }
  const data = await res.json();
  const text = data.encoding === 'base64' ? base64ToUtf8(data.content) : String(data.content || '');
  if (sha) blobTextCache.set(sha, text);
  return text;
}

/**
 * Fetches latest raw file content by repository path (used when SHA isn't known or after edits).
 */
export async function fetchGitHubFileByPath({ repo, branch, repoPath, token }) {
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(
    `https://api.github.com/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
    { headers: ghHeaders(token), cache: 'no-store' }
  );
  if (!res.ok) {
    throw new Error(`GitHub Contents API error (${res.status})`);
  }
  const data = await res.json();
  const text = data.encoding === 'base64' ? base64ToUtf8(data.content) : String(data.content || '');
  if (data.sha) blobTextCache.set(data.sha, text);
  return { text, sha: data.sha };
}

/**
 * Builds the complete Vibe KB manifest live from GitHub's recursive Git Tree API.
 * Single tree fetch + parallel project.json metadata fetch.
 */
export async function loadManifestFromGitHub({ repo, branch, token }) {
  // 1. Get latest commit on branch (so tree fetch is never stale)
  const refRes = await fetch(
    `https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
    { headers: ghHeaders(token), cache: 'no-store' }
  );
  if (!refRes.ok) {
    throw new Error(`無法讀取分支 ${branch}（HTTP ${refRes.status}）`);
  }
  const refData = await refRes.json();
  const commitSha = refData.object?.sha;

  // 2. Fetch recursive tree
  const treeRes = await fetch(
    `https://api.github.com/repos/${repo}/git/trees/${commitSha}?recursive=1`,
    { headers: ghHeaders(token), cache: 'no-store' }
  );
  if (!treeRes.ok) {
    throw new Error(`無法讀取倉庫目錄樹（HTTP ${treeRes.status}）`);
  }
  const treeData = await treeRes.json();
  const items = Array.isArray(treeData.tree) ? treeData.tree : [];

  // Group files under projects/<slug>/...
  const projectMap = new Map();
  const projectJsonJobs = [];

  for (const item of items) {
    if (item.type !== 'blob') continue;
    if (!item.path.startsWith('projects/')) continue;

    const rest = item.path.slice('projects/'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) continue;

    const slug = rest.slice(0, slashIdx);
    if (slug.startsWith('_') || slug.startsWith('.')) continue;

    const relPath = rest.slice(slashIdx + 1);
    if (relPath.startsWith('.')) continue;

    if (!projectMap.has(slug)) {
      projectMap.set(slug, {
        slug,
        name: slug,
        description: `projects/${slug}/`,
        repo: '',
        status: 'active',
        tags: [],
        updatedAt: new Date().toISOString(),
        docs: [],
      });
    }
    const proj = projectMap.get(slug);

    if (relPath === 'project.json') {
      projectJsonJobs.push({ proj, sha: item.sha });
      continue;
    }

    const lower = relPath.toLowerCase();
    const otherInfo = getOtherFormatInfo(relPath);
    const isHelperWidget = /(?:^|\/)_widgets\//i.test(relPath) || /\.widget\.html?$/i.test(relPath);
    if (isHelperWidget) continue;
    if (!lower.endsWith('.md') && !lower.endsWith('.html') && !lower.endsWith('.htm') && !otherInfo) continue;

    if (otherInfo) {
      const baseName = relPath.split('/').pop().slice(0, -otherInfo.ext.length);
      const dateFromName = baseName.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || '';
      proj.docs.push({
        id: `${slug}/${relPath}`,
        project: slug,
        relPath,
        url: `projects/${slug}/${relPath}`,
        sha: item.sha,
        size: item.size || 0,
        type: 'other',
        format: otherInfo.format,
        formatLabel: otherInfo.label,
        mime: otherInfo.mime,
        title: prettifyFilename(baseName),
        date: dateFromName,
        updatedAt: dateFromName || '',
        tags: [otherInfo.format],
        summary: `${otherInfo.label} 檔案（僅供下載）`,
        isIndex: false,
      });
      continue;
    }

    const type = lower.endsWith('.html') ? 'html' : 'md';
    const baseName = relPath.split('/').pop().replace(/\.(md|html)$/i, '');
    const dateFromName = baseName.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || '';
    const isIndex = lower === 'readme.md';

    proj.docs.push({
      id: `${slug}/${relPath}`,
      project: slug,
      relPath,
      url: `projects/${slug}/${relPath}`,
      sha: item.sha,
      size: item.size || 0,
      type,
      title: isIndex ? `${slug} — README` : prettifyFilename(baseName),
      date: dateFromName,
      updatedAt: dateFromName || '',
      tags: [],
      summary: '',
      readingMinutes: Math.max(1, Math.ceil((item.size || 600) / 1100)),
      isIndex,
    });
  }

  // Fetch all project.json files in parallel
  await Promise.all(
    projectJsonJobs.map(async ({ proj, sha }) => {
      try {
        const raw = await fetchGitHubBlobText({ repo, sha, token });
        applyProjectMeta(proj, JSON.parse(raw));
      } catch (_) {}
    })
  );

  // Hydrate text doc metadata (title/tags/summary/date) & full-text search index
  const projects = Array.from(projectMap.values());
  const allDocs = projects.flatMap((p) => p.docs);
  const textDocs = allDocs.filter((d) => d.type === 'md' || d.type === 'html');
  const otherDocs = allDocs.filter((d) => d.type === 'other');

  const searchIndex = otherDocs.map((d) => ({
    id: d.id,
    project: d.project,
    type: 'other',
    title: d.title,
    content: `${d.relPath} ${d.formatLabel || ''} ${d.format || ''} ${d.project}`,
  }));

  if (textDocs.length <= 40) {
    await hydrateDocsBatch(textDocs, { repo, token, searchIndex });
  }

  for (const proj of projects) {
    proj.docs.sort((a, b) => {
      if (a.isIndex !== b.isIndex) return a.isIndex ? -1 : 1;
      const dCmp = (b.date || '').localeCompare(a.date || '');
      if (dCmp !== 0) return dCmp;
      return a.relPath.localeCompare(b.relPath);
    });
    proj.docCount = proj.docs.length;
    proj.mdCount = proj.docs.filter((d) => d.type === 'md').length;
    proj.htmlCount = proj.docs.filter((d) => d.type === 'html').length;
    proj.otherCount = proj.docs.filter((d) => d.type === 'other').length;
    const latestDocDate = proj.docs.map((d) => d.date || '').sort().reverse()[0];
    if (latestDocDate) proj.updatedAt = latestDocDate;
    if (proj.lastPush?.pushedAt && proj.lastPush.pushedAt > (proj.updatedAt || '')) {
      proj.updatedAt = proj.lastPush.pushedAt;
    }
  }

  projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || a.slug.localeCompare(b.slug));

  const manifest = {
    version: '1.0.0',
    source: 'github-private-api',
    generatedAt: new Date().toISOString(),
    repoUrl: `https://github.com/${repo}`,
    defaultBranch: branch,
    commitSha,
    stats: {
      totalProjects: projects.length,
      totalDocs: projects.reduce((s, p) => s + p.docCount, 0),
      mdCount: projects.reduce((s, p) => s + p.mdCount, 0),
      htmlCount: projects.reduce((s, p) => s + p.htmlCount, 0),
      otherCount: projects.reduce((s, p) => s + p.otherCount, 0),
    },
    projects,
  };

  return { manifest, searchIndex };
}

async function hydrateDocsBatch(docs, { repo, token, searchIndex }) {
  const CONCURRENCY = 6;
  let cursor = 0;

  async function worker() {
    while (cursor < docs.length) {
      const doc = docs[cursor++];
      try {
        const text = await fetchGitHubBlobText({ repo, sha: doc.sha, token });
        enrichDocMetadataFromText(doc, text, searchIndex);
      } catch (_) {}
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, docs.length) }, worker));
}

export function enrichDocMetadataFromText(doc, rawText, searchIndex = null) {
  if (doc.type === 'md') {
    const fm = parseFrontmatterSimple(rawText);
    const h1 = fm.body.match(/^#\s+(.+)$/m)?.[1]?.trim();
    if (fm.meta.title) doc.title = fm.meta.title;
    else if (h1) doc.title = h1;
    if (fm.meta.date) doc.date = fm.meta.date;
    if (Array.isArray(fm.meta.tags) && fm.meta.tags.length) doc.tags = fm.meta.tags;
    if (fm.meta.summary || fm.meta.description) {
      doc.summary = fm.meta.summary || fm.meta.description;
    } else {
      doc.summary = extractPlainExcerpt(fm.body);
    }
    const plain = stripMd(fm.body);
    doc.readingMinutes = Math.max(1, Math.ceil(plain.length / 550));
    if (searchIndex) {
      searchIndex.push({ id: doc.id, project: doc.project, type: 'md', title: doc.title, content: plain.slice(0, 12000) });
    }
  } else if (doc.type === 'html') {
    const h1 = rawText.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, '').trim();
    const titleTag = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s*[—–-]\s*Vibe KB$/i, '').trim();
    const desc = extractHtmlMetaTag(rawText, 'description');
    const date = extractHtmlMetaTag(rawText, 'vibe-date');
    const layoutMeta = extractHtmlMetaTag(rawText, 'vibe-layout').toLowerCase();
    const usesTheme = /vibe-theme\.css/i.test(rawText);
    const isCanvas =
      layoutMeta === 'canvas' ||
      layoutMeta === 'freeform' ||
      layoutMeta === 'full' ||
      !usesTheme;
    doc.layout = isCanvas ? 'canvas' : 'document';

    const tags = extractHtmlMetaTag(rawText, 'vibe-tags')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (h1) doc.title = h1;
    else if (titleTag) doc.title = titleTag;
    if (date) doc.date = date;
    if (tags.length) doc.tags = tags;
    if (desc) doc.summary = desc;

    const bodyOnly = rawText.replace(/<head[\s\S]*?<\/head>/gi, ' ');
    const plain = bodyOnly
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!doc.summary) doc.summary = plain.slice(0, 160);
    doc.readingMinutes = Math.max(1, Math.ceil(plain.length / 550));
    if (searchIndex) {
      searchIndex.push({ id: doc.id, project: doc.project, type: 'html', title: doc.title, content: plain.slice(0, 12000) });
    }
  }
}

export function isExternalOrSpecialUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (s.startsWith('#') || s.startsWith('//') || s.startsWith('/api/')) return true;
  return /^(https?:|data:|blob:|mailto:|tel:|javascript:)/i.test(s);
}

/**
 * Resolves a relative link/asset path inside projects/<slug>/<docRelPath>
 * into a normalized repo-relative path ("projects/<slug>/...").
 * Returns null if the resolved path escapes "projects/".
 */
export function resolveRepoRelativePath(projectSlug, docRelPath, rawRef) {
  if (!projectSlug || isExternalOrSpecialUrl(rawRef)) return null;
  const cleaned = String(rawRef).trim().split('#')[0].split('?')[0];
  if (!cleaned || cleaned.includes('design-system/')) return null;

  const docDirParts = String(docRelPath || '')
    .split('/')
    .slice(0, -1)
    .filter(Boolean);
  const stack = cleaned.startsWith('/') ? [] : ['projects', projectSlug, ...docDirParts];

  for (const part of cleaned.replace(/^\/+/, '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(part);
    }
  }

  if (stack.length < 3 || stack[0] !== 'projects') return null;
  return stack.join('/');
}

function isNavigableDocPath(repoPath) {
  return /\.(md|html|htm|pdf|docx?|pptx?)$/i.test(repoPath);
}

/**
 * Prepares a private HTML knowledge document fetched from GitHub API
 * for rendering inside an embedded iframe (srcdoc) or standalone Blob tab,
 * resolving design-system files and project-relative static assets (/api/kb/asset).
 */
export function preparePrivateHtmlDocument(
  rawHtml,
  { theme = 'dark', embedded = true, projectSlug = '', docRelPath = '', oauthMode = false } = {}
) {
  const tokensCssUrl = new URL('./design-system/vibe-tokens.css', window.location.href).href;
  const themeCssUrl = new URL('./design-system/vibe-theme.css', window.location.href).href;
  const docJsUrl = new URL('./design-system/vibe-doc.js', window.location.href).href;
  const consoleHomeUrl = new URL('./index.html', window.location.href).href;

  let out = rawHtml
    .replace(/href=["'][^"']*design-system\/vibe-tokens\.css(?:\?[^"']*)?["']/gi, `href="${tokensCssUrl}"`)
    .replace(/href=["'][^"']*design-system\/vibe-theme\.css(?:\?[^"']*)?["']/gi, `href="${themeCssUrl}"`)
    .replace(/src=["'][^"']*design-system\/vibe-doc\.js(?:\?[^"']*)?["']/gi, `src="${docJsUrl}"`);

  if (/<html[^>]*data-theme=["'][^"']*["']/i.test(out)) {
    out = out.replace(/<html([^>]*)data-theme=["'][^"']*["']/i, `<html$1data-theme="${theme}"`);
  } else if (/<html([^>]*)>/i.test(out)) {
    out = out.replace(/<html([^>]*)>/i, `<html$1 data-theme="${theme}">`);
  }

  // Rewrite project-relative assets (images, CSS, JS, JSON, fonts, media)
  if (projectSlug) {
    const toAssetUrl = (repoPath) =>
      oauthMode
        ? new URL(`/api/kb/asset?path=${encodeURIComponent(repoPath)}`, window.location.href).href
        : new URL(`./${repoPath}`, window.location.href).href;

    out = out.replace(
      /(<(?:img|source|video|audio|script|iframe|embed)\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi,
      (full, prefix, quote, val) => {
        const repoPath = resolveRepoRelativePath(projectSlug, docRelPath, val);
        if (!repoPath) return full;
        return `${prefix}${quote}${toAssetUrl(repoPath)}${quote}`;
      }
    );

    out = out.replace(
      /(<link\b[^>]*?\bhref=)(["'])([^"']+)\2/gi,
      (full, prefix, quote, val) => {
        const repoPath = resolveRepoRelativePath(projectSlug, docRelPath, val);
        if (!repoPath) return full;
        return `${prefix}${quote}${toAssetUrl(repoPath)}${quote}`;
      }
    );

    out = out.replace(
      /(<a\b[^>]*?\bhref=)(["'])([^"']+)\2/gi,
      (full, prefix, quote, val) => {
        const repoPath = resolveRepoRelativePath(projectSlug, docRelPath, val);
        if (!repoPath) return full;
        if (embedded && isNavigableDocPath(repoPath)) {
          const target = repoPath.slice('projects/'.length);
          return `${prefix}${quote}#${quote} data-vibe-doc-nav=${quote}${target}${quote}`;
        }
        return `${prefix}${quote}${toAssetUrl(repoPath)}${quote}`;
      }
    );

    out = out.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (full, quote, val) => {
      const repoPath = resolveRepoRelativePath(projectSlug, docRelPath, val);
      if (!repoPath) return full;
      const q = quote || '"';
      return `url(${q}${toAssetUrl(repoPath)}${q})`;
    });
  }

  const hasVibeDocJs = /vibe-doc\.js/i.test(out);
  const fallbackBridge = hasVibeDocJs
    ? ''
    : `window.addEventListener('message',function(e){if(e.data&&e.data.type==='vibe-theme'){var t=e.data.theme==='light'?'light':'dark';document.documentElement.setAttribute('data-theme',t);window.dispatchEvent(new CustomEvent('vibe-theme-change',{detail:{theme:t}}));}});` +
      (embedded
        ? `document.addEventListener('click',function(e){var l=e.target&&e.target.closest&&e.target.closest('a[data-vibe-doc-nav]');if(!l)return;var t=l.getAttribute('data-vibe-doc-nav')||'';var i=t.indexOf('/');if(i<=0)return;e.preventDefault();window.parent.postMessage({type:'vibe-open-doc',slug:t.slice(0,i),relPath:t.slice(i+1)},'*');});`
        : '');

  const injectScript = `<script>window.__VIBE_EMBEDDED__=${embedded ? 'true' : 'false'};window.__VIBE_THEME__="${theme}";window.__VIBE_CONSOLE_URL__="${consoleHomeUrl}";${fallbackBridge}</script>`;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>\n  ${injectScript}`);
  } else {
    out = `${injectScript}\n${out}`;
  }
  return out;
}

/**
 * Prepares an inline HTML snippet (```html-embed) or standalone widget HTML file (![[widget.html]])
 * for rendering inside a Markdown auto-sizing iframe with Console theme sync.
 */
export function prepareEmbeddedWidgetHtml(
  rawHtml,
  { widgetId = '', theme = 'dark', projectSlug = '', docRelPath = '', oauthMode = false } = {}
) {
  const isFullDoc = /<!doctype|<html\b/i.test(rawHtml);
  const tokensCssUrl = new URL('./design-system/vibe-tokens.css', window.location.href).href;

  let docHtml = isFullDoc
    ? rawHtml
    : `<!DOCTYPE html>
<html lang="zh-Hant" data-theme="${theme}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="vibe-layout" content="canvas" />
  <link rel="stylesheet" href="${tokensCssUrl}" />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      height: auto;
      min-height: 0;
      background: var(--bg-canvas);
      color: var(--text-primary);
      font-family: var(--font-sans);
      line-height: 1.6;
    }
    body { padding: 16px; }
    button, input, select, textarea { font-family: inherit; }
  </style>
</head>
<body>
${rawHtml}
</body>
</html>`;

  docHtml = preparePrivateHtmlDocument(docHtml, {
    theme,
    embedded: true,
    projectSlug,
    docRelPath,
    oauthMode,
  });

  const safeId = JSON.stringify(String(widgetId || ''));
  const resizeScript = `<script>(function(){var id=${safeId};function report(){try{var b=document.body;if(!b)return;var rect=b.getBoundingClientRect();var h=Math.ceil(Math.max(rect.height,b.scrollHeight));if(h>0)window.parent.postMessage({type:'vibe-widget-height',id:id,height:h},'*');}catch(_){}}window.addEventListener('load',report);if('ResizeObserver'in window){var ro=new ResizeObserver(report);document.addEventListener('DOMContentLoaded',function(){if(document.body)ro.observe(document.body);report();});}setTimeout(report,60);setTimeout(report,280);})();</script>`;

  if (/<\/body>/i.test(docHtml)) {
    docHtml = docHtml.replace(/<\/body>/i, `${resizeScript}\n</body>`);
  } else {
    docHtml += resizeScript;
  }
  return docHtml;
}

function prettifyFilename(base) {
  return base.replace(/^\d{4}-\d{2}-\d{2}[-_\s]*/, '') || base;
}

function parseFrontmatterSimple(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta: {}, body: raw };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    let val = line.slice(idx + 1).trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      meta[key] = val.slice(1, -1).split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    } else {
      meta[key] = val.replace(/^['"]|['"]$/g, '');
    }
  }
  return { meta, body: raw.slice(match[0].length) };
}

function stripMd(md) {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[>\-*+]+\s+/gm, '')
    .replace(/[*_~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPlainExcerpt(md) {
  const lines = md.split(/\r?\n/);
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('>') || t.startsWith('```') || t.startsWith('|')) continue;
    const clean = stripMd(t);
    if (clean.length > 8) return clean.slice(0, 160);
  }
  return '';
}

function extractHtmlMetaTag(html, name) {
  const r1 = new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']*)["']`, 'i');
  const r2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+name=["']${name}["']`, 'i');
  return (html.match(r1)?.[1] || html.match(r2)?.[1] || '').trim();
}

/* ==========================================================================
   Cloudflare Pages OAuth Proxy Provider (/api/auth/* & /api/kb/*)
   ========================================================================== */

export async function fetchOAuthSession() {
  const res = await fetch('/api/auth/me', { cache: 'no-store' });
  if (!res.ok) return { authenticated: false };
  return await res.json();
}

export async function logoutOAuthSession() {
  await fetch('/api/auth/logout', { method: 'POST' });
  clearPrivateCache();
}

export async function fetchOAuthFileText({ sha, repoPath }) {
  if (sha && blobTextCache.has(sha)) {
    return blobTextCache.get(sha);
  }
  const qs = sha
    ? `sha=${encodeURIComponent(sha)}`
    : `path=${encodeURIComponent(repoPath)}`;
  const res = await fetch(`/api/kb/file?${qs}`, { cache: sha ? 'default' : 'no-store' });
  if (res.status === 401 || res.status === 403) {
    const err = new Error('UNAUTHORIZED');
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  if (!res.ok) {
    throw new Error(`OAuth file fetch failed (${res.status})`);
  }
  const text = await res.text();
  if (sha) blobTextCache.set(sha, text);
  return text;
}

export function getOAuthDownloadUrl({ sha, repoPath, filename }) {
  const params = new URLSearchParams();
  if (sha) params.set('sha', sha);
  else if (repoPath) params.set('path', repoPath);
  if (filename) params.set('filename', filename);
  return `/api/kb/download?${params.toString()}`;
}

export async function loadManifestFromOAuthProxy() {
  const res = await fetch('/api/kb/tree', { cache: 'no-store' });
  if (res.status === 401 || res.status === 403) {
    const err = new Error('UNAUTHORIZED');
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `無法讀取知識庫目錄 (${res.status})`);
  }

  const { repo, branch, commitSha, items } = await res.json();
  const projectMap = new Map();
  const projectJsonJobs = [];

  for (const item of items || []) {
    if (!item.path || !item.path.startsWith('projects/')) continue;
    const rest = item.path.slice('projects/'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) continue;

    const slug = rest.slice(0, slashIdx);
    if (slug.startsWith('_') || slug.startsWith('.')) continue;

    const relPath = rest.slice(slashIdx + 1);
    if (relPath.startsWith('.')) continue;

    if (!projectMap.has(slug)) {
      projectMap.set(slug, {
        slug,
        name: slug,
        description: `projects/${slug}/`,
        repo: '',
        status: 'active',
        tags: [],
        updatedAt: new Date().toISOString(),
        docs: [],
      });
    }
    const proj = projectMap.get(slug);

    if (relPath === 'project.json') {
      projectJsonJobs.push({ proj, sha: item.sha });
      continue;
    }

    const lower = relPath.toLowerCase();
    const otherInfo = getOtherFormatInfo(relPath);
    const isHelperWidget = /(?:^|\/)_widgets\//i.test(relPath) || /\.widget\.html?$/i.test(relPath);
    if (isHelperWidget) continue;
    if (!lower.endsWith('.md') && !lower.endsWith('.html') && !lower.endsWith('.htm') && !otherInfo) continue;

    if (otherInfo) {
      const baseName = relPath.split('/').pop().slice(0, -otherInfo.ext.length);
      const dateFromName = baseName.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || '';
      proj.docs.push({
        id: `${slug}/${relPath}`,
        project: slug,
        relPath,
        url: `projects/${slug}/${relPath}`,
        sha: item.sha,
        size: item.size || 0,
        type: 'other',
        format: otherInfo.format,
        formatLabel: otherInfo.label,
        mime: otherInfo.mime,
        title: prettifyFilename(baseName),
        date: dateFromName,
        updatedAt: dateFromName || '',
        tags: [otherInfo.format],
        summary: `${otherInfo.label} 檔案（僅供下載）`,
        isIndex: false,
      });
      continue;
    }

    const type = lower.endsWith('.html') ? 'html' : 'md';
    const baseName = relPath.split('/').pop().replace(/\.(md|html)$/i, '');
    const dateFromName = baseName.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || '';
    const isIndex = lower === 'readme.md';

    proj.docs.push({
      id: `${slug}/${relPath}`,
      project: slug,
      relPath,
      url: `projects/${slug}/${relPath}`,
      sha: item.sha,
      size: item.size || 0,
      type,
      title: isIndex ? `${slug} — README` : prettifyFilename(baseName),
      date: dateFromName,
      updatedAt: dateFromName || '',
      tags: [],
      summary: '',
      readingMinutes: Math.max(1, Math.ceil((item.size || 600) / 1100)),
      isIndex,
    });
  }

  await Promise.all(
    projectJsonJobs.map(async ({ proj, sha }) => {
      try {
        const raw = await fetchOAuthFileText({ sha });
        applyProjectMeta(proj, JSON.parse(raw));
      } catch (_) {}
    })
  );

  const projects = Array.from(projectMap.values());
  const allDocs = projects.flatMap((p) => p.docs);
  const textDocs = allDocs.filter((d) => d.type === 'md' || d.type === 'html');
  const otherDocs = allDocs.filter((d) => d.type === 'other');

  const searchIndex = otherDocs.map((d) => ({
    id: d.id,
    project: d.project,
    type: 'other',
    title: d.title,
    content: `${d.relPath} ${d.formatLabel || ''} ${d.format || ''} ${d.project}`,
  }));

  if (textDocs.length <= 40) {
    const CONCURRENCY = 6;
    let cursor = 0;
    async function worker() {
      while (cursor < textDocs.length) {
        const doc = textDocs[cursor++];
        try {
          const text = await fetchOAuthFileText({ sha: doc.sha });
          enrichDocMetadataFromText(doc, text, searchIndex);
        } catch (_) {}
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, textDocs.length) }, worker));
  }

  for (const proj of projects) {
    proj.docs.sort((a, b) => {
      if (a.isIndex !== b.isIndex) return a.isIndex ? -1 : 1;
      const dCmp = (b.date || '').localeCompare(a.date || '');
      if (dCmp !== 0) return dCmp;
      return a.relPath.localeCompare(b.relPath);
    });
    proj.docCount = proj.docs.length;
    proj.mdCount = proj.docs.filter((d) => d.type === 'md').length;
    proj.htmlCount = proj.docs.filter((d) => d.type === 'html').length;
    proj.otherCount = proj.docs.filter((d) => d.type === 'other').length;
    const latestDocDate = proj.docs.map((d) => d.date || '').sort().reverse()[0];
    if (latestDocDate) proj.updatedAt = latestDocDate;
    if (proj.lastPush?.pushedAt && proj.lastPush.pushedAt > (proj.updatedAt || '')) {
      proj.updatedAt = proj.lastPush.pushedAt;
    }
  }

  projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || a.slug.localeCompare(b.slug));

  return {
    manifest: {
      version: '1.0.0',
      source: 'github-oauth-proxy',
      generatedAt: new Date().toISOString(),
      repoUrl: `https://github.com/${repo}`,
      defaultBranch: branch,
      commitSha,
      stats: {
        totalProjects: projects.length,
        totalDocs: projects.reduce((s, p) => s + p.docCount, 0),
        mdCount: projects.reduce((s, p) => s + p.mdCount, 0),
        htmlCount: projects.reduce((s, p) => s + p.htmlCount, 0),
        otherCount: projects.reduce((s, p) => s + p.otherCount, 0),
      },
      projects,
    },
    searchIndex,
  };
}

function isEmptyPlaceholder(s) {
  return /^(n\/a|none|null|undefined|-|—|無)$/i.test(s);
}

function normalizeOptionalString(val) {
  const s = typeof val === 'string' ? val.trim() : '';
  return s && !isEmptyPlaceholder(s) ? s : '';
}

function normalizeOptionalList(val) {
  const rawArr = Array.isArray(val)
    ? val
    : typeof val === 'string'
      ? val.split(/[,，\n]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const item of rawArr) {
    const s = typeof item === 'string' ? item.trim() : '';
    if (!s || isEmptyPlaceholder(s)) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

function applyProjectMeta(proj, meta) {
  if (!meta || typeof meta !== 'object') return;
  if (meta.name) proj.name = meta.name;
  if (meta.description) proj.description = meta.description;
  const repoVal = normalizeOptionalString(meta.repo || meta.remoteRepo);
  if (repoVal) proj.repo = repoVal;
  proj.publishSite = Array.isArray(meta.publishSite)
    ? normalizeOptionalList(meta.publishSite)
    : normalizeOptionalString(meta.publishSite || meta.site || meta.liveUrl);
  proj.deployPlatforms = normalizeOptionalList(meta.deployPlatforms || meta.deployPlatform);
  proj.techStack = normalizeOptionalList(meta.techStack || meta.stack);
  if (meta.status) proj.status = meta.status;
  if (Array.isArray(meta.tags)) proj.tags = meta.tags;
  proj.lastPush = normalizeLastPush(meta.lastPush);
}

function normalizeLastPush(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const normalized = {
    agent: String(raw.agent || '').trim(),
    environment: String(raw.environment || '').trim(),
    machine: String(raw.machine || '').trim(),
    workspace: String(raw.workspace || '').trim(),
    summary: String(raw.summary || '').trim(),
    pushedAt: String(raw.pushedAt || '').trim(),
  };
  if (!normalized.agent && !normalized.machine && !normalized.workspace && !normalized.summary) {
    return null;
  }
  return normalized;
}
