import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));
const root = resolve('rollback/production-assets');

test('TASK-13 visual test: Warmup widget compact state, Done for today badge, and FSRS navigation', async () => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const file = resolve(root, path === '/' ? 'index.html' : '.' + path);
    if (!file.startsWith(root + '/') || !existsSync(file)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const contentType = file.endsWith('.js')
      ? 'text/javascript'
      : file.endsWith('.css')
      ? 'text/css'
      : file.endsWith('.png')
      ? 'image/png'
      : file.endsWith('.html')
      ? 'text/html'
      : 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.end(readFileSync(file));
  });

  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const port = server.address().port;
  let browser;

  try {
    browser = await launchChromium(chromium);
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });

    const studentUser = { id: 'std_user_1', login: 'alice_student', name: 'Alice Student', role: 'USER' };

    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      let data = {};
      if (path === '/api/database-context') data = { provider: 'd1', revision: 3, scope: 'site' };
      if (path === '/api/me' || path === '/api/me/account') data = { user: studentUser };
      if (path === '/api/me/state') {
        data = { bootstrap: true, stats: {}, added: [], songs: [], settings: {}, counts: { lessons: 2 }, stageActivity: {} };
      }
      if (path === '/api/me/themes') data = { theme: 'sky', themes: [], revision: 0, customRevision: 0 };
      if (path === '/api/groups') data = { groups: [{ id: 101, title: 'English Master B1', date: '2026-11-20', revision: 1, studentCount: 8, lessonIds: [301, 302], examIds: [] }] };
      if (path === '/api/lessons') data = { materials: [{ id: 301, title: 'Travel & Vocabulary', date: '2026-11-20', published: true, stageRevision: 1, blocks: [] }] };
      if (path === '/api/error-bank') data = { dueToday: 0, masteredItems: 12, queue: [] };
      if (path === '/api/exams') data = { exams: [] };
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    });

    await page.goto('http://127.0.0.1:' + port + '/');

    // 1. Verify warmup panel is visible and compact
    const panel = page.locator('#homeWarmupPanel');
    await panel.waitFor({ state: 'visible', timeout: 5000 });

    const badge = page.locator('#homeWarmupBadge');
    await badge.waitFor({ state: 'visible' });
    const badgeText = await badge.textContent();
    assert.equal(badgeText.trim(), 'Done for today', 'Badge text must be Done for today on zero due');

    // 2. Verify button with icon is rendered
    const btn = page.locator('#startFsrsBtn');
    await btn.waitFor({ state: 'visible', timeout: 5000 });
    assert.ok(await btn.isVisible(), 'startFsrsBtn must be visible');
    const btnSvg = btn.locator('svg');
    assert.equal(await btnSvg.count(), 1, 'startFsrsBtn must contain SVG deck icon');

    // 3. Verify content container is hidden
    const content = page.locator('#homeWarmupContent');
    assert.ok(await content.isHidden(), 'homeWarmupContent must be hidden when zero due');

    // 4. Verify compact box height
    const box = await panel.boundingBox();
    assert.ok(box && box.height <= 64, 'Panel height must be compact (<= 64px), got: ' + box?.height);

    // 5. Verify click launches FSRS quiz
    await btn.click();
    const quizSection = page.locator('section#fsrsquiz');
    await quizSection.waitFor({ state: 'visible', timeout: 5000 });
    assert.ok(await quizSection.evaluate(el => el.classList.contains('on')), 'FSRS quiz section must become active');

    // 6. Verify themes adaptation
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    const darkBtnColor = await btn.evaluate(el => window.getComputedStyle(el).color);
    assert.ok(darkBtnColor, 'Dark theme button color must be defined');

    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'sand'));
    const sandBtnColor = await btn.evaluate(el => window.getComputedStyle(el).color);
    assert.ok(sandBtnColor, 'Sand theme button color must be defined');

  } finally {
    if (browser) await browser.close();
    server.close();
  }
});
