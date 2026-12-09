import {
  getRepoConfig,
  ghApiHeaders,
  jsonResponse,
  requireSession,
} from '../../../cf-lib/auth.js';

export async function onRequestGet({ request, env }) {
  const { session, error } = await requireSession(request, env);
  if (error) return error;

  const { repo, branch } = getRepoConfig(env);
  const url = new URL(request.url);
  const sha = (url.searchParams.get('sha') || '').trim();
  const reqPath = (url.searchParams.get('path') || '').trim();

  if (!sha && !reqPath) {
    return jsonResponse({ error: 'Missing sha or path parameter' }, 400);
  }

  let apiUrl = '';
  if (sha) {
    if (!/^[a-f0-9]{40}$/i.test(sha)) {
      return jsonResponse({ error: 'Invalid sha format' }, 400);
    }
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
    return jsonResponse({ error: `GitHub fetch failed (${ghRes.status})` }, ghRes.status);
  }

  const text = await ghRes.text();
  return new Response(text, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': sha ? 'private, max-age=3600' : 'no-store',
    },
  });
}
