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

test('Visual test: Header popover persists open state when selecting status buttons', async () => {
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
      avatarUrl: ''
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

    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle' });

    const pill = page.locator('#userProfilePill');
    await pill.waitFor({ state: 'visible' });
    await pill.click();

    const popover = page.locator('#userProfilePopover');
    await popover.waitFor({ state: 'visible' });
    assert.equal(await popover.isVisible(), true, 'Header popover must be visible after click');

    // Attach marker to popover DOM element to verify node is never re-created
    await page.evaluate(() => {
      document.getElementById('userProfilePopover').dataset.testPersistentNode = 'true';
    });

    const inClassBtn = popover.locator('[data-status-val="in_class"]');
    const awayBtn = popover.locator('[data-status-val="away"]');
    const onlineBtn = popover.locator('[data-status-val="online"]');

    // Click In Class
    await inClassBtn.click();
    await page.waitForTimeout(300);
    assert.equal(await popover.isVisible(), true, 'Header popover must remain visible after clicking In Class');
    assert.ok(await inClassBtn.evaluate(el => el.classList.contains('is-active')), 'In Class button is active');
    const marker1 = await page.evaluate(() => document.getElementById('userProfilePopover')?.dataset.testPersistentNode);
    assert.equal(marker1, 'true', 'Popover DOM node must not be destroyed when switching to In Class');

    // Click Away
    await awayBtn.click();
    await page.waitForTimeout(300);
    assert.equal(await popover.isVisible(), true, 'Header popover must remain visible after clicking Away');
    assert.ok(await awayBtn.evaluate(el => el.classList.contains('is-active')), 'Away button is active');
    const marker2 = await page.evaluate(() => document.getElementById('userProfilePopover')?.dataset.testPersistentNode);
    assert.equal(marker2, 'true', 'Popover DOM node must not be destroyed when switching to Away');

    // Click Online
    await onlineBtn.click();
    await page.waitForTimeout(300);
    assert.equal(await popover.isVisible(), true, 'Header popover must remain visible after clicking Online');
    assert.ok(await onlineBtn.evaluate(el => el.classList.contains('is-active')), 'Online button is active');
    const marker3 = await page.evaluate(() => document.getElementById('userProfilePopover')?.dataset.testPersistentNode);
    assert.equal(marker3, 'true', 'Popover DOM node must not be destroyed when switching to Online');

    await browser.close();
  } finally {
    server.close();
  }
});
