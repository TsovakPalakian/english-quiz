import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('.');

test('Chat rail exit button removal: DOM, logic, and production assets verification', () => {
  // 1. Verify production/chat.html
  const chatHtml = readFileSync(resolve(root, 'production/chat.html'), 'utf8');
  assert.equal(chatHtml.includes('id="msgExit"'), false, 'production/chat.html must not declare #msgExit');
  assert.equal(chatHtml.includes('id="msgSettings"'), true, 'production/chat.html must preserve #msgSettings');
  assert.equal(chatHtml.includes('id="msgWinClose"'), true, 'production/chat.html must preserve #msgWinClose');

  // Verify chat-rail-bottom contains only msgSettings
  const railBottomMatch = chatHtml.match(/<div class="chat-rail-bottom">([\s\S]*?)<\/div>/);
  assert.ok(railBottomMatch, 'chat-rail-bottom must exist');
  const railBottomContent = railBottomMatch[1];
  assert.ok(railBottomContent.includes('id="msgSettings"'), 'chat-rail-bottom must contain #msgSettings');
  assert.equal(railBottomContent.includes('id="msgExit"'), false, 'chat-rail-bottom must not contain #msgExit');

  // 2. Verify production/chat/90-settings.js
  const settingsJs = readFileSync(resolve(root, 'production/chat/90-settings.js'), 'utf8');
  assert.equal(settingsJs.includes("el('msgExit')"), false, 'production/chat/90-settings.js must not reference msgExit');

  // 3. Verify built production assets
  const indexHtml = readFileSync(resolve(root, 'rollback/production-assets/index.html'), 'utf8');
  assert.equal(indexHtml.includes('id="msgExit"'), false, 'rollback/production-assets/index.html must not contain #msgExit');
  assert.ok(indexHtml.includes('id="msgSettings"'), 'rollback/production-assets/index.html must preserve #msgSettings');

  const messagesJs = readFileSync(resolve(root, 'rollback/production-assets/messages.js'), 'utf8');
  assert.equal(messagesJs.includes("el('msgExit')"), false, 'rollback/production-assets/messages.js must not reference msgExit');
});
