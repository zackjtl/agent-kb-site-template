/**
 * Vibe KB — Cloudflare Pages OAuth & Encrypted Session Helpers
 * Zero external dependencies (pure Web Crypto API + Fetch).
 * Stores GitHub OAuth access_token inside an AES-256-GCM encrypted HttpOnly cookie.
 */

export const SESSION_COOKIE = 'vibe_kb_session';
export const STATE_COOKIE = 'vibe_kb_oauth_state';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days

export function getRepoConfig(env) {
  return {
    repo: (env.GITHUB_REPO || '').trim(),
    branch: (env.GITHUB_BRANCH || 'main').trim(),
    allowedUser: (env.ALLOWED_GITHUB_USER || '').trim().toLowerCase(),
  };
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    map[k] = decodeURIComponent(v);
  }
  return map;
}

export function buildCookie(name, value, { maxAge, secure = true, httpOnly = true, sameSite = 'Lax', path = '/' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (typeof maxAge === 'number') parts.push(`Max-Age=${maxAge}`);
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function isHttpsRequest(request) {
  try {
    return new URL(request.url).protocol === 'https:';
  } catch (_) {
    return true;
  }
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(secret) {
  if (!secret || secret.length < 16) {
    throw new Error('SESSION_SECRET environment variable must be set (at least 16 chars).');
  }
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSession(payloadObj, secret) {
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payloadObj));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const cipherBytes = new Uint8Array(cipherBuf);
  const combined = new Uint8Array(iv.length + cipherBytes.length);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.length);
  return bytesToBase64Url(combined);
}

export async function decryptSession(tokenStr, secret) {
  try {
    const combined = base64UrlToBytes(tokenStr);
    if (combined.length < 28) return null;
    const iv = combined.slice(0, 12);
    const cipherBytes = combined.slice(12);
    const key = await deriveAesKey(secret);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

export function createSessionPayload({ accessToken, user }) {
  return {
    token: accessToken,
    user: {
      login: user.login,
      name: user.name || user.login,
      avatarUrl: user.avatar_url || '',
    },
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_SECONDS * 1000,
  };
}

export function getSessionCookieTTL() {
  return SESSION_TTL_SECONDS;
}

export async function requireSession(request, env) {
  if (!env.SESSION_SECRET) {
    return { error: jsonResponse({ error: 'Server missing SESSION_SECRET env var.' }, 500) };
  }
  const cookies = parseCookies(request);
  const raw = cookies[SESSION_COOKIE];
  if (!raw) {
    return { error: jsonResponse({ error: 'Unauthorized' }, 401) };
  }
  const session = await decryptSession(raw, env.SESSION_SECRET);
  if (!session || !session.token || !session.user?.login) {
    return { error: jsonResponse({ error: 'Session invalid or expired' }, 401) };
  }

  const { allowedUser } = getRepoConfig(env);
  if (allowedUser && session.user.login.toLowerCase() !== allowedUser) {
    return { error: jsonResponse({ error: 'Forbidden: GitHub account not allowed' }, 403) };
  }

  return { session };
}

export function ghApiHeaders(accessToken, accept = 'application/vnd.github+json') {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: accept,
    'User-Agent': 'vibe-kb-console',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

export function randomStateToken() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(24)));
}
