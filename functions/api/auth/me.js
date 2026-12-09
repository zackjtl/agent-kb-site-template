import {
  SESSION_COOKIE,
  decryptSession,
  getRepoConfig,
  jsonResponse,
  parseCookies,
} from '../../../cf-lib/auth.js';

export async function onRequestGet({ request, env }) {
  const { repo, branch, allowedUser } = getRepoConfig(env);
  if (!env.SESSION_SECRET) {
    return jsonResponse({ authenticated: false, error: 'server_misconfigured', repo, branch }, 200);
  }

  const cookies = parseCookies(request);
  const raw = cookies[SESSION_COOKIE];
  if (!raw) {
    return jsonResponse({ authenticated: false, repo, branch }, 200);
  }

  const session = await decryptSession(raw, env.SESSION_SECRET);
  if (!session || !session.user?.login) {
    return jsonResponse({ authenticated: false, repo, branch }, 200);
  }

  if (allowedUser && session.user.login.toLowerCase() !== allowedUser) {
    return jsonResponse({ authenticated: false, error: 'unauthorized_user', repo, branch }, 200);
  }

  return jsonResponse({
    authenticated: true,
    user: session.user,
    repo,
    branch,
  });
}
