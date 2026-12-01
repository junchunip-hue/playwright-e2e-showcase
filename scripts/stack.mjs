// One command for the whole PR gate on any Docker host (docker-compose.yml, ADR 0017):
//   1. checks out Toolshop into ./toolshop at the commit pinned in .github/actions/toolshop-start (the one place it is
//      pinned) and prepares it as that action does (Angular CLI pinned, Laravel storage writable);
//   2. starts it, installs and seeds it as .github/actions/toolshop-ready does, and waits until API and UI serve data;
//   3. runs the TypeScript and the Java suite at once, each in its runner container;
//   4. stops and removes everything, and exits non-zero if either suite failed.
// Reports stay where the suites write them: playwright-report/ and java/target/surefire-reports/.
//
// Usage: npm run stack            (KEEP=1 leaves Toolshop running afterwards)
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const action = readFileSync('.github/actions/toolshop-start/action.yml', 'utf8').replaceAll('\r\n', '\n');
const pinned = (name) => new RegExp(`\\n  ${name}:\\n(?:.*\\n)*?    default: (\\S+)`).exec(action)?.[1];
const ref = pinned('ref');
const sprint = pinned('sprint');
if (!ref || !sprint) throw new Error('Cannot read the pinned Toolshop from .github/actions/toolshop-start/action.yml');

const env = { ...process.env, SPRINT: sprint, DISABLE_LOGGING: 'true' };
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', env });
const compose = (...args) => run('docker', ['compose', ...args]);
const log = (s) => console.log(`\n▶ ${s}`);

log(`Toolshop ${ref.slice(0, 7)} (${sprint})`);
if (!existsSync('toolshop/.git')) {
  run('git', ['clone', '--quiet', 'https://github.com/testsmith-io/practice-software-testing', 'toolshop']);
}
run('git', ['-C', 'toolshop', 'fetch', '--quiet', 'origin', ref]);
run('git', ['-C', 'toolshop', 'checkout', '--quiet', '--force', ref]);

// As toolshop-start: the UI image installs @angular/cli@latest, the one part of the commit that floats.
const ui = JSON.parse(readFileSync(`toolshop/${sprint}/UI/package.json`, 'utf8'));
const cli = ((ui.devDependencies ?? {})['@angular/cli'] ?? (ui.dependencies ?? {})['@angular/cli'] ?? '').replace(
  /^[~^]/,
  '',
);
const dockerfile = 'toolshop/_docker/ui.docker';
const df = readFileSync(dockerfile, 'utf8');
if (!cli || !df.includes('@angular/cli@latest')) throw new Error(`Cannot pin the Angular CLI (version '${cli}')`);
writeFileSync(dockerfile, df.replaceAll('@angular/cli@latest', `@angular/cli@${cli}`));
// As toolshop-start: PHP runs as uid 1000 in the container and must write Laravel's cache.
const writable = (dir) => {
  chmodSync(dir, 0o777);
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) writable(p);
    else chmodSync(p, 0o666);
  }
};
for (const d of ['storage', 'bootstrap/cache']) writable(`toolshop/${sprint}/API/${d}`);

let exitCode = 1;
try {
  log('Starting Toolshop');
  compose('up', '-d', '--build', 'laravel-api', 'angular-ui', 'web', 'mariadb');

  log('Installing and seeding the API (as toolshop-ready)');
  compose(
    'exec',
    '-T',
    '-u',
    'root',
    'laravel-api',
    'composer',
    'install',
    '--no-dev',
    '--optimize-autoloader',
    '--ignore-platform-req=ext-ffi',
  );
  await until(
    'database',
    () => {
      compose('exec', '-T', 'mariadb', 'mysqladmin', 'ping', '-h', 'localhost', '-u', 'root', '-proot', '--silent');
      return true;
    },
    30,
    2,
  );
  compose('exec', '-T', 'laravel-api', 'php', 'artisan', 'migrate:refresh', '--seed');

  log('Waiting until API and UI serve data');
  await until(
    'API and UI',
    async () => {
      const [api, page] = await Promise.all(['http://localhost:8091/products', 'http://localhost:4200'].map(status));
      return api === 200 && page === 200;
    },
    60,
    10,
  );

  log('Running both suites at once (TypeScript: suite pr without the visual tests; Java: smoke)');
  const codes = await Promise.all(
    ['ts-tests', 'java-tests'].map((s) => spawned('docker', ['compose', '--profile', 'tests', 'run', '--rm', s])),
  );
  console.log(`\nTypeScript exit ${codes[0]}, Java exit ${codes[1]}`);
  exitCode = codes.every((c) => c === 0) ? 0 : 1;
} finally {
  if (process.env.KEEP) log('KEEP is set: Toolshop keeps running (docker compose down -v stops it)');
  else {
    log('Stopping everything');
    try {
      compose('--profile', 'tests', 'down', '-v');
    } catch {
      // a stack that never started has nothing to stop
    }
  }
}
process.exit(exitCode);

async function status(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(10_000) })).status;
  } catch {
    return 0;
  }
}

/** Polls a condition a bounded number of times (no endless waits, as in the CI actions). */
async function until(what, check, attempts, seconds) {
  for (let i = 1; i <= attempts; i++) {
    try {
      if (await check()) return;
    } catch {
      // not ready yet
    }
    console.log(`${what} not ready (${i}/${attempts})`);
    await new Promise((r) => setTimeout(r, seconds * 1000));
  }
  throw new Error(`${what} did not become ready`);
}

function spawned(cmd, args) {
  return new Promise((resolve) => {
    spawn(cmd, args, { stdio: 'inherit', env }).on('close', (code) => resolve(code ?? 1));
  });
}
