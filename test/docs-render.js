import puppeteer from 'puppeteer';

const URL = 'http://localhost:8765/docs/user.html';

const browser = await puppeteer.launch({ headless: 'new' });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });

const errors = [];
page.on('pageerror', err => errors.push(`PAGE ERROR: ${err.message}`));
page.on('requestfailed', req => {
  const url = req.url();
  // Image placeholders are expected to 404 — skip those
  if (/\.(png|jpg|jpeg|gif|webp)(\?|$)/i.test(url)) return;
  errors.push(`REQ FAILED: ${url} ${req.failure()?.errorText}`);
});

await page.goto(URL, { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 300));

const info = await page.evaluate(() => {
  const title = document.querySelector('header.site h1')?.textContent;
  const sections = [...document.querySelectorAll('main section')].map(s => ({
    id: s.id,
    h2: s.querySelector('h2')?.textContent,
  }));
  const tocLinks = document.querySelectorAll('nav.toc a').length;
  const kbds = document.querySelectorAll('kbd').length;
  const tables = document.querySelectorAll('table').length;
  return { title, sections, tocLinks, kbds, tables };
});

console.log('--- Page info ---');
console.log(JSON.stringify(info, null, 2));

await page.screenshot({ path: 'test/docs-user-top.png', fullPage: false });
await page.screenshot({ path: 'test/docs-user-full.png', fullPage: true });

console.log('--- Errors ---');
errors.forEach(e => console.log(e));

await browser.close();
process.exit(errors.length ? 1 : 0);
