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

async function verifyStudentViewForRole(role) {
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

  const staffUser = {
    id: role === 'DEVELOPER' ? 'dev_1' : 'teacher_1',
    login: role === 'DEVELOPER' ? 'TsovakDev' : 'teacher',
    name: role === 'DEVELOPER' ? 'Developer' : 'Teacher',
    role
  };
  const studentUser = {
    id: 'student_tsovak',
    login: 'student_tsovak',
    name: 'Tsovak',
    role: 'USER'
  };
  const materials = [
    { id: 2001, title: 'Unit 1 · Present Simple', date: '2099-12-20', published: true, stageRevision: 1, blocks: [] }
  ];
  const studentGroup = {
    id: 301,
    title: 'B1 Evening',
    date: '2099-12-20',
    revision: 1,
    studentCount: 1,
    lessonIds: [2001],
    examIds: [501]
  };
  const studentExam = {
    id: 501,
    title: 'B1 Final Exam',
    level: 'B1',
    groupId: 301,
    published: true,
    blocks: []
  };

  const requestedGroupFors = [];
  const requestedExamFors = [];

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let data = {};
    if (path === '/api/database-context') data = { provider: 'd1', revision: 3, scope: 'site' };
    else if (path === '/api/me' || path === '/api/me/account') {
      data = { user: staffUser, migrationCapabilities: { learningWorkbench: true } };
    } else if (path === '/api/me/state') {
      data = { bootstrap: true, stats: {}, added: [], songs: [], settings: {}, counts: { lessons: 1 }, stageActivity: {} };
    } else if (path === '/api/me/themes') {
      data = { theme: 'sky', themes: [], revision: 0, customRevision: 0 };
    } else if (path === '/api/groups') {
      const forId = url.searchParams.get('for');
      if (forId) requestedGroupFors.push(forId);
      data = { groups: forId === studentUser.id ? [studentGroup] : [] };
    } else if (path === '/api/lessons' || path === `/api/admin/users/${studentUser.id}/lessons`) {
      data = { materials };
    } else if (path === '/api/exams') {
      const forId = url.searchParams.get('for');
      if (forId) requestedExamFors.push(forId);
      data = { exams: forId === studentUser.id ? [studentExam] : [] };
    } else if (path === '/api/exams/work') {
      data = { work: [] };
    } else if (path === `/api/admin/users/${studentUser.id}/state`) {
      data = { stats: {}, added: [], songs: [], learned: [], variants: {} };
    } else if (path === '/api/admin/users') {
      data = { users: [staffUser, studentUser] };
    } else if (path === '/api/admin/registrations') {
      data = { registrations: [] };
    } else if (path === '/api/admin/changes') {
      data = { changes: [] };
    } else if (path === '/api/groups/members') {
      data = { members: [{ groupId: 301, accountId: studentUser.id }] };
    } else if (path === '/api/accounts/group-teachers') {
      data = { assignments: [] };
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
  });

  try {
    await page.goto(`http://127.0.0.1:${port}`);
    await page.waitForTimeout(500);

    await page.evaluate((student) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.account = 'open-pages';
      btn.dataset.id = student.id;
      btn.dataset.login = student.login;
      btn.dataset.role = student.role;
      btn.dataset.email = '';
      btn.dataset.name = student.name;
      document.body.appendChild(btn);
      btn.click();
      btn.remove();
    }, studentUser);
    await page.waitForFunction(() => {
      const bar = document.getElementById('viewBar')?.textContent || '';
      const grp = document.getElementById('homeGroupTitle')?.textContent || '';
      const note = document.getElementById('homeNextLessonNote')?.textContent || '';
      return bar.includes('Viewing student_tsovak') && grp === 'B1 Evening' && note === 'Unit 1 · Present Simple';
    }, { timeout: 3000 }).catch(() => {});

    const state = await page.evaluate(() => {
      const visible = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return { exists: false, visible: false };
        const rect = el.getBoundingClientRect();
        return { exists: true, hidden: el.hidden, visible: !el.hidden && rect.width > 0 && rect.height > 0 };
      };
      return {
        viewBarText: document.getElementById('viewBar')?.textContent || '',
        home: visible('.side nav [data-jump="home"]'),
        days: visible('.side nav [data-jump="days"]'),
        groups: visible('.side nav [data-jump="groups"]'),
        exams: visible('.side nav [data-jump="exams"]'),
        archive: visible('.side nav [data-jump="archive"]'),
        groupTitle: document.getElementById('homeGroupTitle')?.textContent || '',
        nextLessonNote: document.getElementById('homeNextLessonNote')?.textContent || '',
        openGroupJump: document.querySelector('[data-home-group-open]')?.dataset.jump || ''
      };
    });

    assert.ok(state.viewBarText.includes('Viewing student_tsovak'), `${role}: viewBar must be shown`);
    assert.equal(state.home.visible, true, `${role}: Home nav button must be visible in student view`);
    assert.equal(state.days.visible, true, `${role}: Lessons nav button must be visible in student view`);
    assert.equal(state.groups.visible, true, `${role}: Groups nav button must be visible in student view`);
    assert.equal(state.exams.visible, true, `${role}: Exam nav button must be visible in student view`);
    assert.equal(state.archive.visible, false, `${role}: Archive nav button must stay hidden in student view`);
    assert.equal(state.groupTitle, 'B1 Evening', `${role}: Student group must load on Home dashboard`);
    assert.equal(state.nextLessonNote, 'Unit 1 · Present Simple', `${role}: Next upcoming lesson must load on Home dashboard`);
    assert.equal(state.openGroupJump, 'days', `${role}: Open group button must route to Lessons (days)`);
    assert.ok(requestedGroupFors.includes(studentUser.id), `${role}: /api/groups?for=student must be requested`);
    assert.ok(requestedExamFors.includes(studentUser.id), `${role}: /api/exams?for=student must be requested`);
  } finally {
    await browser.close();
    server.close();
  }
}

test('Developer and Teacher both see Lessons, Groups, and Exam when viewing a student', async () => {
  await verifyStudentViewForRole('DEVELOPER');
  await verifyStudentViewForRole('ADMIN');
});
