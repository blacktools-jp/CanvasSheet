import puppeteer from 'puppeteer';
import { newPage, createAsserter } from './_harness.js';

(async () => {
  const { assert, finish } = createAsserter('landing-demo-check');
  let browser, page, pageErrors = [];
  try {
    const res = await newPage(puppeteer, { url: 'http://localhost:8765/landing/index.html' });
    browser = res.browser;
    page = res.page;
    pageErrors = res.pageErrors;

    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(', ')}`);

    const demoState = await page.evaluate(() => {
      const grid = document.querySelector('#demoGrid');
      if (!grid) return { found: false };
      const root = grid.querySelector('.cs-root');
      const canvas = grid.querySelector('canvas');
      return {
        found: true,
        hasRoot: grid.classList.contains('cs-root'),
        hasCanvas: !!canvas,
        canvasWidth: canvas ? canvas.width : 0,
        canvasHeight: canvas ? canvas.height : 0,
        sheetExposed: !!window.sheet,
      };
    });

    assert(demoState.found, '#demoGrid 要素が存在する');
    assert(demoState.hasRoot, '.cs-root が構築されている');
    assert(demoState.hasCanvas, 'canvas 要素が存在する');
    assert(demoState.canvasWidth > 0 && demoState.canvasHeight > 0, 'canvas がサイズを持っている');
    assert(demoState.sheetExposed, 'window.sheet がアタッチされている');

  } catch (err) {
    console.error('Error during landing demo check:', err);
    assert(false, `Execution failed: ${err.message}`);
  } finally {
    if (browser) await browser.close();
    finish();
  }
})();
