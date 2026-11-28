import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import playwright from 'playwright';

const { chromium } = playwright;
const rootDir = process.cwd();

test('Chat Avatar Flicker Visual: Teacher sending message never causes student avatar to flicker to teacher initials across themes', async () => {
  const previewCss = fs.readFileSync(path.join(rootDir, 'site/preview.css'), 'utf8');
  const chatCss = fs.readFileSync(path.join(rootDir, 'production/chat.css'), 'utf8');
  const chatHtml = fs.readFileSync(path.join(rootDir, 'production/chat.html'), 'utf8');
  const chatJs = fs.readFileSync(path.join(rootDir, 'production/chat.js'), 'utf8');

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
  ${chatHtml}
  <script>
    if (!window.crypto.randomUUID) {
      Object.defineProperty(window.crypto, 'randomUUID', {
        value: () => 'uuid-' + Math.random().toString(36).slice(2)
      });
    }
    window.authUser = { id: 'teacher_101', login: 'teacher_anna', name: 'Anna Teacher', role: 'ADMIN' };
    window.lucide = { createIcons: () => {} };

    // Seed profileViews with student photo
    localStorage.setItem('enquiz-user-avatar:student_202', '/api/messages/avatar?subject=student_202');

    class MockWebSocket {
      static OPEN = 1;
      constructor(url) {
        this.readyState = MockWebSocket.OPEN;
      }
      send() {}
      close() {}
    }
    window.WebSocket = MockWebSocket;
    ${chatJs}
  </script>
</body>
</html>`;

      await page.setContent(html);

      // Setup room state with student
      const flickerDetected = await page.evaluate(async () => {
        const student = { id: 'student_202', login: 'student_bob', name: 'Bob Student', role: 'USER' };
        const teacher = { id: 'teacher_101', login: 'teacher_anna', name: 'Anna Teacher', role: 'ADMIN' };
        const roomId = 'direct:' + teacher.id + ':' + student.id;

        const room = {
          id: roomId,
          title: student.name,
          peerId: student.id,
          peerRole: 'Student',
          kind: 'direct',
          access: { protected: true, state: 'accepted', canSend: true },
          members: 2,
          revision: 1,
          unread: { personal: 0, learning: 0 },
          has: { personal: true, learning: true },
          hadPersonal: true,
          lastMessage: { id: 1, senderId: student.id, sender: student.name, category: 'personal', text: 'Hello teacher!' }
        };

        const flickers = [];

        // Observe all avatar elements for inappropriate 'Teacher' initials or 'TP'
        const observer = new MutationObserver((mutations) => {
          for (const m of mutations) {
            const target = m.target;
            const el = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
            if (!el) continue;
            const avatar = el.closest('#msgRoomAvatar, #miniRoomAvatar, #chatDockAvatar');
            if (avatar) {
              const text = avatar.innerText?.trim();
              if (text === 'Teacher' || text === 'TP' || (avatar.id === 'msgRoomAvatar' && avatar.dataset?.avatarSubject === 'teacher_101')) {
                flickers.push({
                  elem: avatar.id,
                  text,
                  subject: avatar.dataset?.avatarSubject,
                  html: avatar.innerHTML
                });
              }
            }
          }
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });

        // Simulate room data injection and room open
        window.data = window.data || { rooms: [], contacts: [], folders: [], groups: [] };
        window.data.rooms = [room];
        window.data.contacts = [{ id: student.id, name: student.name, role: 'Student' }];
        window.profileViews = window.profileViews || {};
        window.profileViews[student.id] = { id: student.id, name: student.name, avatarUrl: '/api/messages/avatar?subject=student_202', online: true };
        window.profileViews[teacher.id] = { id: teacher.id, name: teacher.name, avatarUrl: '/api/messages/avatar?subject=teacher_101', online: true };

        // Open room
        if (typeof window.openRoom === 'function') {
          await window.openRoom(roomId);
        }

        // Open mini window
        const mini = document.getElementById('chatMiniWindow');
        if (mini) mini.hidden = false;
        if (typeof window.syncPeerToWidgets === 'function') {
          window.syncPeerToWidgets();
        }

        // Simulate transient room absence during message send
        window.data.rooms = [];
        if (typeof window.syncPeerToWidgets === 'function') {
          window.syncPeerToWidgets();
        }

        // Restore room
        window.data.rooms = [room];
        if (typeof window.syncPeerToWidgets === 'function') {
          window.syncPeerToWidgets();
        }

        return flickers;
      });

      assert.equal(flickerDetected.length, 0, `No flickers to Teacher should occur in theme ${theme}. Detected: ${JSON.stringify(flickerDetected)}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
