// E2E runner: spawns serve.js, waits for the dev server to come up,
// runs each puppeteer test as a child process, aggregates exit codes,
// then shuts the server down. Exits non-zero on any test failure.
//
// Usage: node test/run-e2e.js
//
// To add a new test to CI, append its filename to E2E_TESTS below and
// make sure the test calls process.exit(1) on failure (use _harness.js).

import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 8765;
const HOST = `http://localhost:${PORT}`;
const READY_URL = `${HOST}/examples/basic.html`;
const READY_TIMEOUT_MS = 15000;
const READY_POLL_MS = 200;

const E2E_TESTS = [
  'smoke.js',
  'filter-api.js',
  'primary-key.js',
  'multi-sort.js',
  'sort-and-copy.js',
  'paste-extend.js',
  'csv-api.js',
  'modal-edit-e2e.js',
  'hit-test.js',
  'phantom-row-guard.js',
  'lifecycle-destroy-cleanup.js',
  'clipboard-control.js',
  'visibility-and-lock.js',
  'permissions.js',
  'operation-permissions.js',
  'draw-cell-formatting.js',
  'column-reordering.js',
  'perf-uiux.js',
  'check-landing-demo.js',
];

async function isAlreadyServing() {
  try {
    const res = await fetch(READY_URL);
    return res.ok;
  } catch {
    return false;
  }
}

function startServer() {
  const child = spawn(process.execPath, ['serve.js', String(PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', d => process.stderr.write(`[serve] ${d}`));
  child.on('exit', (code, sig) => {
    if (!child._expectedExit) {
      console.error(`[serve] exited unexpectedly: code=${code} sig=${sig}`);
    }
  });
  return child;
}

async function waitForReady(server) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let serverExited = !!(server && (server.exitCode !== null || server.signalCode !== null));
  let exitListener;
  if (server && !serverExited) {
    exitListener = () => { serverExited = true; };
    server.on('exit', exitListener);
  }
  try {
    while (Date.now() < deadline) {
      if (serverExited) {
        throw new Error('serve.js exited unexpectedly before becoming ready');
      }
      try {
        const res = await fetch(READY_URL);
        if (res.ok) return;
      } catch {
        // not yet listening
      }
      await wait(READY_POLL_MS);
    }
    throw new Error(`serve.js did not become ready within ${READY_TIMEOUT_MS}ms`);
  } finally {
    if (server && exitListener) {
      server.off('exit', exitListener);
    }
  }
}

let activeTestChild = null;

function runTest(file) {
  return new Promise(resolve => {
    let resolved = false;
    const done = (code) => {
      if (!resolved) {
        resolved = true;
        activeTestChild = null;
        resolve(code);
      }
    };
    const child = spawn(process.execPath, [`test/${file}`], {
      stdio: 'inherit',
      env: process.env,
    });
    activeTestChild = child;
    child.on('exit', code => done(code ?? 1));
    child.on('error', err => {
      console.error(`[e2e] failed to start test/${file}:`, err);
      done(1);
    });
  });
}

function killChild(child) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    child.kill('SIGTERM');
  }
}

function stopServer(server) {
  server._expectedExit = true;
  killChild(server);
}

const reuseExisting = await isAlreadyServing();
const server = reuseExisting ? null : startServer();
const cleanup = () => {
  try {
    if (activeTestChild) {
      killChild(activeTestChild);
    }
    if (server) {
      stopServer(server);
    }
  } catch (err) {
    console.error('[e2e] failed to cleanup:', err.message);
  }
};
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('SIGTERM', () => { cleanup(); process.exit(143); });
if (reuseExisting) {
  console.log(`[e2e] reusing existing dev server on ${HOST}`);
}
const failures = [];

try {
  await waitForReady(server);
  if (!reuseExisting) console.log(`[e2e] serve.js ready on ${HOST}`);
  for (const file of E2E_TESTS) {
    console.log(`\n=== ${file} ===`);
    const code = await runTest(file);
    if (code !== 0) failures.push({ file, code });
  }
} catch (err) {
  console.error('[e2e] runner error:', err.message);
  failures.push({ file: '(runner)', code: 1 });
} finally {
  if (server) stopServer(server);
}

console.log('');
if (failures.length === 0) {
  console.log(`[e2e] all ${E2E_TESTS.length} tests passed`);
  process.exit(0);
} else {
  console.error(`[e2e] ${failures.length} test(s) failed:`);
  for (const f of failures) console.error(`  - ${f.file} (exit ${f.code})`);
  process.exit(1);
}
