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

test('Visual test: Chat rail popover status buttons have colors and popover persists on click', async () => {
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
      : file.endsWith('.jpg')
      ? 'image/jpeg'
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    const adminUser = {
      id: '1'.repeat(32),
      login: 'tsovak',
      name: 'Tsovak Palakian',
      email: 'tsovakyerevan1@gmail.com',
      role: 'ADMIN',
      avatarUrl: '/api/messages/avatar?subject=' + '1'.repeat(32)
    };

    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      let data = {};
      if (path === '/api/database-context') data = { provider: 'd1', revision: 3, scope: 'site' };
      if (path === '/api/me' || path === '/api/me/account') data = { user: adminUser };
      if (path === '/api/me/state') data = { bootstrap: true, stats: {}, added: [], songs: [], settings: {}, counts: { lessons: 2 }, stageActivity: {} };
      if (path === '/api/me/themes') data = { theme: 'sky', themes: [], revision: 0, customRevision: 0 };
      if (path === '/api/groups') data = { groups: [] };
      if (path === '/api/lessons') data = { materials: [] };
      if (path === '/api/exams') data = { exams: [] };
      if (path === '/api/admin/users') data = { users: [adminUser] };
      if (path === '/api/messages') {
        data = { rooms: [], groups: [], contacts: [], unread: { personal: 0, learning: 0 }, total: 0 };
      }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    });

    await page.goto('http://127.0.0.1:' + port, { waitUntil: 'networkidle' });

    // Open chat
    const chatBtn = page.locator('.side nav [data-msg-open], [data-msg-open]').first();
    await chatBtn.waitFor({ state: 'attached' });
    await chatBtn.click();

    const chatSection = page.locator('#messages');
    await chatSection.waitFor({ state: 'visible' });

    const msgProfile = page.locator('#msgProfile');
    await msgProfile.waitFor({ state: 'visible' });

    // Open chat rail popover
    await msgProfile.click();

    const popover = page.locator('#chatRailProfilePopover');
    await popover.waitFor({ state: 'visible' });
    assert.equal(await popover.isVisible(), true, 'Chat rail popover must be visible');

    const inClassBtn = popover.locator('[data-status-val="in_class"]');
    const awayBtn = popover.locator('[data-status-val="away"]');
    const onlineBtn = popover.locator('[data-status-val="online"]');

    assert.equal(await inClassBtn.count(), 1, 'In Class button exists');
    assert.equal(await awayBtn.count(), 1, 'Away button exists');
    assert.equal(await onlineBtn.count(), 1, 'Online button exists');

    // Verify buttons are styled (not transparent unstyled buttons)
    const inClassBg = await inClassBtn.evaluate(el => window.getComputedStyle(el).backgroundColor);
    assert.notEqual(inClassBg, 'rgba(0, 0, 0, 0)', 'In Class button must not have transparent background');
    assert.notEqual(inClassBg, 'transparent', 'In Class button must have styled background');

    // Click In Class button
    await inClassBtn.click();
    await page.waitForTimeout(100);

    // Popover must remain visible
    assert.equal(await popover.isVisible(), true, 'Popover must remain visible after clicking In Class');
    const activeInClassBg = await inClassBtn.evaluate(el => window.getComputedStyle(el).backgroundColor);
    assert.ok(activeInClassBg && activeInClassBg !== 'rgba(0, 0, 0, 0)', 'Active In Class button has non-transparent background');
    assert.match(activeInClassBg, /rgb\((?:245,\s*158,\s*11|255,\s*181,\s*52)\)/, 'Active In Class button has warm/yellow background');

    // Click Away button
    await awayBtn.click();
    await page.waitForTimeout(100);

    // Popover must remain visible
    assert.equal(await popover.isVisible(), true, 'Popover must remain visible after clicking Away');
    const activeAwayBg = await awayBtn.evaluate(el => window.getComputedStyle(el).backgroundColor);
    assert.ok(activeAwayBg && activeAwayBg !== 'rgba(0, 0, 0, 0)', 'Active Away button has non-transparent background');
    assert.match(activeAwayBg, /rgb\((?:100,\s*116,\s*139|148,\s*163,\s*184|78,\s*110,\s*134)\)/, 'Active Away button has gray/mute background');

    // Click Online button
    await onlineBtn.click();
    await page.waitForTimeout(100);

    // Popover must remain visible
    assert.equal(await popover.isVisible(), true, 'Popover must remain visible after clicking Online');
    const activeOnlineBg = await onlineBtn.evaluate(el => window.getComputedStyle(el).backgroundColor);
    assert.ok(activeOnlineBg && activeOnlineBg !== 'rgba(0, 0, 0, 0)', 'Active Online button has non-transparent background');
    assert.match(activeOnlineBg, /rgb\((?:16,\s*185,\s*129|18,\s*163,\s*107|36,\s*216,\s*138|27,\s*138,\s*74)\)/, 'Active Online button has green/ok background');

    await browser.close();
  } catch (err) {
    console.error('TEST ERROR:', err);
    throw err;
  } finally {
    server.close();
  }
});
