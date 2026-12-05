#!/usr/bin/env node
/**
 * `npm run dev`: the whole product in one terminal (development only).
 *
 *   1. PostgreSQL (docker compose, waits until healthy) and migrations
 *   2. api :3000, worker, admin-api :3001, staff app :5173, admin console :5174, card :5175, website :5292
 *
 * Output is prefixed per process; Ctrl+C stops everything. Options:
 *   --only=api,web,…   start only these processes (names below)
 *   --no-db            do not start Docker or migrate (database already running)
 *
 * Ports are fixed (the apps link to each other and proxy /api by port): if one is taken, nothing starts.
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
const skipDb = args.includes('--no-db');
const win = process.platform === 'win32';

const PROCS = [
  { name: 'api', color: 36, port: 3000, cmd: 'npm run dev -w @lp/api', url: 'http://localhost:3000/healthz' },
  { name: 'worker', color: 35, cmd: 'npm run dev:worker -w @lp/api' },
  { name: 'admin-api', color: 34, port: 3001, cmd: 'npm run dev:platform -w @lp/api', url: 'http://localhost:3001/healthz', needs: '.env.platform' },
  { name: 'web', color: 32, port: 5173, cmd: 'npm run dev -w @lp/web -- --strictPort', url: 'http://localhost:5173' },
  { name: 'admin', color: 33, port: 5174, cmd: 'npm run dev -w @lp/admin -- --strictPort', url: 'http://localhost:5174' },
  { name: 'card', color: 31, port: 5175, cmd: 'npm run dev -w @lp/card -- --strictPort', url: 'http://localhost:5175' },
  { name: 'site', color: 91, port: 5292, cmd: 'npm run dev -w @lp/site', url: 'http://localhost:5292/fr/', env: { VITE_API_URL: 'http://localhost:3000', VITE_APP_URL: 'http://localhost:5173' } },
];

const paint = (color, s) => (process.stdout.isTTY ? `\x1b[${color}m${s}\x1b[0m` : s);
const say = (s) => console.log(paint(90, `[dev] ${s}`));
const fail = (s) => {
  console.error(paint(31, `[dev] ${s}`));
  process.exit(1);
};
const sh = (cmd, env = {}) => spawnSync(cmd, { cwd: root, shell: true, stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;

// Environment files (dev-only values; never committed).
if (!existsSync(join(root, '.env'))) {
  copyFileSync(join(root, '.env.example'), join(root, '.env'));
  say('created .env from .env.example (development values)');
}
let selected = only ? PROCS.filter((p) => only.includes(p.name)) : PROCS;
if (only && selected.length !== only.length) fail(`unknown name in --only; use: ${PROCS.map((p) => p.name).join(', ')}`);
selected = selected.filter((p) => {
  if (!p.needs || existsSync(join(root, p.needs))) return true;
  say(`skipping ${p.name}: ${p.needs} is missing (see .env.example)`);
  return false;
});

// Ports: a server already listening (IPv4 or IPv6) usually means a dev server from another terminal.
const listening = (port, host) =>
  new Promise((resolve) => {
    const s = connect({ port, host });
    s.setTimeout(400);
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('timeout', () => (s.destroy(), resolve(false)));
    s.once('error', () => resolve(false));
  });
const busy = [];
for (const p of selected.filter((x) => x.port)) if ((await listening(p.port, '127.0.0.1')) || (await listening(p.port, '::1'))) busy.push(p);
if (busy.length)
  fail(
    `port already in use: ${busy.map((p) => `${p.port} (${p.name})`).join(', ')}.
` +
      '      Stop the servers running in other terminals, or start the rest with --only=<names>.',
  );

// Database.
if (!skipDb) {
  say('starting PostgreSQL (docker compose) …');
  if (!sh('docker compose up -d --wait db')) fail('PostgreSQL did not start: is Docker Desktop running? (or use --no-db)');
  say('migrating …');
  // The owner role's development password is the one created by db/dev/00-init.sh (README, .env.example).
  if (!sh('npm run db:migrate', { DATABASE_URL_OWNER: process.env.DATABASE_URL_OWNER ?? 'postgres://lp_owner:dev_owner_pw@localhost:54329/loyalty' })) fail('migrations failed');
}

// Processes, with prefixed output.
const width = Math.max(...selected.map((p) => p.name.length));
const children = [];
let stopping = false;

function pipe(stream, label) {
  let rest = '';
  stream.on('data', (chunk) => {
    const lines = (rest + chunk.toString()).split(/\r?\n/);
    rest = lines.pop() ?? '';
    for (const line of lines) process.stdout.write(`${label} ${line}\n`);
  });
  stream.on('end', () => rest && process.stdout.write(`${label} ${rest}\n`));
}

for (const p of selected) {
  const child = spawn(p.cmd, {
    cwd: root,
    shell: true,
    detached: !win,
    env: { ...process.env, FORCE_COLOR: '1', ...(p.env ?? {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const label = paint(p.color, p.name.padEnd(width) + ' │');
  pipe(child.stdout, label);
  pipe(child.stderr, label);
  child.on('exit', (code) => {
    if (!stopping) say(`${p.name} exited (${code ?? 'signal'}); the others keep running`);
  });
  children.push(child);
}

say('starting:');
for (const p of selected) say(`  ${p.name.padEnd(width)}  ${p.url ?? '(background jobs)'}`);
say('Ctrl+C stops everything.');

function stopAll() {
  if (stopping) return;
  stopping = true;
  say('stopping …');
  for (const c of children) {
    if (c.exitCode !== null || !c.pid) continue;
    // Kill the whole tree: npm → node/vite (and tsx --watch children).
    if (win) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else
      try {
        process.kill(-c.pid, 'SIGTERM');
      } catch {
        // already gone
      }
  }
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
