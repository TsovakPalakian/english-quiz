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

test('Visual test: Chat rail exit button removal and settings retention across themes', async () => {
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });

    const adminUser = { id: '1'.repeat(32), login: 'lead_admin', name: 'Lead Admin', role: 'DEVELOPER' };
    const studentUser = { id: '2'.repeat(32), login: 'student_1', name: 'Student 1', role: 'USER', active: 1 };

    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      let data = {};

      if (path === '/api/database-context') data = { provider: 'd1', revision: 3, scope: 'site' };
      if (path === '/api/me' || path === '/api/me/account') data = { user: adminUser };
      if (path === '/api/me/state') data = { bootstrap: true, stats: {}, added: [], songs: [], settings: {}, counts: { lessons: 2 }, stageActivity: {} };
      if (path === '/api/me/themes') data = { theme: 'sky', themes: [], revision: 0, customRevision: 0 };
      if (path === '/api/groups') data = { groups: [{ id: 41, title: 'A1 Demo Group', date: '2026-10-19', revision: 1, studentCount: 1, lessonIds: [31], examIds: [] }] };
      if (path === '/api/lessons') data = { materials: [{ id: 31, title: 'Day 01 Lesson', date: '2026-10-19', published: true, stageRevision: 1, blocks: [] }] };
      if (path === '/api/exams') data = { exams: [] };
      if (path === '/api/exams/work') data = { work: [] };
      if (path === '/api/admin/users') data = { users: [adminUser, studentUser] };
      if (path === '/api/admin/users/' + studentUser.id) data = { user: studentUser };
      if (path === '/api/groups/members') data = { members: [{ accountId: studentUser.id, groupId: 41 }] };
      if (path === '/api/accounts/group-teachers') data = { assignments: [{ groupId: 41, teacherIds: [adminUser.id] }] };
      if (path === '/api/messages') {
        data = {
          rooms: [{
            id: 'room-1',
            type: 'group',
            title: 'A1 Group Chat',
            snippet: 'Hello everyone!',
            time: Date.now(),
            unread: { personal: 0, learning: 1 },
            pinned: false
          }],
          groups: [],
          contacts: [{ id: studentUser.id, name: studentUser.name, login: studentUser.login }],
          unread: { personal: 0, learning: 1 },
          total: 1
        };
      }
      if (path === '/api/messages/room-1') {
        data = {
          id: 'room-1',
          type: 'group',
          title: 'A1 Group Chat',
          messages: [{
            id: 'msg-101',
            sender: studentUser.id,
            name: studentUser.name,
            text: 'Hello teacher! Question on homework.',
            time: Date.now() - 60000
          }]
        };
      }
      if (path.includes('/catalogs/')) data = { documents: {}, cards: [], next: null };

      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    });

    await page.goto('http://127.0.0.1:' + port, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof accountReady !== 'undefined' && accountReady);

    // Open chat
    const chatOpenBtn = page.locator('.side nav [data-msg-open]');
    await chatOpenBtn.waitFor({ state: 'attached' });
    await chatOpenBtn.click();

    const chatSection = page.locator('#messages');
    await chatSection.waitFor({ state: 'visible' });

    const rail = chatSection.locator('.chat-rail');
    await rail.waitFor({ state: 'visible' });

    // 1. Verify #msgExit is completely absent
    const exitBtnCount = await rail.locator('#msgExit').count();
    assert.equal(exitBtnCount, 0, '#msgExit button must not exist in chat rail');

    // 2. Verify #msgSettings is present in .chat-rail-bottom
    const railBottom = rail.locator('.chat-rail-bottom');
    const settingsBtn = railBottom.locator('#msgSettings');
    assert.equal(await settingsBtn.count(), 1, '#msgSettings must exist in .chat-rail-bottom');
    assert.equal(await settingsBtn.isVisible(), true, '#msgSettings must be visible');

    // 3. Verify .chat-rail-bottom has only 1 button child
    const bottomBtnCount = await railBottom.locator('button').count();
    assert.equal(bottomBtnCount, 1, '.chat-rail-bottom must contain exactly 1 button');

    // 4. Verify theme fidelity across Sky, Dark, Light
    for (const theme of ['sky', 'dark', 'light']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      assert.equal(await settingsBtn.isVisible(), true, `#msgSettings must remain visible in theme ${theme}`);
      const btnBox = await settingsBtn.boundingBox();
      assert.ok(btnBox && btnBox.width > 20 && btnBox.height > 20, `#msgSettings must have valid dimensions in theme ${theme}`);
    }

    // 5. Verify #msgWinClose works to close chat
    const winClose = rail.locator('#msgWinClose');
    assert.equal(await winClose.count(), 1, '#msgWinClose must exist in chat rail');
    await winClose.click();
    assert.equal(await chatSection.isVisible(), false, 'Chat must close when clicking #msgWinClose');

    await browser.close();
  } finally {
    server.close();
  }
});
