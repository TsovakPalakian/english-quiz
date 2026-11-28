(() => {
  'use strict';
  const section = document.getElementById('messages');
  if (!section) return;
  const el = (id) => document.getElementById(id),
    timeline = el('msgTimeline'),
    composer = el('msgText');
  const escape = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const icon = (name) => '<i data-chat-icon="' + name + '"></i>';
  let iconFrame = 0;
  const icons = () => {
    if (!iconFrame)
      iconFrame = requestAnimationFrame(() => {
        iconFrame = 0;
        const roots = [section, ...document.querySelectorAll('.chat-context,.chat-dialog')]
          .filter((root) => root === section || !section.contains(root));
        for (const root of roots) {
          window.lucide?.createIcons({ nameAttr: 'data-chat-icon', root });
          window.lucide?.createIcons({ nameAttr: 'data-lucide', root });
          root.querySelectorAll('svg[data-chat-icon], svg[data-lucide]').forEach((node) => {
            node.removeAttribute('data-chat-icon');
            node.removeAttribute('data-lucide');
          });
        }
      });
  };
  const signedIn = () => (typeof window !== 'undefined' && window.authUser ? window.authUser : (typeof authUser !== 'undefined' ? authUser : null));
  let databaseResetting = false;
  const current = () =>
    !databaseResetting && signedIn() && !(typeof viewAccount !== 'undefined' && viewAccount) ? signedIn() : null;
  const reviewer = () => ['ADMIN', 'DEVELOPER'].includes(current()?.role);
  const active = () => section.classList.contains('on');
  const miniActive = () => {
    const m = el('chatMiniWindow');
    return Boolean(m && !m.hidden && !m.hasAttribute('hidden'));
  };
  const initials = (name) =>
    String(name || '?')
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase();
  const avatar = (name, group = false, subject = '') => {
    let cachedUrl = '';
    if (subject && !group) {
      const sid = String(subject);
      const cid = Number.isFinite(Number(sid)) && sid.trim() !== '' ? String(Number(sid)) : sid;
      try {
        cachedUrl = (typeof profileViews !== 'undefined' && (profileViews[sid]?.avatarUrl || (cid !== sid ? profileViews[cid]?.avatarUrl : ''))) ||
          localStorage.getItem('enquiz-user-avatar:' + sid) ||
          (cid !== sid ? localStorage.getItem('enquiz-user-avatar:' + cid) : '') || '';
      } catch {}
    }
    const hasPhoto = Boolean(cachedUrl && cachedUrl.startsWith('/api/messages/avatar?'));
    return (
      '<span class="chat-avatar' + (hasPhoto ? ' has-avatar-photo' : '') + '"' +
      (subject
        ? ' data-avatar-subject="' +
          escape(subject) +
          '" data-avatar-name="' +
          escape(name) +
          '" data-avatar-group="' +
          group +
          '"'
        : '') +
      '>' +
      (hasPhoto
        ? '<img src="' + escape(cachedUrl) + '" alt="' + escape(name || 'Avatar') + '">'
        : group
          ? icon('users-round')
          : escape(initials(name))) +
      '</span>'
    );
  };
  let profileViews = Object.create(null),
    profileRequested = new Set(),
    profileFrame = 0,
    interactiveAccount = '';
  const dateLabel = (value) => {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split('-').reverse().join('.');
    const d = new Date(value);
    return [String(d.getDate()).padStart(2, '0'), String(d.getMonth() + 1).padStart(2, '0'), d.getFullYear()].join('.');
  };
  const birthdayIso = (value) => value.trim().split('.').reverse().join('-');
  const stamp = (ms) => {
    const date = new Date(ms);
    return (
      dateLabel(ms) +
      ' · ' +
      time(ms) +
      '.' +
      String(date.getSeconds()).padStart(2, '0') +
      '.' +
      String(date.getMilliseconds()).padStart(3, '0')
    );
  };
  const time = (ms) => {
    const d = new Date(ms);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  const roomTime = (ms, now = Date.now()) => (dateLabel(ms) === dateLabel(now) ? time(ms) : dateLabel(ms));
  const roomPreview = (text) => {
    const words = String(text || '')
        .trim()
        .split(/\s+/),
      short = words.slice(0, 6).join(' '),
      chars = Array.from(short);
    return chars.length > 64 ? chars.slice(0, 64).join('') + '…' : short + (words.length > 6 ? '…' : '');
  };
  const folderUnread = (folder) =>
    data.rooms
      .filter((row) => folder.roomIds.includes(row.id) && !row.archived && !row.access?.blockedByMe)
      .reduce((sum, row) => sum + (row.unread?.personal || 0) + (row.unread?.learning || 0), 0);
  const isGroupChat = (row) => row?.kind === 'group' || row?.kind === 'circle';
  const roomTitle = (row) => {
    const role = row.kind === 'direct' ? row.peerRole || data.contacts.find((p) => String(p.id) === String(row.peerId))?.role : '';
    return row.title + (['Student', 'Teacher', 'Support'].includes(role) ? ' · ' + role : '');
  };
  const emojiSegmenter =
    typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  function emojiParts(m) {
    if (!emojiSegmenter || m.deleted || m.files?.length || m.examId || m.forwarded || m.replyTo) return [];
    const parts = [...emojiSegmenter.segment(String(m.text || '').trim())]
      .map((p) => p.segment)
      .filter((p) => !/^\s+$/u.test(p));
    const emoji =
      /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:[\u{E0020}-\u{E007E}]+\u{E007F})?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*)$/u;
    return parts.length <= 48 && parts.every((p) => emoji.test(p)) ? parts : [];
  }
  let account = '',
    signature = '',
    generation = 0,
    socket = null,
    seq = 0,
    reconnectTimer,
    reconnectCount = 0,
    ready = false,
    room = '',
    kind = 'personal',
    rightMode = '',
    infoTab = 'members',
    pinCycleRoom = '',
    pinCycleIndex = 0,
    unreadOnly = false,
    examDirty = false,
    catalogVersion = 0;
  let examRefreshTimer,
    examRefreshing = false;
  function scheduleExamRefresh() {
    examDirty = true;
    clearTimeout(examRefreshTimer);
    const gen = generation;
    examRefreshTimer = setTimeout(async () => {
      if (gen !== generation || !current() || examRefreshing) return;
      examRefreshing = true;
      try {
        while (examDirty && gen === generation && current()) {
          examDirty = false;
          if (typeof examPulling !== 'undefined' && examPulling) await examFlight;
          if (gen !== generation || !current()) return;
          await examPull(true);
          if (gen !== generation || !current()) return;
          examResetWork();
          examPullWork();
        }
      } catch {
        if (gen === generation) examDirty = true;
      } finally {
        examRefreshing = false;
        if (gen !== generation && examDirty && current()) scheduleExamRefresh();
      }
    }, 150);
  }
  let data = { rooms: [], contacts: [], groups: [], unread: { personal: 0, learning: 0 }, total: 0 },
    prefs = {},
    reply = null,
    pending = null,
    files = [],
    format = null,
    busy = false,
    loading = 0,
    searchToken = 0,
    searchBefore = 0,
    searchTimer,
    readTimer,
    listMode = 'chats',
    emojiMode = '';
  const myAccountId = () => String(data?.profile?.id || signedIn()?.id || account || '');
  const canonicalAccountId = (id) => {
    const s = String(id ?? '').trim();
    if (!s) return '';
    const n = Number(s);
    return Number.isFinite(n) ? String(n) : s;
  };
  const isOwnMessage = (m) => {
    if (!m) return false;
    const user = typeof signedIn === 'function' ? signedIn() : null;
    const prof = typeof data !== 'undefined' ? data?.profile : null;
    const me = myAccountId();
    if (me && String(m?.senderId ?? '') === me) return true;
    const canonical = typeof canonicalAccountId === 'function' ? canonicalAccountId : (id) => {
      const s = String(id ?? '').trim();
      if (!s) return '';
      const n = Number(s);
      return Number.isFinite(n) ? String(n) : s;
    };
    const ownIds = new Set([
      String(me || ''),
      String(prof?.id || ''),
      String(user?.id || ''),
      String(prof?.login || ''),
      String(user?.login || ''),
      String(typeof account !== 'undefined' ? account : ''),
      canonical(me),
      canonical(prof?.id),
      canonical(user?.id),
      canonical(prof?.login),
      canonical(user?.login),
    ].filter(Boolean));
    const sId = (m?.senderId != null && String(m.senderId).trim() !== '')
      ? String(m.senderId)
      : (m?.sender_id != null && String(m.sender_id).trim() !== '' ? String(m.sender_id) : '');
    const cId = canonical(sId);
    if (cId && ownIds.has(cId)) ownIds.add(sId);
    if (sId) return ownIds.has(sId) || Boolean(m?.pending);
    if (me && String(m?.sender ?? '') === me) return true;
    if (user?.login && String(m?.sender ?? '') === String(user.login)) return true;
    if (prof?.name && m?.sender && String(m.sender) === String(prof.name)) {
      const isDirectPeer = typeof data !== 'undefined' && Array.isArray(data?.rooms) &&
        typeof room !== 'undefined' && data.rooms.find((r) => r.id === room)?.title === prof.name;
      return !isDirectPeer;
    }
    if (user?.name && m?.sender && String(m.sender) === String(user.name)) {
      const isDirectPeer = typeof data !== 'undefined' && Array.isArray(data?.rooms) &&
        typeof room !== 'undefined' && data.rooms.find((r) => r.id === room)?.title === user.name;
      return !isDirectPeer;
    }
    return Boolean(m?.pending);
  };
  const chatCacheKey = () => 'english-chat-snapshot:' + account;
  const chatCacheDb = () =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open('enquiz-chat', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('snapshots')) req.result.createObjectStore('snapshots');
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
  const readChatCache = async () => {
    if (!account) return null;
    try {
      const db = await chatCacheDb();
      return await new Promise((resolve, reject) => {
        const req = db.transaction('snapshots', 'readonly').objectStore('snapshots').get(chatCacheKey());
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      try {
        return JSON.parse(localStorage.getItem(chatCacheKey()) || 'null');
      } catch {
        return null;
      }
    }
  };
  const writeChatCache = async (snapshot = data) => {
    const target = snapshot || data;
    if (!account || !target) return;
    const payload = {
      at: Date.now(),
      seq: target.seq || 0,
      profile: target.profile || data?.profile || null,
      rooms: target.rooms || [],
      contacts: target.contacts || [],
      groups: target.groups || [],
      folders: target.folders || [],
      unread: target.unread || { personal: 0, learning: 0 },
      total: target.total || 0,
      profiles: { ...(typeof profileViews !== 'undefined' ? profileViews : {}), ...(target.profiles || {}) },
    };
    try {
      const db = await chatCacheDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('snapshots', 'readwrite');
        tx.objectStore('snapshots').put(payload, chatCacheKey());
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      try {
        localStorage.setItem(chatCacheKey(), JSON.stringify(payload));
      } catch {}
    }
  };
  const applyChatCache = (cached) => {
    if (!cached || !Array.isArray(cached.rooms)) return false;
    data = {
      rooms: cached.rooms,
      profile: cached.profile || null,
      contacts: cached.contacts || [],
      groups: cached.groups || [],
      folders: cached.folders || [],
      unread: cached.unread || { personal: 0, learning: 0 },
      total: cached.total || 0,
      seq: cached.seq || 0,
    };
    if (cached.profile?.id && !account) account = String(cached.profile.id);
    if (cached.profiles && typeof cached.profiles === 'object') Object.assign(profileViews, cached.profiles);
    seq = Math.max(seq, cached.seq || 0);
    return true;
  };
  let recorder = null,
    recordTimer,
    recordProgressTimer,
    recordMode = 'audio',
    recordGesture = null,
    recordUploading = false;
  let contextMessage = null,
    contextRoom = '',
    selection = new Set(),
    selecting = false;
  let chatListView = '',
    contactGroupView = null,
    draggedPin = '';
  const mutedChat = (r) =>
    r?.archived ||
    r?.access?.blockedByMe ||
    (r?.muteUntil === undefined ? r?.muted : r.muteUntil === -1 || r.muteUntil > Date.now());
  let inputFrame = 0,
    inputBase = 0,
    uploadQueue = Promise.resolve(),
    dragDepth = 0,
    stickBottom = true;
  const uploads = new Map(),
    chatCenter = section.querySelector('.chat-center');
  const requests = new Map(),
    historyCache = new Map(),
    cursors = new Map(),
    membersCache = new Map(),
    previewCache = new Map();
