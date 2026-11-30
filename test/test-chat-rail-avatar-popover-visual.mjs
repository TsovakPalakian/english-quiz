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

test('Visual test: Chat rail avatar click opens profile popover and blocks photo dialog', async () => {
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

    // Open chat window
    const chatBtn = page.locator('.side nav [data-msg-open], [data-msg-open]').first();
    await chatBtn.waitFor({ state: 'attached' });
    await chatBtn.click();

    const chatSection = page.locator('#messages');
    await chatSection.waitFor({ state: 'visible' });

    const msgProfile = page.locator('#msgProfile');
    await msgProfile.waitFor({ state: 'visible' });

    const popover = page.locator('#chatRailProfilePopover');
    assert.equal(await popover.count(), 1, '#chatRailProfilePopover exists in chat DOM');
    assert.equal(await popover.getAttribute('hidden'), '', 'Popover is initially hidden');

    // Test across sky, dark, sand themes
    for (const theme of ['sky', 'dark', 'sand']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);

      // Click on avatar to open popover
      await msgProfile.click();

      // Check popover is visible
      assert.equal(await popover.isVisible(), true, `Popover must be visible in theme ${theme}`);
      assert.equal(await popover.getAttribute('hidden'), null, `Popover attribute hidden is removed in theme ${theme}`);

      // Verify no photo dialog modal was opened
      const photoDialogCount = await page.locator('.chat-avatar-dialog').count();
      assert.equal(photoDialogCount, 0, `No photo modal dialog should open in theme ${theme}`);

      // Verify popover layout dimensions
      const box = await popover.boundingBox();
      assert.ok(box, `Popover has bounding box in theme ${theme}`);
      assert.ok(box.width >= 300, `Popover width must be >= 300px in theme ${theme}`);
      assert.ok(box.height >= 200, `Popover height must be >= 200px in theme ${theme}`);

      // Verify position is right next to rail
      const railBox = await page.locator('.chat-rail').boundingBox();
      assert.ok(box.x >= railBox.x + railBox.width - 5, `Popover must be positioned to the right of chat rail in theme ${theme}`);

      // Click avatar again to close
      await msgProfile.click();
      assert.equal(await popover.isVisible(), false, `Popover must be hidden after second click in theme ${theme}`);
    }

    await browser.close();
  } finally {
    server.close();
  }
});
