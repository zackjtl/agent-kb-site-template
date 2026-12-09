import {
  SESSION_COOKIE,
  buildCookie,
  isHttpsRequest,
  jsonResponse,
} from '../../../cf-lib/auth.js';

export async function onRequestPost({ request }) {
  const secure = isHttpsRequest(request);
  return jsonResponse(
    { ok: true },
    200,
    { 'Set-Cookie': buildCookie(SESSION_COOKIE, '', { maxAge: 0, secure }) }
  );
}
