import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

const rootDir = resolve(fileURLToPath(import.meta.url), '../../');

test('Focus Mode SaaS completion modal unit test: thresholds, metrics and DOM lifecycle', () => {
  const window = new Window();
  globalThis.window = window;
  globalThis.document = window.document;

  const code = readFileSync(resolve(rootDir, 'client/52c-focus-player.js'), 'utf8');
  eval(code);

  assert.equal(typeof window.showFocusCompletionModal, 'function', 'showFocusCompletionModal must be exported to window');
  assert.equal(typeof window.closeFocusCompletionModal, 'function', 'closeFocusCompletionModal must be exported to window');

  // Test 1: Successful completion (Score: 2/2, 100%, Passed >= 90%)
  let continueCalled = false;
  window.showFocusCompletionModal({
    correctCount: 2,
    totalCount: 2,
    pct: 100,
    passed: true,
    statusText: 'Passed (≥ 90%)',
    onContinue: () => { continueCalled = true; }
  });

  const overlay = window.document.getElementById('lmFocusCompletionOverlay');
  assert.ok(overlay, 'Overlay must be created in document body');
  assert.equal(overlay.style.display, 'flex');
  assert.match(overlay.innerHTML, /Focus Mode Completed/);
  assert.match(overlay.innerHTML, /Passed \(≥ 90%\)/);
  assert.match(overlay.innerHTML, /2 \/ 2/);
  assert.match(overlay.innerHTML, /100%/);
  assert.match(overlay.innerHTML, /width: 100%;/);

  // Test continue button click
  const continueBtn = window.document.getElementById('focusCompletionContinue');
  assert.ok(continueBtn, 'Continue button must exist');
  continueBtn.onclick();
  assert.equal(continueCalled, true, 'onContinue handler must be executed on click');
  assert.equal(window.document.getElementById('lmFocusCompletionOverlay'), null, 'Modal overlay must be removed after closing');

  // Test 2: Needs work completion (Score: 1/2, 50%, Needs work < 90%)
  let retryContinueCalled = false;
  window.showFocusCompletionModal({
    correctCount: 1,
    totalCount: 2,
    pct: 50,
    passed: false,
    statusText: 'Needs work (< 90%)',
    onContinue: () => { retryContinueCalled = true; }
  });

  const overlayFail = window.document.getElementById('lmFocusCompletionOverlay');
  assert.ok(overlayFail, 'Overlay must be recreated');
  assert.match(overlayFail.textContent, /Needs work \(< 90%\)/);
  assert.match(overlayFail.textContent, /1 \/ 2/);
  assert.match(overlayFail.textContent, /50%/);
  assert.match(overlayFail.innerHTML, /width: 50%;/);
  assert.match(overlayFail.innerHTML, /is-needs-work/);

  const closeBtn = window.document.getElementById('focusCompletionClose');
  assert.ok(closeBtn, 'Close button must exist');
  closeBtn.onclick();
  assert.equal(retryContinueCalled, true, 'onContinue must be executed on close button');
  assert.equal(window.document.getElementById('lmFocusCompletionOverlay'), null, 'Modal overlay must be removed after close button');
});
