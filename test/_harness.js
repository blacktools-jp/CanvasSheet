// Shared helpers for CanvasSheet puppeteer tests.
//
// Pattern: each test creates an asserter, opens a page, runs assertions,
// asserts that no page errors fired, then calls finish() which exits
// non-zero on any failure.

const DEFAULT_URL = 'http://localhost:8765/examples/basic.html';

export function createAsserter(label) {
  let passes = 0;
  let failures = 0;
  const assert = (cond, msg) => {
    if (cond) {
      passes += 1;
      console.log(`  ok   ${msg}`);
    } else {
      failures += 1;
      console.error(`  FAIL ${msg}`);
    }
  };
  const finish = () => {
    console.log(`\n[${label}] ${passes} passed, ${failures} failed`);
    if (failures > 0) process.exit(1);
  };
  return { assert, finish };
}

export async function newPage(puppeteer, opts = {}) {
  const {
    url = DEFAULT_URL,
    viewport = { width: 1400, height: 900, deviceScaleFactor: 1 },
    clipboard = false,
    settleMs = 400,
  } = opts;
  const launchOpts = {
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  };
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    launchOpts.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
  }
  const browser = await puppeteer.launch(launchOpts);
  const page = await browser.newPage();
  await page.setViewport(viewport);
  if (clipboard) {
    const origin = new URL(url).origin;
    await browser
      .defaultBrowserContext()
      .overridePermissions(origin, ['clipboard-read', 'clipboard-write']);
  }
  const pageErrors = [];
  page.on('pageerror', e => {
    pageErrors.push(e.message);
    console.error('  PAGE ERR:', e.message);
  });
  await page.goto(url, { waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, settleMs));
  return { browser, page, pageErrors };
}
