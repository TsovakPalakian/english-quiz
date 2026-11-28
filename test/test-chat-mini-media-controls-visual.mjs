import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import playwright from 'playwright';

const { chromium } = playwright;
const rootDir = process.cwd();

test('Visual: Mini chat audio play arrow and round video controls across sky, dark, and sand themes', async () => {
  const previewCss = fs.readFileSync(path.join(rootDir, 'site/preview.css'), 'utf8');
  const chatCss = fs.readFileSync(path.join(rootDir, 'production/chat.css'), 'utf8');
  const chatHtml = fs.readFileSync(path.join(rootDir, 'production/chat.html'), 'utf8');
  const chatIconsJs = fs.readFileSync(path.join(rootDir, 'production/chat-icons.js'), 'utf8');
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
  ${chatHtml}
  <script>
    if (!window.crypto.randomUUID) {
      Object.defineProperty(window.crypto, 'randomUUID', {
        value: () => 'uuid-' + Math.random().toString(36).slice(2)
      });
    }
    window.authUser = { id: 999, login: 'me', name: 'Tsovak Palakian', role: 'USER' };

    class MockWebSocket {
      static OPEN = 1;
      constructor(url) {
        this.url = url;
        this.readyState = 1;
      }
      send(data) {}
      close() {}
    }
    window.WebSocket = MockWebSocket;
    ${chatIconsJs}
    ${textColorsJs}
    ${chatJs}
  </script>
</body>
</html>`;

      await page.setContent(html);

      // Open mini window and add test messages
      await page.evaluate(() => {
        const mini = document.getElementById('chatMiniWindow');
        mini.hidden = false;
        mini.style.left = '60px';
        mini.style.top = '60px';
        mini.style.width = '360px';
        mini.style.height = '560px';

        const tl = document.getElementById('msgTimeline');

        // Audio message
        const audioMsg = document.createElement('article');
        audioMsg.className = 'msg-message is-own';
        audioMsg.dataset.clientKey = 'msg-audio-vis-1';
        audioMsg.dataset.senderId = '999';
        audioMsg.dataset.content = JSON.stringify([
          null,
          '',
          null,
          [{ id: 'aud-vis-1', name: 'audio-record.webm', mime: 'audio/webm', url: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=' }]
        ]);
        audioMsg.innerHTML = `
          <div class="chat-file chat-audio" data-file-id="aud-vis-1">
            <audio src="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="></audio>
          </div>
        `;
        tl.append(audioMsg);

        // Round video message
        const videoMsg = document.createElement('article');
        videoMsg.className = 'msg-message is-own is-video-message';
        videoMsg.dataset.clientKey = 'msg-video-vis-1';
        videoMsg.dataset.senderId = '999';
        videoMsg.dataset.content = JSON.stringify([
          null,
          '',
          null,
          [{ id: 'vid-vis-1', name: 'video-12345.webm', mime: 'video/webm', url: 'data:video/mp4;base64,AAAA' }]
        ]);
        videoMsg.innerHTML = `
          <div class="chat-file chat-round-video" data-file-id="vid-vis-1">
            <video src="data:video/mp4;base64,AAAA"></video>
          </div>
        `;
        tl.append(videoMsg);
      });

      await page.waitForTimeout(150);

      // Verify audio play button is visible with Lucide SVG
      const audioPlayBtn = page.locator('#miniTimeline .chat-mini-audio-play');
      await audioPlayBtn.waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(await audioPlayBtn.locator('svg').count(), 1, `Theme ${theme}: Audio play button must contain SVG icon`);

      // Verify video controls are visible with Lucide SVGs
      const videoBubble = page.locator('#miniTimeline .chat-mini-round-video-bubble');
      await videoBubble.waitFor({ state: 'visible', timeout: 3000 });

      const videoPlayBtn = videoBubble.locator('.chat-round-play');
      await videoPlayBtn.waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(await videoPlayBtn.locator('svg').count(), 1, `Theme ${theme}: Video play button must contain SVG icon`);

      const videoSoundBtn = videoBubble.locator('.chat-round-sound');
      await videoSoundBtn.waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(await videoSoundBtn.locator('svg').count(), 1, `Theme ${theme}: Video sound button must contain SVG icon`);

      // Capture screenshot
      const miniWin = page.locator('#chatMiniWindow');
      await miniWin.screenshot({ path: path.join(rootDir, `docs/task-media-controls-preview-${theme}.png`) });

      await page.close();
    }
  } finally {
    await browser.close();
  }
});
