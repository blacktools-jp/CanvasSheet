import puppeteer from 'puppeteer';

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--enable-features=ClipboardAPI', '--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });

// Grant clipboard permissions
const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions('http://localhost:8765', ['clipboard-read', 'clipboard-write']);

page.on('console', msg => console.log(`[${msg.type()}] ${msg.text()}`));
page.on('pageerror', err => console.log(`PAGE ERROR: ${err.message}`));

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 600));

// Click on a row header (left side of grid)
// Page layout: header ~50px, then grid starts. cs-header-height = 28
// Row header width = 50. Each row = 24px.
// Row 5 (index 4) header position: x ~= 25 (within row header area), y = 50 + 28 + (4 * 24) + 12 = ~186
console.log('--- Click row header for row 5 ---');
await page.mouse.click(30, 186);
await new Promise(r => setTimeout(r, 100));
await page.screenshot({ path: 'test/copy-01-rowclick.png' });

// Shift+click row header row 8 to extend selection
console.log('--- Shift+click row header for row 8 ---');
await page.keyboard.down('Shift');
await page.mouse.click(30, 186 + 24 * 3);
await page.keyboard.up('Shift');
await new Promise(r => setTimeout(r, 100));
await page.screenshot({ path: 'test/copy-02-rowextend.png' });

// Verify selection state
const selInfo = await page.evaluate(() => {
  const s = window.sheet._sel;
  return s ? JSON.parse(JSON.stringify(s)) : null;
});
console.log('Selection:', JSON.stringify(selInfo));

// Check that canvas has focus
const focused = await page.evaluate(() => document.activeElement?.tagName + ' / ' + document.activeElement?.className);
console.log('Focused element:', focused);

// Try Ctrl+C
console.log('--- Press Ctrl+C ---');
await page.keyboard.down('Control');
await page.keyboard.press('c');
await page.keyboard.up('Control');
await new Promise(r => setTimeout(r, 300));

// Read clipboard
try {
  const text = await page.evaluate(async () => {
    try {
      return await navigator.clipboard.readText();
    } catch (e) {
      return 'CLIPBOARD ERROR: ' + e.message;
    }
  });
  console.log('Clipboard text:');
  console.log(text.slice(0, 500));
  console.log(`(${text.length} chars)`);
} catch (e) {
  console.log('Failed to read clipboard:', e.message);
}

// Also try via the context menu
console.log('\n--- Test context menu copy ---');
await page.mouse.click(30, 186 + 24 * 5, { button: 'right' });
await new Promise(r => setTimeout(r, 200));
await page.screenshot({ path: 'test/copy-03-ctxmenu.png' });

await browser.close();
