import {
  getRepoConfig,
  ghApiHeaders,
  jsonResponse,
  requireSession,
} from '../../../cf-lib/auth.js';

const SAFE_MIMES = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function inferMime(filename) {
  const lower = String(filename || '').toLowerCase();
  for (const [ext, mime] of Object.entries(SAFE_MIMES)) {
    if (lower.endsWith(ext)) return mime;
  }
  return 'application/octet-stream';
}

export async function onRequestGet({ request, env }) {
  const { session, error } = await requireSession(request, env);
  if (error) return error;

  const { repo, branch } = getRepoConfig(env);
  const url = new URL(request.url);
  const sha = (url.searchParams.get('sha') || '').trim();
  const reqPath = (url.searchParams.get('path') || '').trim();
  const rawFilename = (url.searchParams.get('filename') || reqPath.split('/').pop() || 'download').trim();
  const filename = rawFilename.replace(/[\r\n"\\/]/g, '_');

  if (!sha && !reqPath) {
    return jsonResponse({ error: 'Missing sha or path parameter' }, 400);
  }

  let apiUrl = '';
  if (sha) {
    if (!/^[a-f0-9]{40}$/i.test(sha)) {
      return jsonResponse({ error: 'Invalid sha format' }, 400);
    }
    // Git Blobs API with raw media type streams binary files up to 100 MB directly
    apiUrl = `https://api.github.com/repos/${repo}/git/blobs/${sha}`;
  } else {
    if (!reqPath.startsWith('projects/') || reqPath.includes('..')) {
      return jsonResponse({ error: 'Invalid path' }, 400);
    }
    const encoded = reqPath.split('/').map(encodeURIComponent).join('/');
    apiUrl = `https://api.github.com/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`;
  }

  const ghRes = await fetch(apiUrl, {
    headers: ghApiHeaders(session.token, 'application/vnd.github.raw+json'),
  });

  if (!ghRes.ok) {
    return jsonResponse({ error: `GitHub download failed (${ghRes.status})` }, ghRes.status);
  }

  const headers = new Headers();
  headers.set('Content-Type', inferMime(filename));
  headers.set(
    'Content-Disposition',
    `attachment; filename="${filename.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  headers.set('Cache-Control', 'private, no-store');
  const contentLength = ghRes.headers.get('Content-Length');
  if (contentLength) headers.set('Content-Length', contentLength);

  // Stream raw bytes directly without buffering into Worker memory
  return new Response(ghRes.body, { status: 200, headers });
}
