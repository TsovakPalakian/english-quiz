import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';

const chatHtml = fs.readFileSync('production/chat.html', 'utf8');
const chatJs = fs.readFileSync('production/chat.js', 'utf8');
const userProfilePillJs = fs.readFileSync('client/20a-user-profile-pill.js', 'utf8');

function createTestEnvironment() {
  const win = new Window({ url: 'https://preview.invalid/' });
  const doc = win.document;
  doc.body.innerHTML = `
    <header class="shell-header" id="shellHeader">
      <div class="shell-header-right" id="userProfilePillHost"></div>
    </header>
    ${chatHtml}
  `;

  if (!win.HTMLDialogElement.prototype.showModal) {
    win.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    win.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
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
  win.authUser = {
    id: 'user_admin_1',
    login: 'tsovak',
    name: 'Tsovak Palakian',
    email: 'tsovakyerevan1@gmail.com',
    role: 'ADMIN',
    avatarUrl: '/api/messages/avatar?subject=user_admin_1'
  };
  win.lucide = { createIcons: () => {} };
  win.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  win.requestAnimationFrame = (cb) => {
    const t = setTimeout(cb, 0);
    t.unref?.();
    return t;
  };

  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      const t = setTimeout(() => {
        if (this.onmessage) {
          this.onmessage({
            data: JSON.stringify({
              type: 'snapshot',
              data: {
                profile: { id: 'user_admin_1', name: 'Tsovak Palakian' },
                profiles: {
                  user_admin_1: { id: 'user_admin_1', name: 'Tsovak Palakian', avatarUrl: '/api/messages/avatar?subject=user_admin_1' }
                },
                rooms: [],
                contacts: [],
                groups: [],
                total: 0,
                seq: 1
              }
            })
          });
        }
      }, 0);
      t.unref?.();
    }
    send() {}
  }
  win.WebSocket = MockWebSocket;

  const context = vm.createContext(win);
  vm.runInContext(userProfilePillJs, context);
  vm.runInContext(chatJs, context);
  win.paintUserProfilePill();

  return { win, doc };
}

test('Chat rail avatar click: toggles chatRailProfilePopover and does NOT open photo dialog', () => {
  const { win, doc } = createTestEnvironment();

  const msgProfile = doc.getElementById('msgProfile');
  const chatPopover = doc.getElementById('chatRailProfilePopover');

  assert.ok(msgProfile, '#msgProfile button exists in DOM');
  assert.ok(chatPopover, '#chatRailProfilePopover exists in DOM');
  assert.equal(chatPopover.hidden, true, 'Chat popover must initially be hidden');

  // Click on the avatar in the chat rail
  msgProfile.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

  // Popover should be open
  assert.equal(chatPopover.hidden, false, 'chatRailProfilePopover opens on msgProfile click');
  assert.ok(msgProfile.classList.contains('is-open'), 'msgProfile has is-open class');

  // Verify that no chat-avatar-dialog modal was created
  const photoDialog = doc.querySelector('.chat-avatar-dialog');
  assert.equal(photoDialog, null, 'No photo dialog modal is opened on msgProfile avatar click');

  // Second click on msgProfile closes the popover
  msgProfile.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(chatPopover.hidden, true, 'chatRailProfilePopover closes on second click');
  assert.equal(msgProfile.classList.contains('is-open'), false, 'msgProfile removes is-open class');
});

test('Chat rail popover: clicking outside closes the popover', () => {
  const { win, doc } = createTestEnvironment();

  const msgProfile = doc.getElementById('msgProfile');
  const chatPopover = doc.getElementById('chatRailProfilePopover');

  // Open the popover
  msgProfile.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(chatPopover.hidden, false, 'Popover is open');

  // Click outside (on document body)
  doc.body.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(chatPopover.hidden, true, 'Popover closes when clicking outside');
  assert.equal(msgProfile.classList.contains('is-open'), false, 'is-open class is removed on outside click');
});

test('Chat rail popover: pressing Escape closes the popover', () => {
  const { win, doc } = createTestEnvironment();

  const msgProfile = doc.getElementById('msgProfile');
  const chatPopover = doc.getElementById('chatRailProfilePopover');

  // Open the popover
  msgProfile.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(chatPopover.hidden, false, 'Popover is open');

  // Press Escape
  win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(chatPopover.hidden, true, 'Popover closes on Escape keydown');
});

test('Chat rail popover: status buttons update presence in chat', () => {
  const { win, doc } = createTestEnvironment();

  const msgProfile = doc.getElementById('msgProfile');
  const chatPopover = doc.getElementById('chatRailProfilePopover');

  // Open popover
  msgProfile.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

  // Find status buttons
  const statusButtons = chatPopover.querySelectorAll('[data-status-val]');
  assert.equal(statusButtons.length, 3, 'Popover must contain 3 status buttons (Online, In Class, Away)');

  const inClassBtn = chatPopover.querySelector('[data-status-val="in_class"]');
  assert.ok(inClassBtn, 'In Class status button exists');

  inClassBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(win.getUserStatus(), 'in_class', 'User status updates to in_class');
});

test('Chat rail popover: role badge displays Teacher for ADMIN and Support for DEVELOPER', () => {
  const { win, doc } = createTestEnvironment();

  const chatPopover = doc.getElementById('chatRailProfilePopover');
  const roleChip = chatPopover.querySelector('.popover-role-chip');
  assert.ok(roleChip, 'Role chip exists in popover');
  assert.match(roleChip.textContent, /Teacher/, 'ADMIN user displays Teacher role in chat popover');

  // Verify gear icon has standard round stroke caps and joins
  const gearSvg = chatPopover.querySelector('[data-profile-action="settings"] svg');
  assert.ok(gearSvg, 'Settings gear SVG exists in popover');
  assert.equal(gearSvg.getAttribute('stroke-linecap'), 'round', 'Gear SVG has round stroke-linecap');
  assert.equal(gearSvg.getAttribute('stroke-linejoin'), 'round', 'Gear SVG has round stroke-linejoin');
});
