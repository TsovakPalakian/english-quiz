import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { extractFunction } from './helpers/extract-function.mjs';

const source = readFileSync(new URL('../production/chat.js', import.meta.url), 'utf8');

test('avatar helper immediately outputs cached avatar photo to prevent initial text flicker', () => {
  const avatarDef = extractFunction(source, 'avatar');
  assert.ok(avatarDef, 'avatar helper definition found in chat.js');

  const profileViews = {
    'student_202': { avatarUrl: '/api/messages/avatar?subject=student_202' }
  };
  const localStorageStore = new Map([
    ['enquiz-user-avatar:student_303', '/api/messages/avatar?subject=student_303']
  ]);
  const localStorage = {
    getItem: (key) => localStorageStore.get(key) || null
  };

  const ctx = {
    profileViews,
    localStorage,
    escape: (s) => String(s ?? ''),
    initials: (name) => String(name || '').slice(0, 2).toUpperCase(),
    icon: (name) => `<i data-lucide="${name}"></i>`,
    String,
    Number,
    Boolean
  };

  const avatar = runInNewContext(avatarDef + '\navatar', ctx);

  // 1. When avatar URL is cached in profileViews
  const htmlWithProfile = avatar('Bob Student', false, 'student_202');
  assert.ok(htmlWithProfile.includes('has-avatar-photo'), 'Avatar element should have has-avatar-photo class');
  assert.ok(htmlWithProfile.includes('<img src="/api/messages/avatar?subject=student_202" alt="Bob Student">'), 'Avatar element should immediately render img tag');

  // 2. When avatar URL is cached in localStorage
  const htmlWithStorage = avatar('Alice Learner', false, 'student_303');
  assert.ok(htmlWithStorage.includes('has-avatar-photo'), 'Avatar element should have has-avatar-photo class from localStorage');
  assert.ok(htmlWithStorage.includes('<img src="/api/messages/avatar?subject=student_303" alt="Alice Learner">'), 'Avatar element should render img tag from localStorage');

  // 3. When no avatar photo is cached, renders initials without photo class
  const htmlWithoutPhoto = avatar('Charlie New', false, 'student_404');
  assert.ok(!htmlWithoutPhoto.includes('has-avatar-photo'), 'Avatar without cached photo should not have has-avatar-photo');
  assert.ok(htmlWithoutPhoto.includes('CH'), 'Avatar without cached photo should render initials');
});

test('syncPeerToWidgets preserves existing peer avatar and never defaults to Teacher', () => {
  const syncPeerDef = extractFunction(source, 'syncPeerToWidgets');
  const cleanInitialsDef = extractFunction(source, 'cleanInitials');
  assert.ok(syncPeerDef, 'syncPeerToWidgets definition found');
  assert.ok(cleanInitialsDef, 'cleanInitials definition found');

  const dockAvatar = { textContent: 'BS' };
  const dockTitle = { textContent: 'Bob Student' };
  const miniAvatar = { textContent: 'BS' };
  const miniTitle = { textContent: 'Bob Student' };

  const elements = {
    chatDockWidget: {},
    chatDockAvatar: dockAvatar,
    chatDockTitle: dockTitle,
    chatMiniWindow: {},
    miniRoomAvatar: miniAvatar,
    miniRoomTitle: miniTitle
  };

  const data = { rooms: [] }; // Room momentarily not found in data.rooms
  let miniTimelineSynced = false;

  const ctx = {
    room: 'direct:teacher_101:student_202',
    data,
    el: (id) => elements[id] || null,
    roomTitle: (r) => r.title,
    initials: (s) => String(s || '').slice(0, 2).toUpperCase(),
    syncMiniTimeline: () => { miniTimelineSynced = true; },
    String
  };

  const sync = runInNewContext(cleanInitialsDef + '\n' + syncPeerDef + '\nsyncPeerToWidgets', ctx);

  // Execute sync when room is active but data.rooms is temporarily empty during message transit
  sync();

  assert.equal(dockAvatar.textContent, 'BS', 'Dock avatar must retain Bob Student initials and not flip to Teacher');
  assert.equal(dockTitle.textContent, 'Bob Student', 'Dock title must retain Bob Student and not flip to Teacher');
  assert.equal(miniAvatar.textContent, 'BS', 'Mini avatar must retain Bob Student initials');
  assert.equal(miniTitle.textContent, 'Bob Student', 'Mini title must retain Bob Student');
});

test('mergeNode preserves existing msg-sender-avatar element during messageHTML updates', () => {
  const mergeNodeDef = extractFunction(source, 'mergeNode');
  const chatReceiptFaceDef = extractFunction(source, 'chatReceiptFace');
  assert.ok(mergeNodeDef, 'mergeNode definition found');

  let timelineAppended = null;
  const existingAvatar = {
    tagName: 'SPAN',
    className: 'chat-avatar msg-sender-avatar has-avatar-photo',
    innerHTML: '<img src="/api/messages/avatar?subject=student_202">'
  };

  const existingNode = {
    dataset: { content: 'old_content', msgId: '10' },
    querySelector: (sel) => {
      if (sel === '.msg-sender-avatar') return existingAvatar;
      return null;
    },
    insertAdjacentElement: (pos, elem) => {
      if (pos === 'afterbegin') existingNode._restoredAvatar = elem;
    },
    set innerHTML(val) {
      existingNode._innerHTML = val;
    },
    get innerHTML() {
      return existingNode._innerHTML || '';
    },
    className: 'msg-message',
    tabIndex: -1
  };

  const timeline = {
    querySelector: (sel) => (sel.includes('10') ? existingNode : null),
    querySelectorAll: () => [existingNode],
    append: (node) => { timelineAppended = node; }
  };

  let daysSynced = false;
  const ctx = {
    timeline,
    data: { rooms: [] },
    room: 'fixture',
    isOwnMessage: () => false,
    messageHTML: (m) => `<header><strong>${m.sender}</strong></header><p class="chat-message-text">${m.text}</p>`,
    dateLabel: () => 'Today',
    decorateLinks: () => {},
    syncDays: () => { daysSynced = true; },
    icons: () => {},
    emojiParts: () => [],
    watchRoundVideos: () => {},
    watchAudio: () => {},
    watchImages: () => {},
    timelineResize: { observe: () => {} },
    selection: new Set(),
    JSON,
    CSS: { escape: String },
    String
  };

  const merge = runInNewContext(chatReceiptFaceDef + '\n' + mergeNodeDef + '\nmergeNode', ctx);

  const updatedMessage = {
    id: 10,
    senderId: 'student_202',
    sender: 'Bob Student',
    text: 'Updated message body',
    createdMs: Date.now()
  };

  merge(updatedMessage);

  assert.ok(existingNode._restoredAvatar, 'Existing avatar element must be restored at afterbegin');
  assert.equal(existingNode._restoredAvatar, existingAvatar, 'Restored avatar must be the exact pre-existing avatar DOM element');
  assert.ok(daysSynced, 'syncDays should be triggered after update');
});
