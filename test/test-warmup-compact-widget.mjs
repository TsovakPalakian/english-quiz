import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('TASK-13 Warmup Widget: HTML and CSS static structure', () => {
  const html = readFileSync(resolve('site/preview.html'), 'utf8');
  const css = readFileSync(resolve('site/preview.css'), 'utf8');

  // 1. Warmup panel and head elements
  assert.ok(html.includes('id="homeWarmupPanel"'), 'Must contain #homeWarmupPanel');
  assert.ok(html.includes('id="homeWarmupBadge"'), 'Must contain #homeWarmupBadge');
  assert.ok(html.includes('Done for today'), 'Default badge text must be Done for today');
  assert.ok(html.includes('id="startFsrsBtn"'), 'Must contain #startFsrsBtn');
  assert.ok(html.includes('start-fsrs-btn'), 'Button must include class start-fsrs-btn');
  assert.ok(html.includes('id="homeWarmupContent"'), 'Must contain #homeWarmupContent');

  // 2. CSS styles for compact state and button
  assert.ok(css.includes('.home-warmup.is-empty .home-panel-head'), 'Must define compact empty header border override');
  assert.ok(css.includes('.home-warmup.is-empty .home-warmup-content'), 'Must hide content in empty state');
  assert.ok(css.includes('.start-fsrs-btn') || css.includes('#startFsrsBtn'), 'Must define styles for startFsrsBtn');
  assert.ok(css.includes('var(--acc-s)'), 'Must use theme accent tint for button background');
  assert.ok(css.includes('var(--acc)'), 'Must use theme accent color for button text');
});

test('TASK-13 Warmup Widget: Dashboard runtime empty and due logic', () => {
  const js = readFileSync(resolve('client/57a-dashboard.js'), 'utf8');

  // Ensure Done for today text is rendered on zero due
  assert.ok(js.includes("'Done for today'"), 'Must assign Done for today when due is zero');
  assert.ok(js.includes("panel.classList.add('is-empty')"), 'Must add is-empty class on empty queue');
  assert.ok(js.includes('content.hidden = true'), 'Must hide content container on empty queue');
  assert.ok(js.includes("panel.classList.remove('is-empty')"), 'Must remove is-empty class when active card exists');
});
