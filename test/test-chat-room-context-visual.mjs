import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));

test('Visual verification of compact chat room context menu across themes', async (t) => {
  const previewCss = readFileSync(resolve(root, 'site/preview.css'), 'utf8');
  const chatCss = readFileSync(resolve(root, 'production/chat.css'), 'utf8');
  const chatIcons = readFileSync(resolve(root, 'production/chat-icons.js'), 'utf8');

  const browser = await launchChromium(chromium);
  const context = await browser.newContext({ viewport: { width: 450, height: 600 } });
  const page = await context.newPage();

  const html = `<!DOCTYPE html>
<html lang="en" data-theme="sky">
<head>
  <meta charset="UTF-8">
  <style>
    ${previewCss}
    ${chatCss}
    body {
      background: var(--bg);
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .chat-room-context {
      position: static !important;
      display: block !important;
    }
  </style>
</head>
<body>
  <div id="chatRoomContext" class="chat-context chat-room-context" role="menu">
    <button type="button" role="menuitem" data-room-action="window"><i data-chat-icon="external-link"></i><span>Open in window</span></button>
    <button type="button" role="menuitem" data-room-action="pin"><i data-chat-icon="pin"></i><span>Pin</span></button>
    <button type="button" role="menuitem" data-room-action="mute"><i data-chat-icon="bell-off"></i><span>Mute</span></button>
    <button type="button" role="menuitem" data-room-action="sound"><i data-chat-icon="music"></i><span>Sound</span></button>
    <button type="button" role="menuitem" data-room-action="archive"><i data-chat-icon="archive"></i><span>Archive</span></button>
    <button type="button" role="menuitem" data-room-action="folder"><i data-chat-icon="folder-plus"></i><span>Add to folder…</span></button>
    <button type="button" role="menuitem" data-room-action="to-contacts"><i data-chat-icon="users-round"></i><span>Move to Contacts</span></button>
    <button type="button" role="menuitem" data-room-action="clear"><i data-chat-icon="eraser"></i><span>Clear history</span></button>
  </div>
  <script>
    ${chatIcons}
    window.lucide?.createIcons({ nameAttr: 'data-chat-icon' });
  </script>
</body>
</html>`;

  await page.setContent(html);

  await t.test('All 8 buttons contain rendered Lucide SVGs without missing icons', async () => {
    const svgs = await page.$$('#chatRoomContext button svg.lucide');
    assert.equal(svgs.length, 8, 'Expected all 8 buttons to contain an SVG icon');
  });

  await t.test('Icon dimensions are exactly 15x15 px and text is 13px', async () => {
    const iconMetrics = await page.evaluate(() => {
      const firstSvg = document.querySelector('.chat-room-context button svg');
      const firstSpan = document.querySelector('.chat-room-context button span');
      const firstBtn = document.querySelector('.chat-room-context button');
      const menu = document.querySelector('.chat-room-context');
      const svgStyle = window.getComputedStyle(firstSvg);
      const spanStyle = window.getComputedStyle(firstSpan);
      const btnStyle = window.getComputedStyle(firstBtn);
      const menuStyle = window.getComputedStyle(menu);
      return {
        svgWidth: svgStyle.width,
        svgHeight: svgStyle.height,
        fontSize: spanStyle.fontSize,
        btnMinHeight: btnStyle.minHeight,
        menuWidth: menuStyle.width,
      };
    });

    assert.equal(iconMetrics.svgWidth, '15px', 'Icon width must be 15px');
    assert.equal(iconMetrics.svgHeight, '15px', 'Icon height must be 15px');
    assert.equal(iconMetrics.fontSize, '13px', 'Font size must be 13px');
    assert.equal(iconMetrics.btnMinHeight, '32px', 'Button min-height must be 32px');
    assert.equal(iconMetrics.menuWidth, '195px', 'Menu width must be 195px');
  });

  await t.test('Semantic colors are applied in Sky theme', async () => {
    const strokes = await page.evaluate(() => {
      const getStroke = (action) =>
        window.getComputedStyle(
          document.querySelector(`.chat-room-context button[data-room-action="${action}"] svg`)
        ).stroke;
      return {
        window: getStroke('window'),
        pin: getStroke('pin'),
        mute: getStroke('mute'),
        sound: getStroke('sound'),
        archive: getStroke('archive'),
        folder: getStroke('folder'),
        contacts: getStroke('to-contacts'),
        clear: getStroke('clear'),
      };
    });

    // Check RGB values in Sky:
    // #0284c7 -> rgb(2, 132, 199)
    // #ea580c -> rgb(234, 88, 12)
    // #8b5cf6 -> rgb(139, 92, 246)
    // #10b981 -> rgb(16, 185, 129)
    // #6366f1 -> rgb(99, 102, 241)
    // #d97706 -> rgb(217, 119, 6)
    // #06b6d4 -> rgb(6, 182, 212)
    // #f43f5e -> rgb(244, 63, 94)
    assert.equal(strokes.window, 'rgb(2, 132, 199)');
    assert.equal(strokes.pin, 'rgb(234, 88, 12)');
    assert.equal(strokes.mute, 'rgb(139, 92, 246)');
    assert.equal(strokes.sound, 'rgb(16, 185, 129)');
    assert.equal(strokes.archive, 'rgb(99, 102, 241)');
    assert.equal(strokes.folder, 'rgb(217, 119, 6)');
    assert.equal(strokes.contacts, 'rgb(6, 182, 212)');
    assert.equal(strokes.clear, 'rgb(244, 63, 94)');
  });

  await t.test('Semantic colors adapt to Dark theme', async () => {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.waitForTimeout(50);

    const darkStrokes = await page.evaluate(() => {
      const getStroke = (action) =>
        window.getComputedStyle(
          document.querySelector(`.chat-room-context button[data-room-action="${action}"] svg`)
        ).stroke;
      return {
        window: getStroke('window'),
        pin: getStroke('pin'),
        mute: getStroke('mute'),
        sound: getStroke('sound'),
        archive: getStroke('archive'),
        folder: getStroke('folder'),
        contacts: getStroke('to-contacts'),
        clear: getStroke('clear'),
      };
    });

    // #38bdf8 -> rgb(56, 189, 248)
    // #fb923c -> rgb(251, 146, 60)
    // #a78bfa -> rgb(167, 139, 250)
    // #34d399 -> rgb(52, 211, 153)
    // #818cf8 -> rgb(129, 140, 248)
    // #fbbf24 -> rgb(251, 191, 36)
    // #22d3ee -> rgb(34, 211, 238)
    // #fb7185 -> rgb(251, 113, 133)
    assert.equal(darkStrokes.window, 'rgb(56, 189, 248)');
    assert.equal(darkStrokes.pin, 'rgb(251, 146, 60)');
    assert.equal(darkStrokes.mute, 'rgb(167, 139, 250)');
    assert.equal(darkStrokes.sound, 'rgb(52, 211, 153)');
    assert.equal(darkStrokes.archive, 'rgb(129, 140, 248)');
    assert.equal(darkStrokes.folder, 'rgb(251, 191, 36)');
    assert.equal(darkStrokes.contacts, 'rgb(34, 211, 238)');
    assert.equal(darkStrokes.clear, 'rgb(251, 113, 133)');
  });

  await t.test('Capture verification screenshots across themes', async () => {
    const el = await page.$('#chatRoomContext');
    const themes = ['sky', 'dark', 'sand'];
    for (const theme of themes) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await page.waitForTimeout(50);
      const shotPath = resolve(root, `docs/task-chat-context-menu-verified-${theme}.png`);
      await el.screenshot({ path: shotPath });
      assert.ok(existsSync(shotPath), `${theme} verification screenshot must be generated`);
    }
  });

  await browser.close();
});
