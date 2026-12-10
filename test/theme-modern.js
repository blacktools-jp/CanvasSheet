// Unit test for Modern UI themes (modern & dark)
// Run with: node test/theme-modern.js

import fs from 'fs';
import path from 'path';
import { CanvasSheet } from '../src/CanvasSheet.js';

let passes = 0;
let failures = 0;

function assert(cond, msg) {
  if (cond) {
    passes++;
    console.log(`ok   : ${msg}`);
  } else {
    failures++;
    console.error(`FAIL : ${msg}`);
  }
}

console.log('--- Testing Modern UI Themes (TDD Red Phase) ---');

// 1. Check styles.css for .cs-theme-modern and .cs-theme-dark class definitions
const cssPath = path.resolve(process.cwd(), 'src/styles.css');
const cssContent = fs.readFileSync(cssPath, 'utf-8');

assert(
  cssContent.includes('.cs-theme-modern {'),
  'styles.css should contain .cs-theme-modern class definition'
);

assert(
  cssContent.includes('--cs-selection-border: #6366f1;') || cssContent.includes('--cs-selection-border: #818cf8;'),
  'styles.css should define indigo/modern selection border color'
);

assert(
  cssContent.includes('.cs-theme-dark {'),
  'styles.css should contain .cs-theme-dark class definition'
);

// 2. Test class assignment on container element (Triangulation: 'modern' and 'dark')
class MockElement {
  constructor() {
    this._classes = new Set();
  }
  get classList() {
    const self = this;
    return {
      add(cls) { self._classes.add(cls); },
      remove(cls) { self._classes.delete(cls); },
      contains(cls) { return self._classes.has(cls); },
      [Symbol.iterator]() { return self._classes.values(); }
    };
  }
}

const el = new MockElement();

const dummyInstance = {
  container: el,
  _theme: 'modern',
  _applyThemeClass: CanvasSheet.prototype._applyThemeClass
};

dummyInstance._applyThemeClass();
assert(el.classList.contains('cs-theme-modern'), '_applyThemeClass() should add cs-theme-modern class');

// Triangulation: switch to dark theme
dummyInstance._theme = 'dark';
dummyInstance._applyThemeClass();
assert(el.classList.contains('cs-theme-dark'), '_applyThemeClass() should add cs-theme-dark class');
assert(!el.classList.contains('cs-theme-modern'), '_applyThemeClass() should remove previous cs-theme-modern class');

console.log(`\nSummary: ${passes} passed, ${failures} failed.`);

if (failures > 0) {
  process.exit(1);
}
