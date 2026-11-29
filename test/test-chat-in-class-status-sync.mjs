import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));

import { setPresence, record, publicProfile } from '../src/chat-profiles.mjs';

const chatHtml = fs.readFileSync('production/chat.html', 'utf8');
const chatJs = fs.readFileSync('production/chat.js', 'utf8');
const userProfilePillJs = fs.readFileSync('client/20a-user-profile-pill.js', 'utf8');
const previewCss = fs.readFileSync('site/preview.css', 'utf8');
const chatCss = fs.readFileSync('production/chat.css', 'utf8');

function createChatWindow(initialUser = null) {
  const win = new Window({ url: 'https://preview.invalid/' });
  const doc = win.document;
  doc.body.innerHTML = `
    <header class="shell-header" id="shellHeader">
      <div class="shell-header-right" id="userProfilePillHost"></div>
    </header>
    ${chatHtml}
  `;

  if (!win.HTMLDialogElement.prototype.showModal) {
    win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  }

  win.setInterval = (fn, ms) => {
    const t = setInterval(fn, ms);
    t.unref?.();
    return t;
  };
  win.setTimeout = (fn, ms) => {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  };

  win.esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  win.authUser = initialUser || {
    id: 1,
    login: 'tsovak',
    name: 'Tsovak Palakian',
    email: 'tsovakyerevan1@gmail.com',
    role: 'DEVELOPER'
  };
  win.lucide = { createIcons: () => {} };
  win.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  win.requestAnimationFrame = (cb) => setTimeout(cb, 0);

  win.NotificationSounds = {
    load: () => {},
    unlock: async () => {},
    playFor: async () => {},
    play: async () => {}
  };

  return { win, doc };
}

test('Unit test: Teacher role priority displays 📚 Teacher for teacher account with group assignment', () => {
  const { win, doc } = createChatWindow({
    id: 1,
    login: 'instructor_staff',
    name: 'Group Instructor',
    email: 'staff@example.com',
    role: 'DEVELOPER'
  });
  win.groupDirectory = { assignments: [{ groupId: 10, teacherIds: [1] }] };

  win.eval(userProfilePillJs);
  win.paintUserProfilePill();

  const roleChip = doc.querySelector('.popover-role-chip');
  assert.ok(roleChip, 'Role chip should exist in profile popover');
  assert.ok(roleChip.classList.contains('role-teacher'), 'Role chip should have class role-teacher');
  assert.ok(roleChip.textContent.includes('📚'), 'Role chip should contain book emoji');
  assert.ok(roleChip.textContent.includes('Teacher'), 'Role chip should say Teacher instead of Support');
});

test('Unit test: Student role displays 🎒 Student for student account with USER role', () => {
  const { win, doc } = createChatWindow({
    id: 2,
    login: 'student_learner',
    name: 'Student Learner',
    email: 'student@example.com',
    role: 'USER'
  });

  win.eval(userProfilePillJs);
  win.paintUserProfilePill();

  const roleChip = doc.querySelector('.popover-role-chip');
  assert.ok(roleChip, 'Role chip should exist in profile popover');
  assert.ok(roleChip.classList.contains('role-student'), 'Role chip should have class role-student');
  assert.ok(roleChip.textContent.includes('🎒'), 'Role chip should contain backpack emoji');
  assert.ok(roleChip.textContent.includes('Student'), 'Role chip should say Student');
});

test('Unit test: Support role displays ⚙️ Support with gear emoji for staff account not assigned to groups', () => {
  const { win, doc } = createChatWindow({
    id: 3,
    login: 'support_engineer',
    name: 'Support Engineer',
    email: 'engineer@example.com',
    role: 'DEVELOPER'
  });

  win.eval(userProfilePillJs);
  win.paintUserProfilePill();

  const roleChip = doc.querySelector('.popover-role-chip');
  assert.ok(roleChip, 'Role chip should exist in profile popover');
  assert.ok(roleChip.classList.contains('role-admin'), 'Role chip should have class role-admin');
  assert.ok(roleChip.textContent.includes('⚙️'), 'Role chip should contain gear emoji instead of crown');
  assert.ok(!roleChip.textContent.includes('👑'), 'Role chip must not contain crown emoji');
  assert.ok(roleChip.textContent.includes('Support'), 'Role chip should say Support');
});

test('Unit test: getSubjectPresence resolves statuses correctly for in_class, away, online, offline', () => {
  const { win } = createChatWindow();
  win.eval(chatJs);

  assert.equal(typeof win.getSubjectPresence, 'function', 'getSubjectPresence must be exposed on window');

  win.localStorage.setItem('lumiscia-user-status:10', 'in_class');
  win.localStorage.setItem('lumiscia-user-status:20', 'away');
  win.localStorage.setItem('lumiscia-user-status:30', 'online');

  const p1 = win.getSubjectPresence('10', { id: '10', online: true });
  assert.equal(p1.status, 'in_class');
  assert.equal(p1.className, ' is-in_class');
  assert.equal(p1.label, 'In class');
  assert.equal(p1.title, 'In Class');

  const p2 = win.getSubjectPresence('20', { id: '20', online: true });
  assert.equal(p2.status, 'away');
  assert.equal(p2.className, ' is-away');
  assert.equal(p2.label, 'Away');
  assert.equal(p2.title, 'Away');

  const p3 = win.getSubjectPresence('30', { id: '30', online: true });
  assert.equal(p3.status, 'online');
  assert.equal(p3.className, ' is-online');
  assert.equal(p3.label, 'Online');
  assert.equal(p3.title, 'Online');

  const p4 = win.getSubjectPresence('40', { id: '40', online: false });
  assert.equal(p4.status, 'offline');
  assert.equal(p4.className, '');
  assert.equal(p4.label, 'Offline');
});

test('Unit test: paintProfiles renders presence classes on data-avatar-subject and updates data-presence-subject', () => {
  const { win, doc } = createChatWindow();
  win.localStorage.setItem('lumiscia-user-status:10', 'in_class');
  win.eval(chatJs);

  const container = doc.createElement('div');
  container.innerHTML = `
    <span class="chat-avatar" data-avatar-subject="10" data-avatar-name="Tsovak Palakian"></span>
    <span data-presence-subject="10">Online</span>
  `;
  doc.body.appendChild(container);

  win.paintProfiles();

  const dot = container.querySelector('.chat-presence');
  assert.ok(dot, 'chat-presence element must be rendered');
  assert.ok(dot.classList.contains('is-in_class'), 'dot must have is-in_class class');

  const presenceLabel = container.querySelector('[data-presence-subject="10"]');
  assert.equal(presenceLabel.textContent, 'In class', 'Presence subject label must be updated to In class');
});

test('Unit test: Incoming message sound is muted when user status is in_class or away', () => {
  const { win } = createChatWindow();

  let soundPlayed = false;
  win.NotificationSounds = {
    load: () => {},
    unlock: async () => {},
    playFor: async () => { soundPlayed = true; },
    play: async () => { soundPlayed = true; }
  };

  win.eval(chatJs);

  const event = {
    room: { id: 'room_1', sound: 'alert1' },
    message: { id: 101, senderId: 'peer_1', category: 'personal' }
  };

  // Test in_class -> must be muted
  win.localStorage.setItem('lumiscia-user-status', 'in_class');
  win.messageSound(event, true);
  assert.equal(soundPlayed, false, 'Sound should not play when userStatus is in_class');

  // Test away -> must be muted
  win.localStorage.setItem('lumiscia-user-status', 'away');
  event.message.id = 102;
  win.messageSound(event, true);
  assert.equal(soundPlayed, false, 'Sound should not play when userStatus is away');

  // Test online -> sound must play
  win.localStorage.setItem('lumiscia-user-status', 'online');
  event.message.id = 103;
  win.messageSound(event, true);
  assert.equal(soundPlayed, true, 'Sound should play when userStatus is online');
});

test('Unit test: Server setPresence and publicProfile preserve and broadcast in_class presence status', async () => {
  const store = {
    data: new Map(),
    get(key, def) { return this.data.has(key) ? this.data.get(key) : def; },
    set(key, val) { this.data.set(key, val); },
    sql: {
      exec() { return { toArray() { return []; } }; }
    },
    env: {}
  };

  // 1. Initial presence online
  await setPresence(store, { id: 'teacher_10', online: true });
  const pOnline = publicProfile(record(store, 'teacher_10'));
  assert.equal(pOnline.online, true);
  assert.equal(pOnline.status, 'online');

  // 2. Set status to in_class
  await setPresence(store, { id: 'teacher_10', online: true, status: 'in_class' });
  const pInClass = publicProfile(record(store, 'teacher_10'));
  assert.equal(pInClass.online, true);
  assert.equal(pInClass.status, 'in_class');

  // 3. Set status to away
  await setPresence(store, { id: 'teacher_10', online: true, status: 'away' });
  const pAway = publicProfile(record(store, 'teacher_10'));
  assert.equal(pAway.online, true);
  assert.equal(pAway.status, 'away');

  // 4. When user disconnects (online: false), status resolves to offline
  await setPresence(store, { id: 'teacher_10', online: false, status: 'in_class' });
  const pOffline = publicProfile(record(store, 'teacher_10'));
  assert.equal(pOffline.online, false);
  assert.equal(pOffline.status, 'offline');
});

test('Unit test: Real-time profile event update syncs peer in_class status and updates DOM dots', () => {
  const { win, doc } = createChatWindow({ id: 2, login: 'student_1', name: 'Student One', role: 'USER' });
  win.eval(chatJs);

  const container = doc.createElement('div');
  container.innerHTML = `
    <span class="chat-avatar" data-avatar-subject="1" data-avatar-name="Tsovak Palakian"></span>
    <span data-presence-subject="1" class="peer-subtitle">Online</span>
  `;
  doc.body.appendChild(container);

  // Initial state with teacher online
  win.chatReceive({
    profile: {
      id: '1',
      name: 'Tsovak Palakian',
      online: true,
      status: 'online'
    }
  });
  const subtitle = container.querySelector('.peer-subtitle');
  assert.equal(subtitle.textContent, 'Online');

  // Simulate server broadcasting profile update event to student: teacher changed to in_class
  win.chatReceive({
    profile: {
      id: '1',
      name: 'Tsovak Palakian',
      online: true,
      status: 'in_class'
    }
  });

  const dot = container.querySelector('.chat-presence');
  assert.ok(dot, 'chat-presence element must exist on avatar');
  assert.ok(dot.classList.contains('is-in_class'), 'dot must have is-in_class class when peer profile updates to in_class');
  assert.equal(subtitle.textContent, 'In class', 'peer subtitle must immediately display In class');
});

test('Unit test: syncStatusDots dispatches lumiscia:user-status-changed when lesson becomes active', () => {
  const { win, doc } = createChatWindow({ id: 1, login: 'tsovak', name: 'Tsovak Palakian', role: 'DEVELOPER' });
  win.eval(userProfilePillJs);

  let eventFired = null;
  win.addEventListener('lumiscia:user-status-changed', (e) => {
    eventFired = e.detail;
  });

  // Switch to material section
  const section = doc.createElement('section');
  section.id = 'material';
  section.className = 'on';
  doc.body.appendChild(section);

  win.syncStatusDots();
  assert.ok(eventFired, 'Event must fire when user enters lesson screen');
  assert.equal(eventFired.status, 'in_class', 'Event detail status must be in_class');
});

test('Visual test: Playwright validates pixel colors and styles across Sky, Dark, Sand themes', async () => {
  const browser = await launchChromium(chromium);
  try {
    for (const theme of ['sky', 'dark', 'sand']) {
      const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
      const html = `<!DOCTYPE html>
      <html lang="en" data-theme="${theme}">
      <head>
        <meta charset="UTF-8">
        <style>
          ${previewCss}
          ${chatCss}
          body { background: var(--bg); color: var(--ink); padding: 20px; font-family: system-ui; }
        </style>
      </head>
      <body>
        <div class="user-profile-popover" style="display:block; position:static;">
          <div class="popover-role-chip role-teacher">
            <span>📚</span><span>Teacher</span>
          </div>
        </div>
        <div data-avatar-subject="1" style="width:40px;height:40px;">
          <span class="chat-presence is-in_class"></span>
        </div>
        <div data-avatar-subject="2" style="width:40px;height:40px;">
          <span class="chat-presence is-away"></span>
        </div>
        <div id="msgRoomSubtitle">In class</div>
      </body>
      </html>`;
      await page.setContent(html);

      const amberDotColor = await page.$eval('.chat-presence.is-in_class', (el) => window.getComputedStyle(el).backgroundColor);
      // rgb(245, 158, 11) is #f59e0b
      assert.equal(amberDotColor, 'rgb(245, 158, 11)', `Presence dot in_class must be amber (#f59e0b) in ${theme}`);

      const awayDotColor = await page.$eval('.chat-presence.is-away', (el) => window.getComputedStyle(el).backgroundColor);
      // rgb(148, 163, 184) is #94a3b8
      assert.equal(awayDotColor, 'rgb(148, 163, 184)', `Presence dot away must be gray (#94a3b8) in ${theme}`);

      await page.close();
    }
  } finally {
    await browser.close();
  }
});
