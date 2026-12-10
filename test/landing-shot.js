import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });

const errors = [];
page.on('pageerror', err => errors.push('PAGEERROR: ' + err.message));
page.on('console', msg => {
  if (msg.type() === 'error') errors.push('CONSOLE: ' + msg.text());
});
page.on('requestfailed', req => errors.push('REQFAIL: ' + req.url() + ' ' + req.failure()?.errorText));
page.on('response', res => {
  if (res.status() >= 400) errors.push('HTTP ' + res.status() + ' ' + res.url());
});

await page.goto('http://localhost:8765/landing/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));

// Full page (hero area, first viewport)
await page.screenshot({ path: 'test/landing-shot.png' });

// Full page tall capture for visual review
await page.screenshot({ path: 'test/landing-shot-full.png', fullPage: true });

// Scroll to demo and capture it
await page.evaluate(() => {
  document.getElementById('demo').scrollIntoView({ behavior: 'instant', block: 'start' });
});
await new Promise(r => setTimeout(r, 500));
await page.screenshot({ path: 'test/landing-shot-demo.png' });

// Theme: Excel
await page.select('#demoTheme', 'excel');
await new Promise(r => setTimeout(r, 400));
await page.screenshot({ path: 'test/landing-shot-demo-excel.png' });

// Theme: Google Sheets
await page.select('#demoTheme', 'google');
await new Promise(r => setTimeout(r, 400));
await page.screenshot({ path: 'test/landing-shot-demo-google.png' });

// Scroll to comparison section
await page.evaluate(() => {
  document.getElementById('compare').scrollIntoView({ behavior: 'instant', block: 'start' });
});
await new Promise(r => setTimeout(r, 350));
await page.screenshot({ path: 'test/landing-shot-compare.png' });

// Mobile capture
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await page.goto('http://localhost:8765/landing/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 600));
await page.screenshot({ path: 'test/landing-shot-mobile.png' });

// Verify the demo grid has a canvas inside
const hasCanvas = await page.evaluate(() => !!document.querySelector('#demoGrid canvas'));
const rowCount = await page.evaluate(() => window.sheet?.rowCount?.());

if (errors.length) {
  console.log('Errors:');
  for (const e of errors) console.log('  ' + e);
} else {
  console.log('No errors.');
}
console.log('demoGrid has canvas:', hasCanvas);
console.log('rowCount:', rowCount);

await browser.close();
console.log('done');
