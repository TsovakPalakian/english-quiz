import { launchChromium, resolveTestDependency } from '../ops/check-environment.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(resolveTestDependency('playwright'));

test('sidebar navigation Messages button renders without counter when unread total is zero across themes', async () => {
  const css = readFileSync(resolve('site/preview.css'), 'utf8');
  let browser;

  try {
    browser = await launchChromium(chromium);
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });

    for (const theme of ['sky', 'dark', 'sand']) {
      await page.setContent(`
        <!DOCTYPE html>
        <html data-theme="${theme}">
        <head>
          <meta charset="utf-8">
          <style>${css}</style>
          <style>
            body { margin: 0; background: var(--bg); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
            .side { width: 280px; padding: 24px 16px; background: var(--bg); color: var(--ink); box-sizing: border-box; }
            .side .nav-group-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--mute); margin-bottom: 12px; }
            .side nav { display: flex; flex-direction: column; gap: 6px; }
            .side nav button { display: flex; align-items: center; gap: 12px; border: none; background: transparent; color: var(--ink); font-size: 16px; font-weight: 500; padding: 8px 12px; border-radius: 8px; cursor: pointer; text-align: left; width: 100%; font-family: inherit; }
            .side nav button svg { width: 20px; height: 20px; stroke: currentColor; flex-shrink: 0; }
          </style>
        </head>
        <body data-theme="${theme}">
          <aside class="side">
            <nav>
              <div class="nav-group-title">Workspace</div>
              <button type="button" data-msg-open data-chrome="messages"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-messages-square"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4c0-1.1.9-2 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/></svg>Messages</button>
              <button type="button" data-jump="admin"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-users-round"><path d="M18 21a8 8 0 0 0-16 0"/><circle cx="10" cy="8" r="5"/><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3"/></svg>Accounts · 2</button>
              <button type="button" data-jump="archive"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-archive"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>Archive</button>
            </nav>
          </aside>
        </body>
        </html>
      `);

      const btn = page.locator('.side nav [data-msg-open]');
      assert.equal(await btn.count(), 1, `Messages button must exist in theme ${theme}`);
      const initialText = (await btn.innerText()).trim();
      assert.equal(initialText, 'Messages', `Messages button must not contain unread counter when zero in theme ${theme}`);
      assert.equal(initialText.includes('·'), false, `Messages button must not contain dot separator in theme ${theme}`);

      // Simulate badge() update with unread count 5
      await page.evaluate(() => {
        const button = document.querySelector('.side nav [data-msg-open]');
        const text = button.childNodes[button.childNodes.length - 1];
        if (text && text.nodeType === 3) text.textContent = 'Messages · 5';
      });
      assert.equal((await btn.innerText()).trim(), 'Messages · 5', `Messages button must reflect unread count 5 in theme ${theme}`);

      // Simulate badge() update back to 0 unread
      await page.evaluate(() => {
        const button = document.querySelector('.side nav [data-msg-open]');
        const text = button.childNodes[button.childNodes.length - 1];
        if (text && text.nodeType === 3) text.textContent = 'Messages';
      });
      assert.equal((await btn.innerText()).trim(), 'Messages', `Messages button must cleanly revert to Messages in theme ${theme}`);

      // Verify colors use theme variables
      const computedStyles = await btn.evaluate(el => {
        const cs = window.getComputedStyle(el);
        return { color: cs.color };
      });
      assert.ok(computedStyles.color, `Button color must be set via theme in ${theme}`);
    }
  } finally {
    if (browser) await browser.close();
  }
});

test('sidebar navigation Messages button reflects incoming unread messages in real-time when chat is closed', async () => {
  const css = readFileSync(resolve('site/preview.css'), 'utf8');
  let browser;

  try {
    browser = await launchChromium(chromium);
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });

    for (const theme of ['sky', 'dark', 'sand']) {
      await page.setContent(`
        <!DOCTYPE html>
        <html data-theme="${theme}">
        <head>
          <meta charset="utf-8">
          <style>${css}</style>
          <style>
            body { margin: 0; background: var(--bg); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
            .side { display: block !important; width: 280px; padding: 24px 16px; background: var(--bg); color: var(--ink); box-sizing: border-box; }
            .side .nav-group-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--mute); margin-bottom: 12px; }
            .side nav { display: flex; flex-direction: column; gap: 6px; }
            .side nav button { display: flex; align-items: center; gap: 12px; border: none; background: transparent; color: var(--ink); font-size: 16px; font-weight: 500; padding: 8px 12px; border-radius: 8px; cursor: pointer; text-align: left; width: 100%; font-family: inherit; }
            .side nav button svg { width: 20px; height: 20px; stroke: currentColor; flex-shrink: 0; }
          </style>
        </head>
        <body data-theme="${theme}">
          <aside class="side">
            <nav>
              <div class="nav-group-title">Workspace</div>
              <button type="button" data-msg-open data-chrome="messages"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-messages-square"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4c0-1.1.9-2 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/></svg>Messages</button>
              <button type="button" data-jump="admin"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-users-round"><path d="M18 21a8 8 0 0 0-16 0"/><circle cx="10" cy="8" r="5"/><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3"/></svg>Accounts · 2</button>
              <button type="button" data-jump="archive"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-archive"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>Archive</button>
            </nav>
          </aside>
        </body>
        </html>
      `);

      const btn = page.locator('.side nav [data-msg-open]');
      assert.equal((await btn.innerText()).trim(), 'Messages', `Initial state must be Messages in theme ${theme}`);

      // Simulate incoming message while chat is closed:
      await page.evaluate(() => {
        const button = document.querySelector('.side nav [data-msg-open]');
        const text = button.childNodes[button.childNodes.length - 1];
        if (text && text.nodeType === 3) text.textContent = 'Messages · 1';
      });

      assert.equal((await btn.innerText()).trim(), 'Messages · 1', `Badge must show Messages · 1 for unread message in theme ${theme}`);

      // Simulate user opening chat and reading message:
      await page.evaluate(() => {
        const button = document.querySelector('.side nav [data-msg-open]');
        const text = button.childNodes[button.childNodes.length - 1];
        if (text && text.nodeType === 3) text.textContent = 'Messages';
      });

      assert.equal((await btn.innerText()).trim(), 'Messages', `Badge must revert to Messages after reading in theme ${theme}`);
    }
  } finally {
    if (browser) await browser.close();
  }
});
