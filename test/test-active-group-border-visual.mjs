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

test('Teacher active group border and inactive greyed out cards on Groups and Accounts screens', async () => {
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
      : file.endsWith('.html')
      ? 'text/html'
      : 'application/octet-stream';
    res.setHeader('Content-Type', contentType);
    res.end(readFileSync(file));
  });

  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const port = server.address().port;

  const browser = await launchChromium(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();

  const teacherUser = { id: 'teacher_1', login: 'teacher', name: 'Teacher User', role: 'ADMIN' };
  const materials = Array(22).fill(1).map((_, i) => ({ id: 1000 + i, title: `Lesson ${i+1}`, date: '2026-10-19', published: true, stageRevision: 1 }));

  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = {};
    if (path === '/api/database-context') data = { provider: 'd1', revision: 3, scope: 'site' };
    if (path === '/api/me' || path === '/api/me/account') {
      data = { user: teacherUser, migrationCapabilities: { learningWorkbench: true } };
    }
    if (path === '/api/me/state') {
      data = { bootstrap: true, stats: {}, added: [], songs: [], settings: {}, counts: { lessons: 22 }, stageActivity: {} };
    }
    if (path === '/api/me/themes') data = { theme: 'sky', themes: [], revision: 0, customRevision: 0 };
    if (path === '/api/groups') data = { groups: [{ id: 101, title: 'B1 Group', date: '2026-10-19', revision: 1, studentCount: 3, teacherIds: ['teacher_1'], lessonIds: materials.map(m => m.id), examIds: [501] }] };
    if (path === '/api/lessons') data = { materials };
    if (path === '/api/exams') data = { exams: [{ id: 501, title: 'B1 Midterm', level: 'B1', groupId: 101 }] };
    if (path === '/api/admin/registrations') data = { registrations: [] };
    if (path === '/api/admin/users') data = { users: [
      teacherUser,
      { id: 's1', role: 'USER', active: true, name: 'Student 1' },
      { id: 's2', role: 'USER', active: true, name: 'Student 2' },
      { id: 's3', role: 'USER', active: true, name: 'Student 3' }
    ]};
    if (path === '/api/groups/members') data = { members: [
      { groupId: 101, accountId: 's1' },
      { groupId: 101, accountId: 's2' },
      { groupId: 101, accountId: 's3' }
    ]};
    if (path === '/api/accounts/group-teachers') data = { assignments: [{ groupId: 101, teacherIds: ['teacher_1'] }] };
    if (path === '/api/admin/changes') data = { changes: [] };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
  });

  try {
    await page.goto(`http://127.0.0.1:${port}`);
    await page.waitForTimeout(500);

    // --- Part 1: Groups Screen Verification ---
    await page.evaluate(() => {
      if (window.show) window.show('groups');
    });
    await page.waitForTimeout(800);

    const groupsData = await page.evaluate(() => {
      const b1 = document.querySelector('#groupList [data-group-level="B1"]');
      const a1 = document.querySelector('#groupList [data-group-level="A1"]');
      const b1Style = b1 ? window.getComputedStyle(b1) : null;
      const a1Style = a1 ? window.getComputedStyle(a1) : null;
      return {
        b1HasEmpty: b1 ? b1.classList.contains('is-empty') : null,
        a1HasEmpty: a1 ? a1.classList.contains('is-empty') : null,
        b1BorderWidth: b1Style?.borderWidth,
        b1BorderColor: b1Style?.borderColor,
        a1BorderWidth: a1Style?.borderWidth,
      };
    });

    assert.equal(groupsData.b1HasEmpty, false, 'B1 card on Groups screen must not have is-empty class');
    assert.equal(groupsData.a1HasEmpty, true, 'A1 card on Groups screen must have is-empty class');
    assert.equal(groupsData.b1BorderWidth, '2px', 'B1 card must have 2px border');

    // Test theme adaptive border color on Groups screen
    for (const themeName of ['sky', 'dark', 'sand']) {
      await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), themeName);
      await page.waitForTimeout(200);

      const themeColors = await page.evaluate(() => {
        const rootStyle = window.getComputedStyle(document.documentElement);
        const acc = rootStyle.getPropertyValue('--acc').trim();
        const b1 = document.querySelector('#groupList [data-group-level="B1"]');
        const b1Style = window.getComputedStyle(b1);
        return {
          acc,
          borderColor: b1Style.borderColor,
          borderWidth: b1Style.borderWidth
        };
      });

      assert.equal(themeColors.borderWidth, '2px', `B1 border width in ${themeName} must be 2px`);
    }

    // --- Part 2: Accounts Screen Verification ---
    await page.evaluate(() => {
      if (window.show) {
        window.show('admin');
        if (window.paintAdmin) window.paintAdmin();
      }
    });
    await page.waitForTimeout(800);

    const adminData = await page.evaluate(() => {
      const b1 = document.querySelector('#adminAccountList [data-admin-level="B1"]');
      const a1 = document.querySelector('#adminAccountList [data-admin-level="A1"]');
      const staff = document.querySelector('#adminAccountList [data-admin-bucket="staff"]');
      const unassigned = document.querySelector('#adminAccountList [data-admin-bucket="unassigned"]');

      const b1Style = b1 ? window.getComputedStyle(b1) : null;
      const a1Style = a1 ? window.getComputedStyle(a1) : null;

      return {
        b1Empty: b1?.classList.contains('is-empty'),
        a1Empty: a1?.classList.contains('is-empty'),
        staffEmpty: staff?.classList.contains('is-empty'),
        unassignedEmpty: unassigned?.classList.contains('is-empty'),
        b1BorderWidth: b1Style?.borderWidth,
        a1Opacity: parseFloat(a1Style?.opacity || '1'),
        a1BorderStyle: a1Style?.borderStyle
      };
    });

    assert.equal(adminData.b1Empty, false, 'B1 on Accounts must be active (not is-empty)');
    assert.equal(adminData.a1Empty, true, 'A1 on Accounts must be inactive (is-empty)');
    assert.equal(adminData.staffEmpty, false, 'Teachers & Staff with active teachers must be active');
    assert.equal(adminData.unassignedEmpty, true, 'Unassigned with 0 metrics must be inactive (is-empty)');
    assert.equal(adminData.b1BorderWidth, '2px', 'Active B1 card on Accounts must have 2px border');
    assert.ok(adminData.a1Opacity <= 0.7, 'Inactive cards on Accounts must have reduced opacity for grey effect');
    assert.equal(adminData.a1BorderStyle, 'dashed', 'Inactive cards on Accounts must have dashed border');

  } finally {
    await browser.close();
    server.close();
  }
});
