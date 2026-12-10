// perf-scroll.js — measure scroll frame times for the CanvasSheet body.
//
// Runs two passes against the live demo (which uses 500 rows × 8 cols):
//   PASS A: the differential bitBlt scroll path that ships in src/.
//   PASS B: a "force full redraw" variant where we monkey-patch
//           _render to always pass forceFullRedraw=true, simulating the
//           pre-optimization behaviour.
//
// For each pass we step the scroller by `step` px every animation frame,
// collect timings around each _render() call, then report
// median / p90 / max / sum / frames.
//
// Run with the dev server up on :8765:
//   node serve.js 8765 &
//   node test/perf-scroll.js

import puppeteer from 'puppeteer';

const URL = 'http://localhost:8765/examples/basic.html';
const FRAMES = 120;
const STEP = 24; // px / frame — bigger than rowHeight so each frame exposes a row
const SETTLE_MS = 400;

function summarize(arr) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const sum = arr.reduce((a, b) => a + b, 0);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  return {
    frames: arr.length,
    median: +pct(0.5).toFixed(3),
    p90: +pct(0.9).toFixed(3),
    max: +Math.max(...arr).toFixed(3),
    avg: +(sum / arr.length).toFixed(3),
    sum: +sum.toFixed(2),
  };
}

async function runPass(page, { fullRedraw }) {
  // Configure the page-side instrumentation.
  await page.evaluate(({ fullRedraw }) => {
    const sheet = window.sheet;
    if (!sheet) throw new Error('sheet missing');

    // Reset scroll & re-bind _render so each pass starts cleanly.
    sheet.scroller.scrollTop = 0;
    sheet.scroller.scrollLeft = 0;

    // Tear down any previous patch.
    if (sheet.__origRender) {
      sheet._render = sheet.__origRender;
      delete sheet.__origRender;
    }

    // Capture original _render bound to instance.
    sheet.__origRender = sheet._render.bind(sheet);
    window.__renderTimes = [];

    sheet._render = function (force = false) {
      const t0 = performance.now();
      sheet.__origRender(fullRedraw ? true : force);
      const t1 = performance.now();
      window.__renderTimes.push(t1 - t0);
    };

    // Force a full repaint of the new instrumented path.
    sheet._dirty = true;
    sheet._scheduleRender();
  }, { fullRedraw });

  await new Promise(r => setTimeout(r, SETTLE_MS));

  // Drive the scroller; one scrollTop step per animation frame.
  await page.evaluate(async ({ frames, step }) => {
    const sheet = window.sheet;
    const scr = sheet.scroller;
    window.__renderTimes = [];
    let i = 0;
    await new Promise((resolve) => {
      const tick = () => {
        if (i >= frames) { resolve(); return; }
        scr.scrollTop = i * step;
        i++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // Give the last rAF-driven render a chance to run.
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, { frames: FRAMES, step: STEP });

  const times = await page.evaluate(() => window.__renderTimes.slice());
  return summarize(times);
}

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });

const errors = [];
page.on('pageerror', err => errors.push(`PAGE ERROR: ${err.message}`));

await page.goto(URL, { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 400));

// Warmup pass (results discarded) — JIT, font caches, etc.
await runPass(page, { fullRedraw: true });

const full = await runPass(page, { fullRedraw: true });
const diff = await runPass(page, { fullRedraw: false });

console.log('=== CanvasSheet scroll-render benchmark ===');
console.log(`Frames=${FRAMES}  step=${STEP}px/frame  dataset=500x8`);
console.log('FULL redraw (baseline) :', JSON.stringify(full));
console.log('BIT-BLT diff (optimised):', JSON.stringify(diff));

if (full && diff) {
  const speedup = +(full.median / diff.median).toFixed(2);
  const sumRatio = +(full.sum / diff.sum).toFixed(2);
  console.log(`Speedup (median): x${speedup}   total-time ratio: x${sumRatio}`);
}

if (errors.length) {
  console.log('PAGE ERRORS:', errors);
  process.exitCode = 1;
}

await browser.close();
