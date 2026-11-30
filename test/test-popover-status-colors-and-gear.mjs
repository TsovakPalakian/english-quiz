import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('CSS rules define distinct active colors for online, in_class, and away status buttons', () => {
  const css = fs.readFileSync('site/preview.css', 'utf8');

  // Verify online status color rule
  assert.match(
    css,
    /\.popover-status-btn\.is-active\[data-status-val="online"\]\s*\{\s*background:\s*var\(--ok,\s*#10b981\);/m,
    'Online status button has green background (#10b981)'
  );

  // Verify in_class status color rule
  assert.match(
    css,
    /\.popover-status-btn\.is-active\[data-status-val="in_class"\]\s*\{\s*background:\s*var\(--warm,\s*#f59e0b\);/m,
    'In Class status button has yellow/warm background (#f59e0b)'
  );

  // Verify away status color rule
  assert.match(
    css,
    /\.popover-status-btn\.is-active\[data-status-val="away"\]\s*\{\s*background:\s*var\(--mute,\s*#64748b\);/m,
    'Away status button has gray/mute background (#64748b)'
  );
});

test('Popover template uses symmetric 8-tooth Lucide gear SVG with round caps and joins', () => {
  const pillJs = fs.readFileSync('client/20a-user-profile-pill.js', 'utf8');

  assert.match(
    pillJs,
    /<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">/,
    'Settings button in popover uses standard round linecap and join'
  );
});
