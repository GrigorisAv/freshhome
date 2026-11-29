#!/usr/bin/env node
/**
 * Saves the project's changes to GitHub: commit + push of the main branch.
 *
 *   npm run sync          once
 *   npm run sync:watch    keeps going: uploads about 30 s after you stop editing (Ctrl+C to stop)
 *
 * The repository is PUBLIC, so nothing is uploaded when a change looks like a secret, a
 * private file or something very large. Your edits always stay on this computer, and it
 * never force-pushes, merges or overwrites: if GitHub has newer work, it stops and says so.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, watch } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hook = process.argv.includes('--hook');
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: root, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 90_000 });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};
const say = (m) => console.log(hook ? JSON.stringify({ systemMessage: `GitHub sync: ${m}` }) : m);

const PRIVATE_FILE = /(^|\/)(\.env(?!\.example$)(\..*)?|\.phone-test|\.pglite[^/]*|backups|settings\.local\.json|id_(rsa|ed25519)[^/]*)(\/|$)|\.(pem|key|p12|pfx|keystore|sqlite|db)$/i;
const SECRET = [
  ['a Stripe key', /\b(sk|rk)_(live|test)_[A-Za-z0-9]{20,}/],
  ['a webhook secret', /\bwhsec_[A-Za-z0-9+/=]{24,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['an API key', /\b(sk-ant-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|SG\.[\w-]{16,}\.[\w-]{16,}|xkeysib-[a-f0-9]{30,})/],
  ['a one-time link', /[?&]token=[A-Za-z0-9_-]{30,}/],
  ['a login with its password', /`[^`\s]+@[^`\s]+`\s*\/\s*`[^`\s]{6,}`/],
];

/** Real values from local secret files: these must never appear in an upload, whatever their format. */
function localSecrets() {
  const values = [];
  const add = (k, v) => /SECRET|KEY|PASS|TOKEN/i.test(k) && String(v).length >= 12 && values.push(String(v));
  const envFile = path.join(root, 'apps/api/.env');
  if (existsSync(envFile)) for (const l of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=["']?(.*?)["']?$/.exec(l);
    if (m) add(m[1], m[2]);
  }
  const test = path.join(root, '.phone-test/secrets.json');
  if (existsSync(test)) for (const [k, v] of Object.entries(JSON.parse(readFileSync(test, 'utf8')))) add(k, v);
  return values;
}

/** Everything not yet on GitHub, including commits made by hand: [file, what is wrong]. Never returns the value. */
function problems() {
  const found = [];
  const names = git('diff', '--cached', '--name-only', '-z', '--diff-filter=d', 'origin/main').out.split('\0').filter(Boolean);
  for (const f of names) {
    if (PRIVATE_FILE.test(f)) found.push([f, 'a private file']);
    const full = path.join(root, f);
    if (existsSync(full) && statSync(full).size > 5 * 1024 * 1024) found.push([f, 'larger than 5 MB']);
  }
  // Each unpushed commit is checked too: a secret added and later removed would still be published.
  const text = git('diff', '--cached', '--no-color', '-U0', '--text', 'HEAD').out + '\n' + git('log', '-p', '--no-color', '-U0', '--text', '--format=', 'origin/main..HEAD').out;
  for (const f of git('log', '--format=', '--name-only', '--diff-filter=d', 'origin/main..HEAD').out.split('\n')) if (f && PRIVATE_FILE.test(f)) found.push([f, 'a private file']);
  const secrets = localSecrets();
  const home = os.homedir();
  const homes = [home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')];
  let file = '';
  for (const line of text.split('\n')) {
    if (line.startsWith('+++ ')) file = line.replace(/^\+\+\+ (b\/)?/, '');
    else if (line.startsWith('+')) {
      for (const [what, re] of SECRET) if (re.test(line)) found.push([file, what]);
      if (secrets.some((s) => line.includes(s))) found.push([file, 'a value from your local secret files']);
      if (homes.some((h) => line.includes(h))) found.push([file, 'a path with your Windows user name']);
    }
  }
  return found;
}

function sync() {
  if (git('rev-parse', '--abbrev-ref', 'HEAD').out !== 'main') return say('not on the main branch, so nothing was uploaded.');
  const gitDir = path.resolve(root, git('rev-parse', '--git-dir').out);
  if (['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD'].some((f) => existsSync(path.join(gitDir, f)))) return say('a merge or rebase is in progress, so nothing was uploaded.');
  const dirty = git('status', '--porcelain').out !== '';
  if (!dirty && git('rev-list', '--count', 'origin/main..HEAD').out === '0') return hook ? undefined : say('nothing to upload.');

  if (!git('fetch', '-q', 'origin', 'main').ok) return say('GitHub could not be reached. Your changes are safe here and go up next time.');
  if (git('rev-list', '--count', 'HEAD..origin/main').out !== '0') return say('GitHub has changes this computer does not have. Nothing was uploaded; combine them first.');

  if (!git('add', '-A').ok) return say('the changes could not be prepared (a file may be in use). Nothing was uploaded.');
  const bad = problems();
  if (bad.length) {
    git('reset', '-q'); // only un-prepares them: the files themselves are untouched
    const list = [...new Set(bad.map(([f, w]) => `${f} (${w})`))].slice(0, 5).join(', ');
    return say(`STOPPED, nothing was uploaded. This would become public: ${list}`);
  }
  const files = git('diff', '--cached', '--name-only').out.split('\n').filter(Boolean);
  if (files.length) {
    const areas = [...new Set(files.map((f) => f.split('/').slice(0, 2).join('/')))];
    const subject = `Update ${areas.slice(0, 3).join(', ')}${areas.length > 3 ? ` and ${areas.length - 3} more` : ''}`;
    const c = git('commit', '-q', '-m', subject, ...(hook ? ['-m', 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'] : []));
    if (!c.ok) return say('the changes could not be committed. Nothing was uploaded.');
  }
  if (!git('push', '-q', 'origin', 'HEAD:main').ok) return say('saved here, but the upload failed (connection or GitHub sign-in). It is retried next time.');
  say(`uploaded ${files.length} changed file(s).`);
}

if (process.argv.includes('--watch')) {
  sync();
  let timer = null;
  const ignore = /(^|[\\/])(\.git|node_modules|dist|\.expo|generated|\.phone-test|\.pglite[^\\/]*)([\\/]|$)/;
  watch(root, { recursive: true }, (_, f) => {
    if (!f || ignore.test(f)) return;
    clearTimeout(timer);
    timer = setTimeout(sync, 30_000);
  });
  console.log('Watching for changes. Ctrl+C to stop.');
} else sync();
