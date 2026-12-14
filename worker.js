/**
 * Vibe KB — Cloudflare Worker + Static Assets Entrypoint
 * Routes /api/* to the GitHub OAuth & Private Repo Proxy handlers,
 * and serves the zero-leak Console shell from env.ASSETS (./dist).
 */

import { onRequestGet as authLogin } from './functions/api/auth/login.js';
import { onRequestGet as authCallback } from './functions/api/auth/callback.js';
import { onRequestPost as authLogout } from './functions/api/auth/logout.js';
import { onRequestGet as authMe } from './functions/api/auth/me.js';
import { onRequestGet as kbTree } from './functions/api/kb/tree.js';
import { onRequestGet as kbFile } from './functions/api/kb/file.js';
import { onRequestGet as kbDownload } from './functions/api/kb/download.js';
import { onRequestGet as kbAsset } from './functions/api/kb/asset.js';
import { onRequestPut as kbSavePut, onRequestPost as kbSavePost } from './functions/api/kb/save.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();
    const context = { request, env, ctx };

    if (pathname === '/api/auth/login' && method === 'GET') {
      return authLogin(context);
    }
    if (pathname === '/api/auth/callback' && method === 'GET') {
      return authCallback(context);
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      return authLogout(context);
    }
    if (pathname === '/api/auth/me' && method === 'GET') {
      return authMe(context);
    }
    if (pathname === '/api/kb/tree' && method === 'GET') {
      return kbTree(context);
    }
    if (pathname === '/api/kb/file' && method === 'GET') {
      return kbFile(context);
    }
    if (pathname === '/api/kb/download' && method === 'GET') {
      return kbDownload(context);
    }
    if (pathname === '/api/kb/asset' && method === 'GET') {
      return kbAsset(context);
    }
    if (pathname === '/api/kb/save' && method === 'PUT') {
      return kbSavePut(context);
    }
    if (pathname === '/api/kb/save' && method === 'POST') {
      return kbSavePost(context);
    }

    if (pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Not Found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    // Serve static zero-leak Console shell from ./dist via Workers Static Assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Assets binding missing', { status: 500 });
  },
};
