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
  const headers = ghApiHeaders(session.token);

  const refRes = await fetch(
    `https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
    { headers }
  );
  if (!refRes.ok) {
    const err = await refRes.json().catch(() => ({}));
    return jsonResponse(
      { error: `無法讀取分支 ${branch}: ${err.message || refRes.statusText}` },
      refRes.status
    );
  }
  const refData = await refRes.json();
  const commitSha = refData.object?.sha;

  const treeRes = await fetch(
    `https://api.github.com/repos/${repo}/git/trees/${commitSha}?recursive=1`,
    { headers }
  );
  if (!treeRes.ok) {
    const err = await treeRes.json().catch(() => ({}));
    return jsonResponse(
      { error: `無法讀取倉庫目錄樹: ${err.message || treeRes.statusText}` },
      treeRes.status
    );
  }
  const treeData = await treeRes.json();
  const items = (Array.isArray(treeData.tree) ? treeData.tree : [])
    .filter((item) => item.type === 'blob' && item.path.startsWith('projects/'))
    .map((item) => ({
      path: item.path,
      sha: item.sha,
      size: item.size || 0,
    }));

  return jsonResponse({
    repo,
    branch,
    commitSha,
    items,
  });
}
