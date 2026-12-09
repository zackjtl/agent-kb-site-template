import {
  getRepoConfig,
  ghApiHeaders,
  jsonResponse,
  requireSession,
} from '../../../cf-lib/auth.js';

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function handleSave({ request, env }) {
  const { session, error } = await requireSession(request, env);
  if (error) return error;

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const slug = String(body.slug || '').trim().replace(/[\\/:*?"<>|]/g, '');
  const relPath = String(body.relPath || '').trim().replace(/^\/+/, '');
  const content = body.content;
  const commitMessage = String(body.commitMessage || '').trim() || `docs(${slug}): update ${relPath}`;

  if (!slug || !relPath || typeof content !== 'string') {
    return jsonResponse({ error: 'Missing slug, relPath, or content' }, 400);
  }
  if (!relPath.toLowerCase().endsWith('.md') || relPath.includes('..') || slug.includes('..')) {
    return jsonResponse({ error: 'Only safe .md paths under projects/<slug>/ can be saved.' }, 400);
  }

  const { repo, branch } = getRepoConfig(env);
  const repoPath = `projects/${slug}/${relPath}`;
  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const apiBase = `https://api.github.com/repos/${repo}/contents/${encodedPath}`;
  const headers = ghApiHeaders(session.token);

  // Fetch current SHA if file exists
  let existingSha = null;
  const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers });
  if (getRes.ok) {
    const existing = await getRes.json();
    existingSha = existing.sha;
  } else if (getRes.status !== 404) {
    const err = await getRes.json().catch(() => ({}));
    return jsonResponse({ error: `無法檢查遠端檔案: ${err.message || getRes.statusText}` }, getRes.status);
  }

  const payload = {
    message: commitMessage,
    content: utf8ToBase64(content),
    branch,
  };
  if (existingSha) payload.sha = existingSha;

  const putRes = await fetch(apiBase, {
    method: 'PUT',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!putRes.ok) {
    const err = await putRes.json().catch(() => ({}));
    return jsonResponse({ error: `GitHub Commit 失敗: ${err.message || putRes.statusText}` }, putRes.status);
  }

  const result = await putRes.json();
  return jsonResponse({
    ok: true,
    commitUrl: result.commit?.html_url || '',
    sha: result.content?.sha || '',
    path: repoPath,
  });
}

export const onRequestPut = handleSave;
export const onRequestPost = handleSave;
