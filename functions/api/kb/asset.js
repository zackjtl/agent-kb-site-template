import {
  getRepoConfig,
  ghApiHeaders,
  jsonResponse,
  requireSession,
} from '../../../cf-lib/auth.js';

const ASSET_MIMES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.pdf': 'application/pdf',
};

function inferAssetMime(filePath) {
  const lower = String(filePath || '').toLowerCase();
  for (const [ext, mime] of Object.entries(ASSET_MIMES)) {
    if (lower.endsWith(ext)) return mime;
  }
  return 'application/octet-stream';
}

function isSafeProjectPath(p) {
  if (!p || typeof p !== 'string') return false;
  if (!p.startsWith('projects/')) return false;
  if (p.includes('..') || p.includes('\\') || p.includes('\0')) return false;
  const parts = p.split('/');
  if (parts.length < 3) return false;
  if (parts.some((seg) => !seg || seg === '.' || seg === '..')) return false;
  return true;
}

async function fetchLargeAssetViaBlob({ repo, branch, reqPath, token }) {
  const slashIdx = reqPath.lastIndexOf('/');
  const parentDir = reqPath.slice(0, slashIdx);
  const fileName = reqPath.slice(slashIdx + 1);
  const encodedDir = parentDir.split('/').map(encodeURIComponent).join('/');
  const dirRes = await fetch(
    `https://api.github.com/repos/${repo}/contents/${encodedDir}?ref=${encodeURIComponent(branch)}`,
    { headers: ghApiHeaders(token) }
  );
  if (!dirRes.ok) return null;
  const entries = await dirRes.json();
  if (!Array.isArray(entries)) return null;
  const match = entries.find((e) => e && e.type === 'file' && e.name === fileName && e.sha);
  if (!match) return null;

  const blobRes = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${match.sha}`, {
    headers: ghApiHeaders(token, 'application/vnd.github.raw+json'),
  });
  return blobRes.ok ? blobRes : null;
}

export async function onRequestGet({ request, env }) {
  const { session, error } = await requireSession(request, env);
  if (error) return error;

  const { repo, branch } = getRepoConfig(env);
  const url = new URL(request.url);
  const sha = (url.searchParams.get('sha') || '').trim();
  const reqPath = (url.searchParams.get('path') || '').trim().replace(/^\/+/, '');

  if (!sha && !reqPath) {
    return jsonResponse({ error: 'Missing path or sha parameter' }, 400);
  }

  let ghRes;
  if (sha) {
    if (!/^[a-f0-9]{40}$/i.test(sha)) {
      return jsonResponse({ error: 'Invalid sha format' }, 400);
    }
    ghRes = await fetch(`https://api.github.com/repos/${repo}/git/blobs/${sha}`, {
      headers: ghApiHeaders(session.token, 'application/vnd.github.raw+json'),
    });
  } else {
    if (!isSafeProjectPath(reqPath)) {
      return jsonResponse({ error: 'Invalid asset path' }, 400);
    }
    const encoded = reqPath.split('/').map(encodeURIComponent).join('/');
    ghRes = await fetch(
      `https://api.github.com/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`,
      { headers: ghApiHeaders(session.token, 'application/vnd.github.raw+json') }
    );

    // GitHub Contents API raw fetch is capped at 1 MB; transparently fall back to Git Blobs API (up to 100 MB)
    if (ghRes.status === 403) {
      const largeRes = await fetchLargeAssetViaBlob({
        repo,
        branch,
        reqPath,
        token: session.token,
      });
      if (largeRes) ghRes = largeRes;
    }
  }

  if (!ghRes.ok) {
    return jsonResponse({ error: `Asset fetch failed (${ghRes.status})` }, ghRes.status);
  }

  const headers = new Headers();
  headers.set('Content-Type', inferAssetMime(reqPath));
  headers.set('Cache-Control', sha ? 'private, max-age=3600' : 'private, max-age=300');
  headers.set('X-Content-Type-Options', 'nosniff');
  const contentLength = ghRes.headers.get('Content-Length');
  if (contentLength) headers.set('Content-Length', contentLength);

  return new Response(ghRes.body, { status: 200, headers });
}
