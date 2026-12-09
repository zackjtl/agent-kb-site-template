#!/usr/bin/env node
/**
 * Agent Knowledge Base Site Template — One-Command Initializer (Zero External Dependencies)
 * Replaces <YOUR_GITHUB_USERNAME> and <YOUR_KB_REPO> across config, skills, and console files,
 * and prints a freshly generated SESSION_SECRET for Cloudflare Workers OAuth.
 *
 * Usage:
 *   npm run init
 *   node scripts/init.mjs --owner <github-user> --repo <kb-repo-name> [--worker <worker-name>]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const TARGET_FILES = [
  'wrangler.toml',
  'AGENTS.md',
  'CLAUDE.md',
  '.cursor/rules/vibe-kb.mdc',
  'skills/vibe-kb/SKILL.md',
  'console/index.html',
  'console/console.js',
  'console/editor.js',
  'scripts/build.mjs',
  'projects/_template/project.json',
];

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--owner' || a === '-u') && argv[i + 1]) out.owner = argv[++i];
    else if ((a === '--repo' || a === '-r') && argv[i + 1]) out.repo = argv[++i];
    else if ((a === '--worker' || a === '-w') && argv[i + 1]) out.worker = argv[++i];
  }
  return out;
}

function detectGitOrigin() {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const m = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/);
    if (m) return { owner: m[1], repo: m[2] };
  } catch (_) {}
  return { owner: '', repo: '' };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const detected = detectGitOrigin();

  let owner = (args.owner || '').trim();
  let repo = (args.repo || '').trim();
  let workerName = (args.worker || '').trim();

  if (!owner || !repo) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const defOwner = owner || detected.owner || 'your-username';
      const defRepo = repo || detected.repo || 'my-agent-kb';
      const ansOwner = (await rl.question(`GitHub Username [${defOwner}]: `)).trim();
      const ansRepo = (await rl.question(`Knowledge Base Repo Name [${defRepo}]: `)).trim();
      owner = ansOwner || defOwner;
      repo = ansRepo || defRepo;

      const defWorker = workerName || repo.toLowerCase().replace(/[^a-z0-9-]/g, '-');
      const ansWorker = (await rl.question(`Cloudflare Worker Name [${defWorker}]: `)).trim();
      workerName = ansWorker || defWorker;
    } finally {
      rl.close();
    }
  } else if (!workerName) {
    workerName = repo.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  }

  let updatedCount = 0;
  for (const rel of TARGET_FILES) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    const before = fs.readFileSync(abs, 'utf8');
    let after = before
      .replace(/<YOUR_GITHUB_USERNAME>/g, owner)
      .replace(/<YOUR_KB_REPO>/g, repo);
    if (rel === 'wrangler.toml' && workerName) {
      after = after.replace(/^name\s*=\s*"[^"]*"/m, `name = "${workerName}"`);
    }
    if (after !== before) {
      fs.writeFileSync(abs, after, 'utf8');
      updatedCount++;
      console.log(`  ✓ Updated ${rel}`);
    }
  }

  const secret = crypto.randomBytes(32).toString('base64url');
  console.log('');
  console.log(`[agent-kb] Initialized for ${owner}/${repo} (${updatedCount} files updated).`);
  console.log('');
  console.log('Next steps:');
  console.log(`  1. Test locally:        npm run dev`);
  console.log(`  2. Install AI skills:   bash scripts/install-skills.sh  (or scripts/install-skills.ps1 on Windows)`);
  console.log(`  3. Deploy on Cloudflare Workers (Build: "npm run build:oauth", Deploy: "npx wrangler deploy")`);
  console.log(`     Add these 3 Secrets in Cloudflare Workers -> Settings -> Variables and Secrets:`);
  console.log(`       - GITHUB_CLIENT_ID      (from your GitHub OAuth App)`);
  console.log(`       - GITHUB_CLIENT_SECRET  (from your GitHub OAuth App)`);
  console.log(`       - SESSION_SECRET        ${secret}`);
  console.log('');
}

main().catch((err) => {
  console.error('[agent-kb] Init failed:', err.message);
  process.exit(1);
});
