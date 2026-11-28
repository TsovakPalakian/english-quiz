import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('Chat room context menu icons and CSS definitions integrity', async (t) => {
  const iconsJs = readFileSync(resolve(root, 'production/chat-icons.js'), 'utf8');
  const chatCss = readFileSync(resolve(root, 'production/chat.css'), 'utf8');
  const messagesCss = readFileSync(resolve(root, 'rollback/production-assets/messages.css'), 'utf8');

  await t.test('All required Lucide icons are bundled in production/chat-icons.js', () => {
    assert.ok(iconsJs.includes('"ExternalLink"'), 'ExternalLink icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"BellOff"'), 'BellOff icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"FolderPlus"'), 'FolderPlus icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"Eraser"'), 'Eraser icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"Pin"'), 'Pin icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"Music"'), 'Music icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"Archive"'), 'Archive icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"UsersRound"'), 'UsersRound icon is included in chat-icons.js');
    assert.ok(iconsJs.includes('"Trash2"'), 'Trash2 icon is included in chat-icons.js');
  });

  await t.test('Compact dimensions and typography exist in chat.css and messages.css', () => {
    for (const [name, css] of [['chat.css', chatCss], ['messages.css', messagesCss]]) {
      assert.ok(css.includes('.chat-room-context'), `${name} contains .chat-room-context`);
      assert.ok(css.includes('width:195px'), `${name} has compact width: 195px`);
      assert.ok(css.includes('min-height:32px'), `${name} has compact button min-height: 32px`);
      assert.ok(css.includes('font-size:13px'), `${name} has compact font-size: 13px`);
      assert.ok(css.includes('width:15px;height:15px'), `${name} has compact icon dimensions: 15x15 px`);
    }
  });

  await t.test('Semantic colored stroke rules for all data-room-action items exist', () => {
    const requiredActions = [
      'window',
      'pin',
      'mute',
      'sound',
      'archive',
      'folder',
      'to-contacts',
      'clear',
      'delete',
    ];
    for (const action of requiredActions) {
      assert.ok(
        chatCss.includes(`data-room-action="${action}"`),
        `chat.css has stroke color rule for data-room-action="${action}"`
      );
    }
  });
});
