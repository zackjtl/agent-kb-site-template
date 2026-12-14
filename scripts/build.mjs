#!/usr/bin/env node
/**
 * Vibe KB Static Site & Search Index Builder (Zero External Dependencies)
 * Scans projects/<slug>/ -> generates dist/ ready for GitHub Pages.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PROJECTS_DIR = path.join(ROOT, 'projects');
const CONSOLE_DIR = path.join(ROOT, 'console');
const DESIGN_DIR = path.join(ROOT, 'design-system');
const DIST_DIR = path.join(ROOT, 'dist');

const OTHER_FORMATS = {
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

const DEFAULT_REPO_URL = process.env.VIBE_KB_REPO_URL || detectGitHubRepoUrl() || 'https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>';
const DEFAULT_BRANCH = process.env.VIBE_KB_BRANCH || 'main';

function detectGitHubRepoUrl() {
  if (process.env.GITHUB_REPOSITORY) {
    return `https://github.com/${process.env.GITHUB_REPOSITORY}`;
  }
  try {
    const remote = execFileSync('git', ['config', '--get', 'remote.origin.url'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!remote) return null;
    if (remote.startsWith('git@github.com:')) {
      return `https://github.com/${remote.slice('git@github.com:'.length).replace(/\.git$/, '')}`;
    }
    if (remote.includes('github.com/')) {
      return remote.replace(/\.git$/, '');
    }
  } catch (_) {}
  return null;
}

function getGitUpdatedIso(absPath) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', absPath], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out) return out;
  } catch (_) {}
  try {
    return fs.statSync(absPath).mtime.toISOString();
  } catch (_) {
    return new Date().toISOString();
  }
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { meta: {}, body: raw };

  const meta = {};
  const lines = match[1].split(/\r?\n/);
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    let val = line.slice(idx + 1).trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      meta[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else {
      val = val.replace(/^['"]|['"]$/g, '');
      meta[key] = val;
    }
  }
  return { meta, body: raw.slice(match[0].length) };
}

function stripMarkdownToText(md) {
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

function extractFirstParagraph(md) {
  const lines = md.split(/\r?\n/);
  const buf = [];
  let inCode = false;
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (!t) {
      if (buf.length) break;
      continue;
    }
    if (t.startsWith('#') || t.startsWith('>') || t.startsWith('|') || t.startsWith('---')) {
      if (buf.length) break;
      continue;
    }
    buf.push(t);
    if (buf.join(' ').length > 160) break;
  }
  return stripMarkdownToText(buf.join(' ')).slice(0, 180);
}

function extractHtmlMeta(raw, fallbackTitle) {
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const getMeta = (name) => {
    const re = new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']*)["']`, 'i');
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+name=["']${name}["']`, 'i');
    return (raw.match(re)?.[1] || raw.match(re2)?.[1] || '').trim();
  };

  const cleanTag = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const prettyFallback =
    String(fallbackTitle || '')
      .replace(/^\d{4}-\d{2}-\d{2}[-_\s]*/, '')
      .trim() || fallbackTitle;
  const rawTitle = h1Match
    ? cleanTag(h1Match[1])
    : titleMatch
      ? cleanTag(titleMatch[1]).replace(/\s*[—–-]\s*Vibe KB$/i, '')
      : prettyFallback;
  const tags = getMeta('vibe-tags')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const bodyOnly = raw.replace(/<head[\s\S]*?<\/head>/gi, ' ');
  const plainText = bodyOnly
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

  const usesTheme = /vibe-theme\.css/i.test(raw);
  const usesTokens = /vibe-tokens\.css/i.test(raw);
  const layoutMeta = getMeta('vibe-layout').toLowerCase();
  const layout =
    layoutMeta === 'canvas' || layoutMeta === 'freeform' || layoutMeta === 'full' || !usesTheme
      ? 'canvas'
      : 'document';

  return {
    title: rawTitle || prettyFallback,
    description: getMeta('description') || plainText.slice(0, 170),
    date: getMeta('vibe-date') || '',
    tags,
    plainText,
    usesTheme,
    usesTokens,
    layout,
  };
}

function walkFiles(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      results.push({
        absPath: full,
        relPath: path.relative(baseDir, full).split(path.sep).join('/'),
      });
    }
  }
  return results;
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function fileHash(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 8);
}

function normalizeHtmlForDist(rawHtml, projectSlug, relPath, assetHashes = {}) {
  const depth = 2 + relPath.split('/').length - 1; // projects/<slug>/<relPath> -> at least ../../
  const rootPrefix = '../'.repeat(depth);
  let out = rawHtml;

  // Ensure vibe-kb-root and vibe-project meta tags exist for standalone navigation
  if (!/name=["']vibe-kb-root["']/i.test(out) && /<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `  <meta name="vibe-kb-root" content="${rootPrefix}" />\n</head>`);
  }
  if (!/name=["']vibe-project["']/i.test(out) && /<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `  <meta name="vibe-project" content="${projectSlug}" />\n</head>`);
  }
  if (assetHashes.tokensHash) {
    out = out.replace(
      /(href=["'][^"']*design-system\/vibe-tokens\.css)(?:\?[^"']*)?(["'])/gi,
      `$1?v=${assetHashes.tokensHash}$2`
    );
  }
  if (assetHashes.themeHash) {
    out = out.replace(
      /(href=["'][^"']*design-system\/vibe-theme\.css)(?:\?[^"']*)?(["'])/gi,
      `$1?v=${assetHashes.themeHash}$2`
    );
  }
  if (assetHashes.docJsHash) {
    out = out.replace(
      /(src=["'][^"']*design-system\/vibe-doc\.js)(?:\?[^"']*)?(["'])/gi,
      `$1?v=${assetHashes.docJsHash}$2`
    );
  }
  return out;
}

function extractOwnerRepo(repoUrl) {
  const m = String(repoUrl || '').match(/github\.com\/([^/]+\/[^/]+?)(?:\.git|\/)?$/);
  return m ? m[1] : '<YOUR_GITHUB_USERNAME>/<YOUR_KB_REPO>';
}

export function build({ checkOnly = false, privateShell = false, oauthMode = false } = {}) {
  const warnings = [];
  const projects = [];
  const searchIndex = [];
  const ownerRepo = extractOwnerRepo(DEFAULT_REPO_URL);
  const shellOnly = privateShell || oauthMode;
  let assetHashes = {};

  if (!checkOnly) {
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
    fs.mkdirSync(DIST_DIR, { recursive: true });
    copyDirRecursive(CONSOLE_DIR, DIST_DIR);
    copyDirRecursive(DESIGN_DIR, path.join(DIST_DIR, 'design-system'));
    fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '');

    // Content-hash cache busting so browsers/CDN never mix a new index.html with stale CSS/JS
    const tokensCssDist = path.join(DIST_DIR, 'design-system', 'vibe-tokens.css');
    const themeCssDist = path.join(DIST_DIR, 'design-system', 'vibe-theme.css');
    const docJsDist = path.join(DIST_DIR, 'design-system', 'vibe-doc.js');
    const providerJsDist = path.join(DIST_DIR, 'github-provider.js');
    const consoleJsDist = path.join(DIST_DIR, 'console.js');
    const consoleCssDist = path.join(DIST_DIR, 'console.css');
    const indexHtmlDist = path.join(DIST_DIR, 'index.html');

    const tokensHash = fs.existsSync(tokensCssDist) ? fileHash(tokensCssDist) : '';
    if (fs.existsSync(themeCssDist) && tokensHash) {
      const updatedTheme = fs
        .readFileSync(themeCssDist, 'utf8')
        .replace(/(['"])\.\/vibe-tokens\.css(?:\?[^'"]*)?\1/g, `$1./vibe-tokens.css?v=${tokensHash}$1`);
      fs.writeFileSync(themeCssDist, updatedTheme, 'utf8');
    }

    const themeHash = fileHash(themeCssDist);
    const docJsHash = fileHash(docJsDist);
    assetHashes = { tokensHash, themeHash, docJsHash };

    if (fs.existsSync(providerJsDist)) {
      let updatedProvider = fs.readFileSync(providerJsDist, 'utf8');
      if (tokensHash) {
        updatedProvider = updatedProvider.replace(
          /(['"])\.\/design-system\/vibe-tokens\.css(?:\?[^'"]*)?\1/g,
          `$1./design-system/vibe-tokens.css?v=${tokensHash}$1`
        );
      }
      updatedProvider = updatedProvider
        .replace(
          /(['"])\.\/design-system\/vibe-theme\.css(?:\?[^'"]*)?\1/g,
          `$1./design-system/vibe-theme.css?v=${themeHash}$1`
        )
        .replace(
          /(['"])\.\/design-system\/vibe-doc\.js(?:\?[^'"]*)?\1/g,
          `$1./design-system/vibe-doc.js?v=${docJsHash}$1`
        );
      fs.writeFileSync(providerJsDist, updatedProvider, 'utf8');
    }
    const providerJsHash = fs.existsSync(providerJsDist) ? fileHash(providerJsDist) : '';

    if (fs.existsSync(consoleJsDist) && providerJsHash) {
      const updatedConsoleJs = fs
        .readFileSync(consoleJsDist, 'utf8')
        .replace(/(['"])\.\/github-provider\.js(?:\?[^'"]*)?\1/g, `$1./github-provider.js?v=${providerJsHash}$1`);
      fs.writeFileSync(consoleJsDist, updatedConsoleJs, 'utf8');
    }
    const consoleJsHash = fs.existsSync(consoleJsDist) ? fileHash(consoleJsDist) : '';
    const consoleCssHash = fs.existsSync(consoleCssDist) ? fileHash(consoleCssDist) : '';

    if (fs.existsSync(indexHtmlDist)) {
      let updatedIndex = fs.readFileSync(indexHtmlDist, 'utf8');
      updatedIndex = updatedIndex
        .replace('./design-system/vibe-theme.css', `./design-system/vibe-theme.css?v=${themeHash}`)
        .replace('./console.css', `./console.css?v=${consoleCssHash}`)
        .replace('./console.js', `./console.js?v=${consoleJsHash}`);
      fs.writeFileSync(indexHtmlDist, updatedIndex, 'utf8');
    }

    // Cloudflare Workers Static Assets _headers: always revalidate entrypoint HTML & config
    const headersContent = [
      '/',
      '  Cache-Control: no-cache, must-revalidate',
      '',
      '/index.html',
      '  Cache-Control: no-cache, must-revalidate',
      '',
      '/app-config.json',
      '  Cache-Control: no-cache, must-revalidate',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(DIST_DIR, '_headers'), headersContent, 'utf8');

    const appConfig = {
      mode: oauthMode ? 'oauth-proxy' : privateShell ? 'private-github' : 'local-static',
      repo: ownerRepo,
      repoUrl: DEFAULT_REPO_URL,
      defaultBranch: DEFAULT_BRANCH,
    };
    fs.writeFileSync(path.join(DIST_DIR, 'app-config.json'), JSON.stringify(appConfig, null, 2), 'utf8');
  }

  // In --private-shell / --oauth mode, skip copying ANY project files, manifest, or search index into dist/
  const writeProjectContent = !checkOnly && !shellOnly;

  if (fs.existsSync(PROJECTS_DIR)) {
    const entries = fs
      .readdirSync(PROJECTS_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_'))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const dirEntry of entries) {
      const slug = dirEntry.name;
      const projAbs = path.join(PROJECTS_DIR, slug);

      let projMeta = {};
      const projJsonPath = path.join(projAbs, 'project.json');
      if (fs.existsSync(projJsonPath)) {
        try {
          projMeta = JSON.parse(fs.readFileSync(projJsonPath, 'utf8'));
        } catch (err) {
          warnings.push(`Invalid JSON in projects/${slug}/project.json: ${err.message}`);
        }
      }

      const files = walkFiles(projAbs);
      const docs = [];
      let inferredDesc = '';
      let latestUpdated = '';

      for (const file of files) {
        const ext = path.extname(file.relPath).toLowerCase();
        const distFileAbs = path.join(DIST_DIR, 'projects', slug, file.relPath);

        if (writeProjectContent && file.relPath !== 'project.json') {
          fs.mkdirSync(path.dirname(distFileAbs), { recursive: true });
        }

        if (ext === '.md') {
          const raw = fs.readFileSync(file.absPath, 'utf8');
          if (writeProjectContent) fs.writeFileSync(distFileAbs, raw, 'utf8');

          const { meta, body } = parseFrontmatter(raw);
          const h1 = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
          const baseName = path.basename(file.relPath, ext);
          const dateFromName = baseName.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || '';
          const updatedAt = getGitUpdatedIso(file.absPath);
          const date = meta.date || dateFromName || updatedAt.slice(0, 10);
          const title = meta.title || h1 || baseName;
          const summary = meta.summary || meta.description || extractFirstParagraph(body);
          const tags = Array.isArray(meta.tags)
            ? meta.tags
            : typeof meta.tags === 'string'
              ? meta.tags.split(',').map((s) => s.trim()).filter(Boolean)
              : [];
          const plain = stripMarkdownToText(body);
          const wordCount = plain.length;
          const readingMinutes = Math.max(1, Math.ceil(wordCount / 550));
          const isIndex = file.relPath.toLowerCase() === 'readme.md';

          if (isIndex && !inferredDesc && summary) {
            inferredDesc = summary;
          }
          if (updatedAt > latestUpdated) latestUpdated = updatedAt;

          const id = `${slug}/${file.relPath}`;
          docs.push({
            id,
            project: slug,
            relPath: file.relPath,
            url: `projects/${slug}/${file.relPath}`,
            type: 'md',
            title,
            date,
            updatedAt,
            tags,
            summary,
            readingMinutes,
            isIndex,
          });

          searchIndex.push({
            id,
            project: slug,
            type: 'md',
            title,
            content: plain.slice(0, 14000),
          });
        } else if (ext === '.html' || ext === '.htm') {
          const isHelperWidget =
            /(?:^|\/)_widgets\//i.test(file.relPath) || /\.widget\.html?$/i.test(file.relPath);
          if (isHelperWidget) {
            if (writeProjectContent) {
              const rawWidget = fs.readFileSync(file.absPath, 'utf8');
              fs.writeFileSync(distFileAbs, normalizeHtmlForDist(rawWidget, slug, file.relPath, assetHashes), 'utf8');
            }
            continue;
          }

          const raw = fs.readFileSync(file.absPath, 'utf8');
          const htmlInfo = extractHtmlMeta(raw, path.basename(file.relPath, ext));

          if (writeProjectContent) {
            const normalized = normalizeHtmlForDist(raw, slug, file.relPath, assetHashes);
            fs.writeFileSync(distFileAbs, normalized, 'utf8');
          }

          const updatedAt = getGitUpdatedIso(file.absPath);
          const dateFromName = path.basename(file.relPath, ext).match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || '';
          const date = htmlInfo.date || dateFromName || updatedAt.slice(0, 10);
          if (updatedAt > latestUpdated) latestUpdated = updatedAt;

          const id = `${slug}/${file.relPath}`;
          docs.push({
            id,
            project: slug,
            relPath: file.relPath,
            url: `projects/${slug}/${file.relPath}`,
            type: 'html',
            layout: htmlInfo.layout,
            title: htmlInfo.title,
            date,
            updatedAt,
            tags: htmlInfo.tags,
            summary: htmlInfo.description,
            readingMinutes: Math.max(1, Math.ceil(htmlInfo.plainText.length / 550)),
            isIndex: false,
          });

          searchIndex.push({
            id,
            project: slug,
            type: 'html',
            title: htmlInfo.title,
            content: htmlInfo.plainText.slice(0, 14000),
          });
        } else if (OTHER_FORMATS[ext]) {
          const info = OTHER_FORMATS[ext];
          if (writeProjectContent) {
            fs.copyFileSync(file.absPath, distFileAbs);
          }

          const stat = fs.statSync(file.absPath);
          const baseName = path.basename(file.relPath, ext);
          const dateFromName = baseName.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || '';
          const updatedAt = getGitUpdatedIso(file.absPath);
          const date = dateFromName || updatedAt.slice(0, 10);
          const title = baseName.replace(/^\d{4}-\d{2}-\d{2}[-_\s]*/, '') || baseName;
          if (updatedAt > latestUpdated) latestUpdated = updatedAt;

          const id = `${slug}/${file.relPath}`;
          docs.push({
            id,
            project: slug,
            relPath: file.relPath,
            url: `projects/${slug}/${file.relPath}`,
            type: 'other',
            format: info.format,
            formatLabel: info.label,
            mime: info.mime,
            size: stat.size,
            title,
            date,
            updatedAt,
            tags: [info.format],
            summary: `${info.label} 檔案（僅供下載）`,
            isIndex: false,
          });

          searchIndex.push({
            id,
            project: slug,
            type: 'other',
            title,
            content: `${file.relPath} ${info.label} ${info.format} ${slug}`,
          });
        } else if (writeProjectContent && file.relPath !== 'project.json') {
          // Copy companion assets (images, diagrams, json, etc.)
          fs.copyFileSync(file.absPath, distFileAbs);
        }
      }

      // Sort docs: README.md first, then newest date/updatedAt first
      docs.sort((a, b) => {
        if (a.isIndex !== b.isIndex) return a.isIndex ? -1 : 1;
        const dCmp = (b.date || '').localeCompare(a.date || '');
        if (dCmp !== 0) return dCmp;
        return a.relPath.localeCompare(b.relPath);
      });

      const mdCount = docs.filter((d) => d.type === 'md').length;
      const htmlCount = docs.filter((d) => d.type === 'html').length;
      const otherCount = docs.filter((d) => d.type === 'other').length;

      const isEmptyPlaceholder = (s) => /^(n\/a|none|null|undefined|-|—|無)$/i.test(s);
      const normalizeOptStr = (v) => {
        const s = typeof v === 'string' ? v.trim() : '';
        return s && !isEmptyPlaceholder(s) ? s : '';
      };
      const normalizeOptList = (v) => {
        const rawArr = Array.isArray(v)
          ? v
          : typeof v === 'string'
            ? v.split(/[,，\n]+/)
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
      };

      const rawPush = projMeta.lastPush && typeof projMeta.lastPush === 'object' ? projMeta.lastPush : null;
      const lastPush = rawPush
        ? {
            agent: String(rawPush.agent || '').trim(),
            environment: String(rawPush.environment || '').trim(),
            machine: String(rawPush.machine || '').trim(),
            workspace: String(rawPush.workspace || '').trim(),
            summary: String(rawPush.summary || '').trim(),
            pushedAt: String(rawPush.pushedAt || '').trim(),
          }
        : null;

      if (lastPush?.pushedAt && lastPush.pushedAt > latestUpdated) {
        latestUpdated = lastPush.pushedAt;
      }

      const repoVal = normalizeOptStr(projMeta.repo || projMeta.remoteRepo);
      const publishSiteVal = Array.isArray(projMeta.publishSite)
        ? normalizeOptList(projMeta.publishSite)
        : normalizeOptStr(projMeta.publishSite || projMeta.site || projMeta.liveUrl);
      const deployPlatforms = normalizeOptList(projMeta.deployPlatforms || projMeta.deployPlatform);
      const techStack = normalizeOptList(projMeta.techStack || projMeta.stack);

      projects.push({
        slug,
        name: projMeta.name || slug,
        description: projMeta.description || inferredDesc || `Project notes in projects/${slug}/`,
        repo: repoVal,
        publishSite: publishSiteVal,
        deployPlatforms,
        techStack,
        status: projMeta.status || 'active',
        tags: Array.isArray(projMeta.tags) ? projMeta.tags : [],
        lastPush,
        updatedAt: latestUpdated || new Date().toISOString(),
        docCount: docs.length,
        mdCount,
        htmlCount,
        otherCount,
        docs,
      });
    }
  }

  // Sort projects by most recently updated
  projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  const stats = {
    totalProjects: projects.length,
    totalDocs: projects.reduce((sum, p) => sum + p.docCount, 0),
    mdCount: projects.reduce((sum, p) => sum + p.mdCount, 0),
    htmlCount: projects.reduce((sum, p) => sum + p.htmlCount, 0),
    otherCount: projects.reduce((sum, p) => sum + p.otherCount, 0),
  };

  const manifest = {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    repoUrl: DEFAULT_REPO_URL,
    defaultBranch: DEFAULT_BRANCH,
    stats,
    projects,
  };

  if (writeProjectContent) {
    fs.writeFileSync(path.join(DIST_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.writeFileSync(path.join(DIST_DIR, 'search-index.json'), JSON.stringify(searchIndex), 'utf8');
  }

  return { manifest, warnings };
}

// CLI execution
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const checkOnly = process.argv.includes('--check');
  const privateShell = process.argv.includes('--private-shell');
  const oauthMode = process.argv.includes('--oauth');
  const t0 = Date.now();
  const { manifest, warnings } = build({ checkOnly, privateShell, oauthMode });
  const ms = Date.now() - t0;

  const modeLabel = checkOnly
    ? 'Check'
    : oauthMode
      ? 'OAuth-Proxy Build (zero content leaked)'
      : privateShell
        ? 'Private-Shell Build (zero content leaked)'
        : 'Build';
  console.log(
    `[vibe-kb] ${modeLabel} complete in ${ms}ms — ` +
      `${manifest.stats.totalProjects} projects, ${manifest.stats.mdCount} MD, ${manifest.stats.htmlCount} HTML, ${manifest.stats.otherCount} Others validated`
  );
  if (warnings.length) {
    console.warn(`[vibe-kb] Warnings (${warnings.length}):`);
    warnings.forEach((w) => console.warn(`  - ${w}`));
  }
}
