// Unit test for FileAdapter & CanvasSheet.connectFile
// Run with: node test/file-adapter.js

import fs from 'fs';
import path from 'path';
import { FileAdapter, parseCSVText, generateCSVText } from '../src/core/file-adapter.js';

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

console.log('--- Testing FileAdapter (TDD Red Phase) ---');

// 1. Triangulation: CSV Parsing (Data A)
const csvDataA = 'id,name,price\n1,PartA,100';
const parsedA = parseCSVText(csvDataA);
assert(parsedA.data.length === 1, 'Data A row count should be 1');
assert(parsedA.data[0].id === '1' && parsedA.data[0].name === 'PartA', 'Data A fields should match');

// 2. Triangulation: CSV Parsing (Data B)
const csvDataB = 'code,description,qty,status\nX-01,部品B,15,Active';
const parsedB = parseCSVText(csvDataB);
assert(parsedB.data.length === 1, 'Data B row count should be 1');
assert(parsedB.data[0].code === 'X-01' && parsedB.data[0].qty === '15', 'Data B fields should match');

// 3. CWE-1236 Formula Injection Escaping Test
const unsafeData = [{ id: '1', formula: '=SUM(12)' }];
const csvUnsafe = generateCSVText(unsafeData, [{ field: 'id' }, { field: 'formula' }]);
assert(csvUnsafe.includes("'=SUM(12)"), 'Formula injection should prepend single quote');

// 4. FileAdapter AutoSave Debounce Test
let saveCallCount = 0;
const mockSheet = {
  setData() {},
  getData() { return []; },
  getCSV() { return 'id\n1'; },
  _onChange: null,
};

const adapter = new FileAdapter(mockSheet, {
  autoSave: true,
  autoSaveDebounceMs: 50,
  saveHandler: async () => { saveCallCount++; }
});

adapter.triggerAutoSave();
adapter.triggerAutoSave();
adapter.triggerAutoSave();

// Wait for debounce
await new Promise(resolve => setTimeout(resolve, 100));
assert(saveCallCount === 1, 'Debounced autoSave should trigger exactly once after delay');

console.log(`\nSummary: ${passes} passed, ${failures} failed.`);
if (failures > 0) process.exit(1);
