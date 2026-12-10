import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 2 });
await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 400));

// Start a chunked paste with a synthetic slow processOne for a stable overlay
await page.evaluate(() => {
  const sheet = window.sheet;
  sheet._sel = { anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 }, type: 'cell' };
  // Start a long-running synthetic chunked op
  let i = 0;
  const total = 2000;
  window.__chunkedTestPromise = sheet._runChunked({
    total,
    label: '大量データ反映中... (2,000 行)',
    processOne: () => {
      // simulate ~0.5ms of work per row → 1s total
      let s = 0;
      for (let k = 0; k < 100000; k++) s += Math.sqrt(k);
      window.__sum = s;
      i++;
    },
    onComplete: () => {},
    onCancel: () => {},
  });
});

// Wait for overlay to render, then snap
await new Promise(r => setTimeout(r, 120));
const overlayInfo = await page.evaluate(() => {
  const el = document.querySelector('.cs-progress-overlay');
  if (!el) return { exists: false };
  const rect = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return {
    exists: true,
    rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
    zIndex: cs.zIndex,
    visibility: cs.visibility,
    display: cs.display,
    parentTag: el.parentElement.tagName + '.' + el.parentElement.className,
  };
});
console.log('Overlay:', JSON.stringify(overlayInfo));
await page.screenshot({ path: 'test/chunked-overlay.png' });
// Let the op finish
await page.evaluate(() => window.__chunkedTestPromise);

await browser.close();
console.log('done');
