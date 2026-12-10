import puppeteer from 'puppeteer';
import { createAsserter } from './_harness.js';

const asserter = createAsserter('Modal Edit E2E');

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', err => console.log('PAGE ERR:', err.message));

await page.goto('http://localhost:8765/examples/basic.html', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 400));

const results = await page.evaluate(async () => {
  const sheet = window.sheet;
  const originalData = JSON.parse(JSON.stringify(sheet.getData()));
  const testResults = [];

  // ==========================================
  // Test Case 1: Rollback via discardChanges() (Parametrizing with two distinct datasets)
  // ==========================================
  const cases = [
    { rowIdx: 0, field: 'name', originalValue: originalData[0].name, tempValue: 'Modified A' },
    { rowIdx: 1, field: 'name', originalValue: originalData[1].name, tempValue: 'Modified B' }
  ];

  for (const tc of cases) {
    // // Arrange
    const dataIdx = sheet._rowOrder[tc.rowIdx];
    sheet._execEdit([{ dataIdx, field: tc.field, oldVal: tc.originalValue, newVal: tc.tempValue }]);
    
    // // Act
    sheet.discardChanges();

    // // Assert
    const restoredValue = sheet.getData()[tc.rowIdx][tc.field];
    const isDirty = sheet.hasChanges();
    testResults.push({
      testName: `Rollback name of Row ${tc.rowIdx}`,
      passed: restoredValue === tc.originalValue && !isDirty,
      actual: restoredValue,
      expected: tc.originalValue,
      isDirty
    });
  }

  // ==========================================
  // Test Case 2: Modal UI rendering and saving
  // ==========================================
  try {
    // // Arrange
    sheet.discardChanges();

    // // Act
    sheet.openRowEditModal(0);

    // // Assert
    const overlay = document.querySelector('.cs-modal-overlay');
    const modal = document.querySelector('.cs-modal');
    const hasModal = !!(overlay && modal);

    testResults.push({
      testName: 'Open row edit modal renders DOM element',
      passed: hasModal,
      actual: hasModal,
      expected: true
    });

    if (hasModal) {
      // Simulate input and save in modal
      const inputs = modal.querySelectorAll('.cs-modal-form input');
      const nameInput = [...inputs].find(i => i.name === 'name');
      
      // // Arrange input edit
      if (nameInput) {
        nameInput.value = 'Modal Saved Name';
        nameInput.dispatchEvent(new Event('input'));
      }

      const saveBtn = modal.querySelector('.cs-modal-btn-save');
      
      // // Act click save
      saveBtn.click();

      // // Assert value in sheet
      const currentName = sheet.getData()[0].name;
      const modalClosed = !document.querySelector('.cs-modal-overlay');
      testResults.push({
        testName: 'Saving modal updates grid data and closes modal',
        passed: currentName === 'Modal Saved Name' && modalClosed,
        actual: `name: ${currentName}, closed: ${modalClosed}`,
        expected: `name: Modal Saved Name, closed: true`
      });
    }
  } catch (e) {
    testResults.push({
      testName: 'Modal edit open & save test error',
      passed: false,
      actual: e.message,
      expected: 'No Exception'
    });
  }

  // ==========================================
  // Test Case 3: Navigation buttons (Next / Prev)
  // ==========================================
  try {
    sheet.discardChanges();
    // // Arrange: open first row
    sheet.openRowEditModal(0);
    
    // // Act: click Next (using direct query selector on active DOM modal)
    const nextBtn = document.querySelector('.cs-modal .cs-modal-btn-next');
    nextBtn.click();

    // // Assert: check if current modal title belongs to Row 2
    const currentTitle = document.querySelector('.cs-modal .cs-modal-title').textContent;
    const isRow2 = currentTitle.includes('2行目') || currentTitle.includes('2 /');
    
    testResults.push({
      testName: 'Modal next button navigates to next row',
      passed: isRow2,
      actual: currentTitle,
      expected: 'Row 2 indicators'
    });

    // // Act: click Prev
    const prevBtn = document.querySelector('.cs-modal .cs-modal-btn-prev');
    prevBtn.click();

    // // Assert: check if current modal title belongs to Row 1
    const backTitle = document.querySelector('.cs-modal .cs-modal-title').textContent;
    const isRow1 = backTitle.includes('1行目') || backTitle.includes('1 /');

    testResults.push({
      testName: 'Modal prev button navigates back to previous row',
      passed: isRow1,
      actual: backTitle,
      expected: 'Row 1 indicators'
    });

    // Clean up active modal (querying from active document)
    const cancelBtn = document.querySelector('.cs-modal .cs-modal-btn-cancel');
    if (cancelBtn) cancelBtn.click();

  } catch (e) {
    testResults.push({
      testName: 'Navigation test error',
      passed: false,
      actual: e.message,
      expected: 'No Exception'
    });
  }

  // ==========================================
  // Test Case 4: Unsaved warning checks (Discard & Save dialog)
  // ==========================================
  try {
    sheet.discardChanges();
    
    // // Arrange: Edit cell to trigger unsaved state
    const dataIdx = sheet._rowOrder[0];
    sheet._execEdit([{ dataIdx, field: 'name', oldVal: originalData[0].name, newVal: 'Unsaved Edit' }]);

    // // Act: Attempt to open modal on row 2 (which triggers warning)
    sheet.openRowEditModal(1);

    // // Assert: warning dialog overlay is visible
    const warnOverlay = document.querySelector('.cs-warn-modal-overlay');
    const isWarnVisible = !!warnOverlay;

    testResults.push({
      testName: 'Opening modal with unsaved changes shows warning dialog',
      passed: isWarnVisible,
      actual: isWarnVisible,
      expected: true
    });

    if (isWarnVisible) {
      // Act: Click Cancel on warning
      const cancelBtn = document.querySelector('.cs-warn-modal-overlay .cs-warn-btn-cancel');
      cancelBtn.click();

      const warnClosed = !document.querySelector('.cs-warn-modal-overlay');
      const mainModalClosed = !document.querySelector('.cs-modal-overlay');

      testResults.push({
        testName: 'Clicking cancel on warning closes dialog and leaves sheet dirty',
        passed: warnClosed && mainModalClosed && sheet.hasChanges(),
        actual: `warnClosed: ${warnClosed}, mainModalClosed: ${mainModalClosed}, dirty: ${sheet.hasChanges()}`,
        expected: `warnClosed: true, mainModalClosed: true, dirty: true`
      });
    }

    // Try again to test "Discard" path
    sheet.openRowEditModal(1);
    const warnOverlay2 = document.querySelector('.cs-warn-modal-overlay');
    if (warnOverlay2) {
      // // Act: Click Discard
      const discardBtn = document.querySelector('.cs-warn-modal-overlay .cs-warn-btn-discard');
      discardBtn.click();

      // // Assert: changes are rolled back, warning closes, and row 2 edit modal opens
      const warnClosed2 = !document.querySelector('.cs-warn-modal-overlay');
      const editOpened = !!document.querySelector('.cs-modal-overlay');
      const isClean = !sheet.hasChanges();

      testResults.push({
        testName: 'Clicking discard on warning resets changes and opens destination modal',
        passed: warnClosed2 && editOpened && isClean,
        actual: `warnClosed: ${warnClosed2}, editOpened: ${editOpened}, clean: ${isClean}`,
        expected: `warnClosed: true, editOpened: true, clean: true`
      });

      // Close modal
      const cancelBtn = document.querySelector('.cs-modal-overlay .cs-modal-btn-cancel');
      if (cancelBtn) cancelBtn.click();
    }
  } catch (e) {
    testResults.push({
      testName: 'Unsaved warning test error',
      passed: false,
      actual: e.message,
      expected: 'No Exception'
    });
  }

  return testResults;
});

for (const r of results) {
  asserter.assert(r.passed, `${r.testName} (actual: ${r.actual}, expected: ${r.expected})`);
}

await browser.close();
asserter.finish();
