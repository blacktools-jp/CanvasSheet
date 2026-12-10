import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', err => console.log('PAGE ERR:', err.message));

await page.goto('http://localhost:8765/examples/showcase.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 600));

// Benchmark: scroll the showcase and measure render times with cache OFF then ON
const result = await page.evaluate(async () => {
  const sheet = window.sheet;
  function bench(label, frames = 120, step = 24) {
    sheet._scrollTop = 0;
    sheet.scroller.scrollTop = 0;
    sheet._dirty = true;
    sheet._render(true);
    const times = [];
    return new Promise(resolve => {
      let i = 0;
      function tick() {
        if (i >= frames) {
          resolve({ label, median: times.sort((a, b) => a - b)[Math.floor(frames / 2)], sum: times.reduce((a, b) => a + b, 0).toFixed(0), avg: (times.reduce((a, b) => a + b, 0) / frames).toFixed(2) });
          return;
        }
        sheet.scroller.scrollTop += step;
        sheet._scrollTop = sheet.scroller.scrollTop;
        const t = performance.now();
        sheet._render(true); // force full redraw to isolate style work
        times.push(performance.now() - t);
        i++;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  // Without cache
  for (const c of sheet._columns) c.cellStyleCacheable = false;
  sheet._invalidateStyleCache();
  const off = await bench('cache OFF');

  // With cache (only on cacheable columns - those depending only on value)
  const cacheableFields = ['qty', 'amount', 'status', 'memo']; // not dueDate (depends on row)
  for (const c of sheet._columns) {
    if (cacheableFields.includes(c.field)) c.cellStyleCacheable = true;
  }
  sheet._invalidateStyleCache();
  const on = await bench('cache ON');

  return { off, on };
});

console.log('Style cache benchmark (showcase, 120 frames, 24px scroll):');
console.log(JSON.stringify(result.off, null, 2));
console.log(JSON.stringify(result.on, null, 2));
const speedup = (result.off.median / result.on.median).toFixed(2);
console.log(`Speedup (median): x${speedup}`);

await browser.close();
