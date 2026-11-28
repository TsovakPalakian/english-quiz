import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import playwright from 'playwright';

const { chromium } = playwright;
const rootDir = process.cwd();

test('Unit & Contract: Chat bundle integrates miniActive checks for real-time delivery and receipts', () => {
  const chatJs = fs.readFileSync(path.join(rootDir, 'production/chat.js'), 'utf8');

  // Verify receive() checks (active() || miniActive()) for message and receipt
  assert.ok(
    chatJs.includes('(active() || miniActive()) && room === event.room.id && kind === event.message.category'),
    'receive(event) message handling must check (active() || miniActive())'
  );
  assert.ok(
    chatJs.includes('(active() || miniActive()) && room === event.room.id && kind === c'),
    'receive(event) receipt handling must check (active() || miniActive())'
  );
  // Verify markRead checks (!active() && !miniActive())
  assert.ok(
    chatJs.includes('(!active() && !miniActive())'),
    'markRead() must allow execution when miniActive() is true'
  );
  // Verify snapshot handler checks (active() || miniActive())
  assert.ok(
    chatJs.includes('(active() || miniActive()) && room'),
    'Snapshot handler must refresh history if miniActive() is true'
  );
  // Verify receipt handler triggers syncMiniTimeline()
  assert.ok(
    chatJs.includes('if (miniActive() && room === event.room.id && kind === c && typeof syncMiniTimeline === \'function\')'),
    'Receipt handler must sync mini timeline when miniActive() is true'
  );
  // Verify miniTimelineObserver observes attributes
  assert.ok(
    chatJs.includes("attributeFilter: ['class', 'aria-label']"),
    'miniTimelineObserver must observe class and aria-label attributes'
  );
  // Verify focused placeholder transparency in CSS
  const chatCss = fs.readFileSync(path.join(rootDir, 'production/chat.css'), 'utf8');
  assert.ok(
    chatCss.includes('.chat-mini-textarea:focus::placeholder{color:transparent!important}'),
    'chat.css must hide placeholder on textarea:focus'
  );
});

test('Functional & Visual: Real-time message delivery and receipts in mini chat across themes', async () => {
  const previewCss = fs.readFileSync(path.join(rootDir, 'site/preview.css'), 'utf8');
  const chatCss = fs.readFileSync(path.join(rootDir, 'production/chat.css'), 'utf8');
  const chatHtml = fs.readFileSync(path.join(rootDir, 'production/chat.html'), 'utf8');
  const chatJs = fs.readFileSync(path.join(rootDir, 'production/chat.js'), 'utf8');
  const textColorsJs = fs.readFileSync(path.join(rootDir, 'client/shared/text-colors.js'), 'utf8');

  const browser = await chromium.launch({ headless: true });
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
  <!-- App background: non-chat section is active -->
  <section id="home" class="on">
    <h1>Home Workspace</h1>
  </section>

  ${chatHtml}

  <script>
    if (!window.crypto.randomUUID) {
      Object.defineProperty(window.crypto, 'randomUUID', {
        value: () => 'uuid-' + Math.random().toString(36).slice(2)
      });
    }
    window.authUser = { id: 1, login: 'student_1', name: 'Tsovak Palakian', role: 'USER' };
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
          if (parsed.action === 'send') {
            const msg = {
              id: 102,
              senderId: 1,
              sender: 'Tsovak Palakian',
              category: 'personal',
              text: parsed.body?.text,
              createdMs: Date.now(),
              clientKey: parsed.body?.clientKey
            };
            setTimeout(() => {
              if (this.onmessage) {
                this.onmessage({
                  data: JSON.stringify({
                    type: 'response',
                    requestId: parsed.requestId,
                    result: { message: msg }
                  })
                });
              }
            }, 10);
          } else if (parsed.action === 'history') {
            setTimeout(() => {
              if (this.onmessage) {
                this.onmessage({
                  data: JSON.stringify({
                    type: 'response',
                    requestId: parsed.requestId,
                    result: {
                      roomId: parsed.body?.roomId,
                      messages: [],
                      more: false,
                      room: { id: parsed.body?.roomId, unread: { personal: 0, learning: 0 } }
                    }
                  })
                });
              }
            }, 10);
          }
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

      // Open the mini chat window for the direct room and initialize socket snapshot
      await page.evaluate(async () => {
        const mini = document.getElementById('chatMiniWindow');
        mini.removeAttribute('hidden');
        mini.hidden = false;
        mini.style.left = '80px';
        mini.style.top = '80px';

        window.activeSocket.onmessage({
          data: JSON.stringify({
            type: 'snapshot',
            data: {
              profile: { id: 1, name: 'Tsovak Palakian', role: 'Student' },
              rooms: [{
                id: 'direct:1:3',
                kind: 'direct',
                title: 'Tsovak Palakian',
                peerId: '3',
                peerRole: 'Teacher',
                unread: { personal: 0, learning: 0 },
                has: { personal: true }
              }],
              contacts: [{ id: '3', name: 'Tsovak Palakian', role: 'Teacher' }],
              seq: 1
            }
          })
        });

        // Trigger openRoom via data-msg-room click
        const trigger = document.createElement('button');
        trigger.dataset.msgRoom = 'direct:1:3';
        document.body.appendChild(trigger);
        trigger.click();
        trigger.remove();
      });

      await page.waitForTimeout(100);

      // Verify that full-page chat section is NOT active (section.on is #home, not #messages)
      const chatSectionOn = await page.evaluate(() => {
        return document.getElementById('messages')?.classList.contains('on');
      });
      assert.equal(chatSectionOn, false, 'Full-page #messages must NOT be active');

      const isMiniActive = await page.evaluate(() => {
        const m = document.getElementById('chatMiniWindow');
        return Boolean(m && !m.hidden && !m.hasAttribute('hidden'));
      });
      assert.equal(isMiniActive, true, 'miniActive() must return true');

      // 1. Simulate incoming message from Teacher over WebSocket
      await page.evaluate(() => {
        window.activeSocket.onmessage({
          data: JSON.stringify({
            type: 'event',
            seq: 2,
            event: {
              type: 'message',
              room: { id: 'direct:1:3', kind: 'direct' },
              message: {
                id: 101,
                senderId: '3',
                sender: 'Tsovak Palakian',
                category: 'personal',
                text: 'Hello from Teacher',
                createdMs: Date.now()
              }
            }
          })
        });
      });

      await page.waitForTimeout(100);

      // Verify the incoming message is rendered on the LEFT in the mini window
      const otherRows = page.locator('#miniTimeline .chat-mini-msg-row.other');
      assert.equal(await otherRows.count(), 1, 'Incoming message must appear as .chat-mini-msg-row.other on left');
      const incomingText = await otherRows.first().locator('.chat-mini-msg-text').innerText();
      assert.equal(incomingText.trim(), 'Hello from Teacher', 'Message text must match incoming text');

      // 2. Student sends a message via miniComposer
      await page.evaluate(async () => {
        const input = document.getElementById('miniInput');
        input.value = 'Hello from Student';
        const form = document.getElementById('miniComposer');
        form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      });

      await page.waitForTimeout(150);

      // Verify the student message is rendered on the RIGHT in the mini window
      const ownRows = page.locator('#miniTimeline .chat-mini-msg-row.own');
      assert.equal(await ownRows.count(), 1, 'Outgoing message must appear as .chat-mini-msg-row.own on right');
      const ownText = await ownRows.first().locator('.chat-mini-msg-text').innerText();
      assert.equal(ownText.trim(), 'Hello from Student', 'Outgoing text must match typed text');

      // 3. Simulate teacher reading student message (receipt event)
      await page.evaluate(() => {
        window.activeSocket.onmessage({
          data: JSON.stringify({
            type: 'event',
            seq: 3,
            event: {
              type: 'receipt',
              room: { id: 'direct:1:3', kind: 'direct' },
              receipt: {
                category: 'personal',
                readers: [{ id: '3', read: 102, delivered: 102 }]
              }
            }
          })
        });
      });

      await page.waitForTimeout(100);

      // Verify that the receipt in miniTimeline is updated to is-read (double checkmark)
      const receipt = ownRows.first().locator('.chat-mini-receipt');
      const isReadCls = await receipt.evaluate(node => node.classList.contains('is-read'));
      assert.equal(isReadCls, true, 'Receipt must update to .is-read on delivery confirmation');

      // 4. Test composer focus: verify placeholder transparency on focus
      await page.focus('#miniInput');
      const placeholderColor = await page.evaluate(() => {
        const input = document.getElementById('miniInput');
        return window.getComputedStyle(input, '::placeholder').color;
      });
      assert.ok(
        placeholderColor === 'transparent' || placeholderColor.includes('rgba(0, 0, 0, 0)') || placeholderColor === 'rgba(0, 0, 0, 0)',
        'Placeholder must be transparent when input is focused'
      );

      await page.close();
    }
  } finally {
    await browser.close();
  }
});
