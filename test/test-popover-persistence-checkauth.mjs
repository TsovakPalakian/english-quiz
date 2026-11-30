import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';

const chatHtml = fs.readFileSync('production/chat.html', 'utf8');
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

  win.esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  win.authUser = {
    id: 'user_test_1',
    login: 'tsovak',
    name: 'Tsovak Palakian',
    email: 'tsovakyerevan1@gmail.com',
    role: 'ADMIN'
  };
  win.lucide = { createIcons: () => {} };

  const context = vm.createContext(win);
  vm.runInContext(userProfilePillJs, context);
  win.paintUserProfilePill();

  return { win, doc };
}

test('paintUserProfilePill preserves open state when called while popover is open', () => {
  const { win, doc } = createTestEnvironment();

  const userPill = doc.getElementById('userProfilePill');
  const headerPopover = doc.getElementById('userProfilePopover');

  assert.ok(userPill, '#userProfilePill exists');
  assert.ok(headerPopover, '#userProfilePopover exists');

  // Open popover
  userPill.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(headerPopover.hidden, false, 'Header popover is open');
  assert.ok(userPill.classList.contains('is-open'), 'User pill has is-open');
  assert.equal(userPill.getAttribute('aria-expanded'), 'true');

  // Call paintUserProfilePill (e.g. triggered by checkAuth / MutationObserver)
  win.paintUserProfilePill();

  const newPopover = doc.getElementById('userProfilePopover');
  const newPill = doc.getElementById('userProfilePill');

  assert.equal(newPopover, headerPopover, 'DOM node MUST be preserved without destruction');
  assert.equal(newPopover.hidden, false, 'Header popover MUST remain open after paintUserProfilePill()');
  assert.ok(newPill.classList.contains('is-open'), 'User pill MUST maintain is-open class');
  assert.equal(newPill.getAttribute('aria-expanded'), 'true');
});

test('Chat rail popover preserves open state on paintUserProfilePill', () => {
  const { win, doc } = createTestEnvironment();

  const msgProfile = doc.getElementById('msgProfile');
  const chatPopover = doc.getElementById('chatRailProfilePopover');

  assert.ok(msgProfile, '#msgProfile exists');
  assert.ok(chatPopover, '#chatRailProfilePopover exists');

  // Open chat popover
  msgProfile.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(chatPopover.hidden, false, 'Chat rail popover is open');

  // Call paintUserProfilePill
  win.paintUserProfilePill();

  const newChatPopover = doc.getElementById('chatRailProfilePopover');
  const newMsgProfile = doc.getElementById('msgProfile');

  assert.equal(newChatPopover.hidden, false, 'Chat rail popover MUST remain open after paintUserProfilePill()');
  assert.ok(newMsgProfile.classList.contains('is-open'), 'msgProfile has is-open class');
  assert.equal(newMsgProfile.getAttribute('aria-expanded'), 'true');
});
