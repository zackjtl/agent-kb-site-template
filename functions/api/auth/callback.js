import {
  SESSION_COOKIE,
  STATE_COOKIE,
  buildCookie,
  createSessionPayload,
  encryptSession,
  getRepoConfig,
  getSessionCookieTTL,
  ghApiHeaders,
  isHttpsRequest,
  parseCookies,
} from '../../../cf-lib/auth.js';

function redirectWithError(origin, code) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${origin}/?auth_error=${encodeURIComponent(code)}`,
      'Cache-Control': 'no-store',
    },
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origin = url.origin;
  const secure = isHttpsRequest(request);

  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.SESSION_SECRET) {
    return redirectWithError(origin, 'server_misconfigured');
  }

  const errorParam = url.searchParams.get('error');
  if (errorParam) {
    return redirectWithError(origin, errorParam);
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookies = parseCookies(request);
  const expectedState = cookies[STATE_COOKIE];

  if (!code || !state || !expectedState || state !== expectedState) {
    return redirectWithError(origin, 'invalid_state');
  }

  // Exchange code for GitHub OAuth access_token
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'vibe-kb-console',
    },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${origin}/api/auth/callback`,
    }),
  });

  if (!tokenRes.ok) {
    return redirectWithError(origin, 'token_exchange_failed');
  }

  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    return redirectWithError(origin, tokenData.error || 'missing_access_token');
  }

  // Fetch authenticated GitHub user and strictly enforce ALLOWED_GITHUB_USER whitelist
  const userRes = await fetch('https://api.github.com/user', {
    headers: ghApiHeaders(tokenData.access_token),
  });
  if (!userRes.ok) {
    return redirectWithError(origin, 'user_fetch_failed');
  }
  const user = await userRes.json();
  const { allowedUser } = getRepoConfig(env);

  if (allowedUser && String(user.login || '').toLowerCase() !== allowedUser) {
    return redirectWithError(origin, 'unauthorized_user');
  }

  const payload = createSessionPayload({ accessToken: tokenData.access_token, user });
  const sealed = await encryptSession(payload, env.SESSION_SECRET);

  const headers = new Headers();
  headers.set('Location', `${origin}/`);
  headers.set('Cache-Control', 'no-store');
  headers.append('Set-Cookie', buildCookie(SESSION_COOKIE, sealed, { maxAge: getSessionCookieTTL(), secure }));
  headers.append('Set-Cookie', buildCookie(STATE_COOKIE, '', { maxAge: 0, secure }));

  return new Response(null, { status: 302, headers });
}
