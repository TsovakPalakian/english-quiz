import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';

const chatHtml = fs.readFileSync('production/chat.html', 'utf8');
const chatCss = fs.readFileSync('production/chat.css', 'utf8');
const previewCss = fs.readFileSync('site/preview.css', 'utf8');
const chatJs = fs.readFileSync('production/chat.js', 'utf8');
const userProfilePillJs = fs.readFileSync('client/20a-user-profile-pill.js', 'utf8');

test('CSS rules in production/chat.css and site/preview.css define colored status buttons for chat popover', () => {
  assert.match(
    chatCss,
    /\.popover-status-btn\.is-active\[data-status-val="online"\]\s*\{\s*background:\s*var\(--ok,\s*#10b981\)/m,
    'Chat CSS defines green background for online status button'
  );
  assert.match(
    chatCss,
    /\.popover-status-btn\.is-active\[data-status-val="in_class"\]\s*\{\s*background:\s*var\(--warm,\s*#f59e0b\)/m,
    'Chat CSS defines yellow/warm background for in_class status button'
  );
  assert.match(
    chatCss,
    /\.popover-status-btn\.is-active\[data-status-val="away"\]\s*\{\s*background:\s*var\(--mute,\s*#64748b\)/m,
    'Chat CSS defines gray/mute background for away status button'
  );

  assert.match(
    previewCss,
    /\.popover-status-btn\.is-active\[data-status-val="online"\]/m,
    'Preview CSS contains online status button selector'
  );
  assert.match(
    previewCss,
    /#messages \.popover-status-btn/,
    'Preview CSS explicitly targets #messages .popover-status-btn'
  );
});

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
    id: 'user_teacher_1',
    login: 'tsovak',
    name: 'Tsovak Palakian',
    email: 'tsovakyerevan1@gmail.com',
    role: 'ADMIN',
    avatarUrl: '/api/messages/avatar?subject=user_teacher_1'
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
                profile: { id: 'user_teacher_1', name: 'Tsovak Palakian' },
                profiles: {
                  user_teacher_1: { id: 'user_teacher_1', name: 'Tsovak Palakian', avatarUrl: '/api/messages/avatar?subject=user_teacher_1' }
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

test('Chat rail popover: clicking status buttons switches status and keeps popover open', () => {
  const { win, doc } = createTestEnvironment();

  const msgProfile = doc.getElementById('msgProfile');
  const chatPopover = doc.getElementById('chatRailProfilePopover');

  assert.ok(msgProfile, '#msgProfile button exists');
  assert.ok(chatPopover, '#chatRailProfilePopover exists');

  // Open popover
  msgProfile.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(chatPopover.hidden, false, 'Chat popover is open');

  const onlineBtn = chatPopover.querySelector('[data-status-val="online"]');
  const inClassBtn = chatPopover.querySelector('[data-status-val="in_class"]');
  const awayBtn = chatPopover.querySelector('[data-status-val="away"]');

  assert.ok(onlineBtn, 'Online status button exists');
  assert.ok(inClassBtn, 'In Class status button exists');
  assert.ok(awayBtn, 'Away status button exists');

  // Click In Class
  inClassBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(win.getUserStatus(), 'in_class', 'Status changed to in_class');
  assert.equal(chatPopover.hidden, false, 'Chat popover MUST stay open after clicking In Class');
  assert.ok(inClassBtn.classList.contains('is-active'), 'In Class button has is-active class');

  // Click Away
  awayBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(win.getUserStatus(), 'away', 'Status changed to away');
  assert.equal(chatPopover.hidden, false, 'Chat popover MUST stay open after clicking Away');
  assert.ok(awayBtn.classList.contains('is-active'), 'Away button has is-active class');

  // Click Online
  onlineBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(win.getUserStatus(), 'online', 'Status changed to online');
  assert.equal(chatPopover.hidden, false, 'Chat popover MUST stay open after clicking Online');
  assert.ok(onlineBtn.classList.contains('is-active'), 'Online button has is-active class');
});

test('Header popover: clicking status buttons switches status and keeps popover open', () => {
  const { win, doc } = createTestEnvironment();

  const userPill = doc.getElementById('userProfilePill');
  const headerPopover = doc.getElementById('userProfilePopover');

  assert.ok(userPill, '#userProfilePill exists');
  assert.ok(headerPopover, '#userProfilePopover exists');

  // Open popover
  userPill.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(headerPopover.hidden, false, 'Header popover is open');

  const onlineBtn = headerPopover.querySelector('[data-status-val="online"]');
  const inClassBtn = headerPopover.querySelector('[data-status-val="in_class"]');
  const awayBtn = headerPopover.querySelector('[data-status-val="away"]');

  // Click In Class
  inClassBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(win.getUserStatus(), 'in_class', 'Status changed to in_class');
  assert.equal(headerPopover.hidden, false, 'Header popover MUST stay open after clicking In Class');
  assert.ok(inClassBtn.classList.contains('is-active'), 'In Class button is active');

  // Click Away
  awayBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(win.getUserStatus(), 'away', 'Status changed to away');
  assert.equal(headerPopover.hidden, false, 'Header popover MUST stay open after clicking Away');
  assert.ok(awayBtn.classList.contains('is-active'), 'Away button is active');

  // Click Online
  onlineBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(win.getUserStatus(), 'online', 'Status changed to online');
  assert.equal(headerPopover.hidden, false, 'Header popover MUST stay open after clicking Online');
  assert.ok(onlineBtn.classList.contains('is-active'), 'Online button is active');
});
