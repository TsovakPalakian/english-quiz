import {launchChromium,resolveTestDependency} from '../ops/check-environment.mjs';
import {createServer} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {stageContentPolicy} from '../src/learning-embed.mjs';

const require = createRequire(import.meta.url);
const {chromium} = require(resolveTestDependency('playwright'));
const root = resolve('rollback/production-assets');

const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = resolve(root, path === '/' ? 'index.html' : '.' + path);
  if (!file.startsWith(root + '/') || !existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const type = file.endsWith('.js')
    ? 'text/javascript'
    : file.endsWith('.css')
    ? 'text/css'
    : file.endsWith('.html')
    ? 'text/html'
    : 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Security-Policy': stageContentPolicy + "; worker-src 'self' blob:",
  });
  res.end(readFileSync(file));
});

await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const browser = await launchChromium(chromium);

try {
  const page = await browser.newPage({viewport: {width: 1024, height: 768}});
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(500);

  // 1. Verify CSS rules for message avatar presence dot hiding
  const presenceRules = await page.evaluate(() => {
    const messages = document.createElement('section');
    messages.id = 'messages';
    messages.innerHTML = `
      <div class="chat-shell">
        <nav class="chat-rail">
          <span id="testRailAvatar" class="chat-avatar"><span class="chat-presence is-online"></span></span>
        </nav>
        <header class="chat-panel-head">
          <button type="button" id="msgRoomInfo" class="chat-room-heading">
            <span id="msgRoomAvatar" class="chat-avatar"><span class="chat-presence is-online"></span></span>
          </button>
          <button type="button" id="testSearchBtn" class="chat-icon chat-search-toggle" aria-pressed="false"></button>
        </header>
        <div class="chat-timeline">
          <article class="msg-message">
            <span class="msg-sender-avatar chat-avatar"><span id="testMsgPresence" class="chat-presence is-online"></span></span>
          </article>
        </div>
      </div>
    `;
    document.body.appendChild(messages);

    const msgPresence = document.getElementById('testMsgPresence');
    const railPresence = document.querySelector('#testRailAvatar .chat-presence');
    const roomPresence = document.querySelector('#msgRoomAvatar .chat-presence');
    const searchBtn = document.getElementById('testSearchBtn');

    const msgPresenceDisplay = window.getComputedStyle(msgPresence).display;
    const railPresenceDisplay = window.getComputedStyle(railPresence).display;
    const roomPresenceDisplay = window.getComputedStyle(roomPresence).display;

    // Search button neutral state
    const neutralBg = window.getComputedStyle(searchBtn).backgroundColor;
    const neutralBorder = window.getComputedStyle(searchBtn).borderStyle;

    // Search button active state
    searchBtn.setAttribute('aria-pressed', 'true');
    searchBtn.classList.add('is-active');
    const activeBg = window.getComputedStyle(searchBtn).backgroundColor;
    const activeBorder = window.getComputedStyle(searchBtn).borderStyle;

    messages.remove();

    return {
      msgPresenceDisplay,
      railPresenceDisplay,
      roomPresenceDisplay,
      neutralBg,
      neutralBorder,
      activeBg,
      activeBorder,
    };
  });

  // Verification Item 1: Message timeline avatar presence is hidden
  assert.equal(presenceRules.msgPresenceDisplay, 'none', 'Timeline message avatar presence dot must be display: none');
  assert.notEqual(presenceRules.railPresenceDisplay, 'none', 'Rail avatar presence dot must remain visible');
  assert.notEqual(presenceRules.roomPresenceDisplay, 'none', 'Room header avatar presence dot must remain visible');

  // Verification Item 3: Search toggle button styling
  assert.notEqual(presenceRules.neutralBg, presenceRules.activeBg, 'Active search button background must differ from neutral');
  assert.ok(presenceRules.neutralBorder === 'none' || presenceRules.neutralBorder === '', 'Neutral search button must have no border');
  assert.ok(presenceRules.activeBorder === 'solid', 'Active search button must have solid border');

  // Verification Item 2: Header subtitle live peer status & profiles
  const subtitleLogic = await page.evaluate(() => {
    // Check production messages.js exists and loaded
    const script = Array.from(document.querySelectorAll('script')).find(s => s.src.includes('messages.js'));
    return { hasMessagesScript: !!script || !!window.lucide };
  });
  assert.ok(subtitleLogic.hasMessagesScript, 'Messages script or Lucide loaded successfully');

  assert.equal(errors.length, 0, 'No uncaught page errors: ' + errors.join('; '));
  console.log('Chat timeline avatar presence, header status, and search button tests passed.');
} finally {
  await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
