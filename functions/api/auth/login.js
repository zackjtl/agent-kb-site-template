import {
  STATE_COOKIE,
  buildCookie,
  isHttpsRequest,
  jsonResponse,
  randomStateToken,
} from '../../../cf-lib/auth.js';

export async function onRequestGet({ request, env }) {
  if (!env.GITHUB_CLIENT_ID) {
    return jsonResponse({ error: 'Missing GITHUB_CLIENT_ID environment variable.' }, 500);
  }

  const url = new URL(request.url);
  const state = randomStateToken();
  const redirectUri = `${url.origin}/api/auth/callback`;

  const authUrl = new URL('https://github.com/login/oauth/authorize');
  authUrl.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'repo');
  authUrl.searchParams.set('state', state);

  const secure = isHttpsRequest(request);
  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      'Set-Cookie': buildCookie(STATE_COOKIE, state, { maxAge: 600, secure }),
      'Cache-Control': 'no-store',
    },
  });
}
