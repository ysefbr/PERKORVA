import { spawn, spawnSync } from 'node:child_process';
import { watch } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Development loop of the public website: the site is pre-rendered static HTML (no dev server can serve
 * it as is), so this builds it once, serves it like production (scripts/serve.ts) and rebuilds on every
 * change under src/ or scripts/. Uses the fixture snapshot unless SITE_API_URL points at a running API.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..', '..');
const run = (cmd: string, cwd = root) => spawnSync(cmd, { cwd, shell: true, stdio: 'inherit' }).status === 0;

// The pre-render imports the built shared packages.
if (!run('npm run build -w @lp/contracts -w @lp/ui', repo)) process.exit(1);

let building = false;
let again = false;
function build(): boolean {
  const t = Date.now();
  const ok = run('npm run snapshot') && run('npx vite build --logLevel warn') && run('node --import tsx scripts/prerender.tsx');
  console.log(ok ? `site: built in ${Date.now() - t} ms` : 'site: build failed (fix the error; it rebuilds on save)');
  return ok;
}

build();
const server = spawn('node --import tsx scripts/serve.ts', { cwd: root, shell: true, stdio: 'inherit' });

let timer: NodeJS.Timeout | undefined;
const onChange = (_: string, file: string | null) => {
  // Ignore build outputs, including the snapshot the build itself writes (else every build triggers the next).
  if (file && (/(^|[\\/])(dist|\.vite)[\\/]/.test(file) || /snapshot[\\/]snapshot\.json$/.test(file))) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (building) {
      again = true;
      return;
    }
    building = true;
    do {
      again = false;
      build();
    } while (again);
    building = false;
  }, 250);
};
for (const dir of ['src', 'scripts']) watch(join(root, dir), { recursive: true }, onChange);

const stop = () => {
  server.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', (code) => process.exit(code ?? 0));
