import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));
const rootDir = process.cwd();

test('Unit & Contract: Chat delivery receipts, unread counter and snapshot guards', () => {
  const chatJs = fs.readFileSync(path.join(rootDir, 'production/chat.js'), 'utf8');
  const chatCss = fs.readFileSync(path.join(rootDir, 'production/chat.css'), 'utf8');
  const previewJs = fs.readFileSync(path.join(rootDir, 'preview.js'), 'utf8');

  // 1. Verify acknowledgeSnapshot only calls markRead when active() or miniActive() with room
  assert.ok(
    chatJs.includes('if ((active() || miniActive()) && room) markRead()') ||
    chatJs.includes('if((active()||miniActive())&&room)markRead()'),
    'acknowledgeSnapshot must guard markRead() behind (active() || miniActive()) && room'
  );

  // 2. Verify markRead guards against roomId !== room
  assert.ok(
    chatJs.includes('roomId !== room') || chatJs.includes('roomId!==room'),
    'markRead() must reject marking background rooms where roomId !== room'
  );

  // 3. Verify badge() robustly finds and sets text on .side nav [data-msg-open]
  assert.ok(
    chatJs.includes('.side nav [data-msg-open]') && chatJs.includes('nodeType === 3'),
    'badge() must update .side nav [data-msg-open] text node with unread count'
  );

  // 4. Verify CSS styling of receipts for both full-page and mini window
  assert.ok(
    chatCss.includes('.msg-receipt.is-delivered{color:#8c9ba5}') ||
    chatCss.includes('.msg-receipt.is-sent,.msg-receipt.is-delivered{color:#8c9ba5}'),
    'CSS must style .msg-receipt.is-delivered with #8c9ba5'
  );
  assert.ok(
    chatCss.includes('.chat-mini-receipt.is-delivered{color:#8c9ba5}') ||
    chatCss.includes('.chat-mini-receipt.is-sent,.chat-mini-receipt.is-delivered{color:#8c9ba5}'),
    'CSS must style .chat-mini-receipt.is-delivered with #8c9ba5'
  );
  assert.ok(
    chatCss.includes('.msg-receipt.is-read,.msg-receipt.is-read-some{color:#248bda}'),
    'CSS must style .msg-receipt.is-read with #248bda'
  );
  assert.ok(
    chatCss.includes('.chat-mini-receipt.is-read,.chat-mini-receipt.is-read-some{color:#248bda}'),
    'CSS must style .chat-mini-receipt.is-read with #248bda'
  );

  // 5. Verify preview.js triggers background ensureMessages on accountReady
  assert.ok(
    previewJs.includes('window.ensureMessages().catch'),
    'preview.js must ensureMessages in background when authenticated'
  );
});

test('Functional & Visual: Background message delivery updates sidebar unread without false markRead', async () => {
  const previewCss = fs.readFileSync(path.join(rootDir, 'site/preview.css'), 'utf8');
  const chatCss = fs.readFileSync(path.join(rootDir, 'production/chat.css'), 'utf8');
  const chatHtml = fs.readFileSync(path.join(rootDir, 'production/chat.html'), 'utf8');
  const chatJs = fs.readFileSync(path.join(rootDir, 'production/chat.js'), 'utf8');
  const textColorsJs = fs.readFileSync(path.join(rootDir, 'client/shared/text-colors.js'), 'utf8');

  const browser = await launchChromium(chromium);
  try {
    for (const theme of ['sky', 'dark', 'sand']) {
      const page = await browser.newPage();
      await page.setViewportSize({ width: 1024, height: 768 });

      const html = `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
  <meta charset="UTF-8">
  <style>
    ${previewCss}
    ${chatCss}
  </style>
</head>
<body style="background: var(--bg); color: var(--ink);">
  <aside class="side">
    <nav>
      <button type="button" data-jump="home" class="on">Home</button>
      <button type="button" data-msg-open><svg viewBox="0 0 24 24" width="16" height="16"></svg>Messages</button>
    </nav>
  </aside>
  <section id="home" class="on">
    <h1>Welcome back, Tsovak!</h1>
  </section>

  ${chatHtml}

  <script>
    if (!window.crypto.randomUUID) {
      Object.defineProperty(window.crypto, 'randomUUID', {
        value: () => 'uuid-' + Math.random().toString(36).slice(2)
      });
    }
    window.authUser = { id: 'student_1', login: 'tsovak', name: 'Tsovak Palakian', role: 'USER' };
    window.lucide = { createIcons: () => {} };

    window.sentSocketRequests = [];
    class MockWebSocket {
      static OPEN = 1;
      constructor(url) {
        this.url = url;
        this.readyState = 1;
        window.activeSocket = this;
      }
      send(data) {
        try {
          const parsed = JSON.parse(data);
          window.sentSocketRequests.push(parsed);
        } catch {}
      }
      close() {}
    }
    window.WebSocket = MockWebSocket;
    ${textColorsJs}
    ${chatJs}
  </script>
</body>
</html>`;

      await page.setContent(html);

      // Verify that chat is NOT active (student is on Home)
      const isChatActive = await page.evaluate(() => {
        const fullChat = document.getElementById('messages')?.classList.contains('on');
        const mini = document.getElementById('chatMiniWindow');
        const miniActive = Boolean(mini && !mini.hidden && !mini.hasAttribute('hidden'));
        return fullChat || miniActive;
      });
      assert.equal(isChatActive, false, 'Chat must be closed when student is on Home');

      // Deliver snapshot to student with 4 unread messages in direct room
      await page.evaluate(() => {
        window.activeSocket.onmessage({
          data: JSON.stringify({
            type: 'snapshot',
            data: {
              profile: { id: 'student_1', name: 'Tsovak Palakian', role: 'USER' },
              rooms: [{
                id: 'direct:student_1:teacher_1',
                kind: 'direct',
                title: 'Teacher',
                peerId: 'teacher_1',
                peerRole: 'TEACHER',
                unread: { personal: 4, learning: 0 },
                has: { personal: true },
                lastId: 104,
                lastMessage: { id: 104, category: 'personal', text: '4' }
              }],
              contacts: [{ id: 'teacher_1', name: 'Teacher', role: 'TEACHER' }],
              seq: 1
            }
          })
        });
      });

      await page.waitForTimeout(100);

      // 1. Verify that ack('read') was NOT sent, but ack('delivered') WAS sent
      const readAcks = await page.evaluate(() => {
        return window.sentSocketRequests.filter(r => r.action === 'read');
      });
      assert.equal(readAcks.length, 0, 'No ack("read") must be sent while chat is closed');

      const deliveredAcks = await page.evaluate(() => {
        return window.sentSocketRequests.filter(r => r.action === 'delivered');
      });
      assert.ok(deliveredAcks.length > 0, 'ack("delivered") must be sent for snapshot messages');

      // 2. Verify that sidebar nav button is updated to "Messages · 4"
      const navBtnText = await page.locator('.side nav [data-msg-open]').innerText();
      assert.equal(navBtnText.trim(), 'Messages · 4', 'Sidebar button must display Messages · 4');

      // 3. In Teacher mini window: render delivered messages with 2 gray checkmarks
      await page.evaluate(() => {
        const mini = document.getElementById('chatMiniWindow');
        mini.hidden = false;
        mini.removeAttribute('hidden');
        mini.style.left = '60px';
        mini.style.top = '60px';

        document.getElementById('miniRoomAvatar').textContent = 'TP';
        document.getElementById('miniRoomTitle').textContent = 'Tsovak Palakian • Student';
        document.getElementById('miniRoomSubtitle').textContent = 'Online';

        const checkCheckSvg = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 6L7 17l-5-5"/><path d="M22 10l-7.5 7.5L13 16"/></svg>';
        const miniTl = document.getElementById('miniTimeline');
        miniTl.innerHTML = [1, 2, 3, 4].map(num => `
          <div class="chat-mini-msg-row own">
            <div class="chat-mini-msg-bubble"><div class="chat-mini-msg-text">${num}</div></div>
            <span class="chat-mini-msg-time">00:47 <span class="chat-mini-receipt is-delivered" aria-label="Delivered" title="Delivered">${checkCheckSvg}</span></span>
          </div>
        `).join('');
      });

      await page.waitForTimeout(100);

      // Verify that receipts have is-delivered and gray color
      const receipts = page.locator('#miniTimeline .chat-mini-receipt');
      assert.equal(await receipts.count(), 4, 'Must render 4 receipts');
      const isDelivered = await receipts.first().evaluate(node => node.classList.contains('is-delivered'));
      assert.equal(isDelivered, true, 'Receipt must have class .is-delivered');

      // Verify color of .is-delivered receipt matches #8c9ba5 (rgb(140, 155, 165))
      const receiptColor = await receipts.first().evaluate(node => getComputedStyle(node).color);
      assert.equal(receiptColor, 'rgb(140, 155, 165)', 'Delivered receipt must have gray color #8c9ba5');

      await page.close();
    }
  } finally {
    await browser.close();
  }
});
