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
  function scheduleProfiles() {
    if (profileFrame) return;
    profileFrame = requestAnimationFrame(async () => {
      profileFrame = 0;
      markAccountProfiles();
      paintProfiles();
      if (!ready) return;
      const ids = [
          ...new Set([
            ...data.contacts.map((p) => p.id),
            ...data.rooms.map((r) => (isGroupChat(r) ? r.id : r.peerId)),
            ...[...document.querySelectorAll('[data-avatar-subject]')].flatMap((n) => {
              const sid = n.dataset.avatarSubject;
              const cid = Number.isFinite(Number(sid)) && String(sid).trim() !== '' ? String(Number(sid)) : sid;
              return cid && cid !== sid ? [sid, cid] : [sid];
            }),
          ]),
        ].filter((id) => id && !profileRequested.has(id)),
        gen = generation;
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        batch.forEach((id) => profileRequested.add(id));
        try {
          const result = await request('profiles', { ids: batch });
          if (gen !== generation) return;
          let changed = false;
          for (const profile of result.profiles || []) {
            changed ||= (profileViews[profile.id]?.username || '') !== (profile.username || '');
            profileViews[profile.id] = profile;
            if (profile.avatarUrl) {
              try { localStorage.setItem('enquiz-user-avatar:' + profile.id, profile.avatarUrl); } catch {}
            }
          }
          paintProfiles();
          if (changed) paintRooms();
        } catch {
          batch.forEach((id) => profileRequested.delete(id));
        }
      }
    });
  }
  function markAccountProfiles() {
    const brand = document.querySelector('.brand-account'),
      owner = signedIn();
    if (brand && brand.dataset.owner !== (owner?.id || 'guest')) {
      brand.dataset.owner = owner?.id || 'guest';
      brand.innerHTML = avatar(owner?.name || owner?.login || '?', false, owner?.id || '');
    }
    const person = typeof viewAccount !== 'undefined' && viewAccount ? viewAccount : signedIn();
    if (person)
      for (const id of ['accountBody', 'profileBody']) {
        const root = el(id),
          entry = root?.querySelector('.entry');
        if (!entry) continue;
        if (!root.querySelector('.account-avatar-row')) {
          const row = document.createElement('div');
          row.className = 'account-avatar-row';
          row.innerHTML =
            avatar(person.name || person.login, false, person.id) +
            '<span data-presence-subject="' +
            escape(person.id) +
            '"></span>' +
            (String(person.id) === String(signedIn()?.id)
              ? '<button type="button" class="btn" data-avatar-upload="' + escape(person.id) + '">Upload photo</button>'
              : '');
          entry.before(row);
        }
      }
    document.querySelectorAll('#admin [data-account="user"][data-id]').forEach((node) => {
      if (node.querySelector('[data-avatar-subject]')) return;
      node.insertAdjacentHTML(
        'afterbegin',
        avatar(node.querySelector('b')?.textContent || '?', false, node.dataset.id),
      );
    });
    const detail = el('adminUser'),
      button = detail?.querySelector('[data-account][data-id]'),
      heading = detail?.querySelector('.stat-kicker');
    if (button && heading && !detail.querySelector('.account-avatar-row'))
      heading.insertAdjacentHTML(
        'afterend',
        '<div class="account-avatar-row">' +
          avatar(heading.textContent, false, button.dataset.id) +
          '<span data-presence-subject="' +
          escape(button.dataset.id) +
          '"></span></div>',
      );
  }
  function getSubjectPresence(id, p) {
    const sid = String(id || p?.id || '');
    const cid = Number.isFinite(Number(sid)) && sid.trim() !== '' ? String(Number(sid)) : sid;
    const myId = String(account || signedIn()?.id || '');
    const isMe = !!(sid && (sid === myId || (cid && cid === myId)));

    let status = p?.status || '';
    if (!status && sid) {
      try {
        status = localStorage.getItem('lumiscia-user-status:' + sid) ||
          (cid !== sid ? localStorage.getItem('lumiscia-user-status:' + cid) : '') || '';
      } catch {}
    }
    if (!status && isMe) {
      if (typeof getUserStatus === 'function') status = getUserStatus();
      else if (typeof window.getUserStatus === 'function') status = window.getUserStatus();
      else {
        try { status = localStorage.getItem('lumiscia-user-status') || ''; } catch {}
      }
    }
    if (!status && !p && isMe) status = 'online';

    if (!status && (p?.role === 'Teacher' || p?.teacher) && typeof isLessonActive === 'function' && isLessonActive()) {
      status = 'in_class';
    }

    const isOnline = p ? !!p.online : (isMe ? true : false);
    if (!status) {
      status = isOnline ? 'online' : 'offline';
    }

    if (p && !p.online && !isMe) {
      return { status: 'offline', className: '', label: 'Offline', title: 'Offline' };
    }
    if (status === 'in_class') {
      return { status: 'in_class', className: ' is-in_class', label: 'In class', title: 'In Class' };
    }
    if (status === 'away') {
      return { status: 'away', className: ' is-away', label: 'Away', title: 'Away' };
    }
    if (status === 'offline') {
      return { status: 'offline', className: '', label: 'Offline', title: 'Offline' };
    }
    return { status: 'online', className: ' is-online', label: 'Online', title: 'Online' };
  }
  window.getSubjectPresence = getSubjectPresence;

  function paintProfiles() {
    document.querySelectorAll('[data-avatar-subject]').forEach((node) => {
      const id = node.dataset.avatarSubject;
      const cid = Number.isFinite(Number(id)) && String(id).trim() !== '' ? String(Number(id)) : id;
      let cachedUrl = '';
      try {
        cachedUrl = localStorage.getItem('enquiz-user-avatar:' + id) ||
          (cid !== id ? localStorage.getItem('enquiz-user-avatar:' + cid) : '') || '';
      } catch {}
      const p = profileViews[id] || (cid !== id ? profileViews[cid] : null),
        group = id.startsWith('group:'),
        url = (p?.avatarUrl?.startsWith('/api/messages/avatar?') ? p.avatarUrl : '') || (cachedUrl?.startsWith('/api/messages/avatar?') ? cachedUrl : ''),
        presence = getSubjectPresence(id, p),
        state = url + '|' + presence.status + '|' + node.dataset.avatarName;
      if (
        node.dataset.avatarState === state &&
        (!p || group || node.querySelector('.chat-presence')) &&
        (!url || node.querySelector('img'))
      )
        return;
      if (!url && !p && node.querySelector('img')) return;
      node.dataset.avatarState = state;
      node.innerHTML =
        (url
          ? '<img src="' + escape(url) + '" alt="' + escape(node.dataset.avatarName || 'Avatar') + '">'
          : group
            ? icon('users-round')
            : escape(initials(node.dataset.avatarName))) +
        (!group && (p || presence.className)
          ? '<span class="chat-presence' +
            presence.className +
            '" aria-label="' +
            escape(presence.title) +
            '"></span>'
          : '');
      if (node.id !== 'msgProfile') {
        node.title = group ? 'Group photo' : p ? presence.title : (presence.title || 'Status unavailable');
      }
      node.classList.toggle('has-avatar-photo', !!url);
      if (url && !node.closest('#msgProfile, .brand-account, .user-profile-pill-wrap, .user-profile-pill, .user-profile-popover, [data-mobile-profile-tab]')) {
        node.setAttribute('role', 'button');
        node.tabIndex = 0;
      } else {
        node.removeAttribute('role');
        node.removeAttribute('tabindex');
      }
      if (group && !url) window.lucide?.createIcons({ root: node });
    });
    document.querySelectorAll('[data-presence-subject]').forEach((node) => {
      const id = node.dataset.presenceSubject;
      const cid = Number.isFinite(Number(id)) && String(id).trim() !== '' ? String(Number(id)) : id;
      const p = profileViews[id] || (cid !== id ? profileViews[cid] : null),
        presence = getSubjectPresence(id, p),
        label = presence.label || (p ? (p.online ? 'Online' : 'Offline') : (node.textContent || 'Status unavailable'));
      if (node.textContent !== label) node.textContent = label;
    });
    document.querySelectorAll('[data-profile-details-subject]').forEach((node) => {
      const p = profileViews[node.dataset.profileDetailsSubject],
        html =
          (p?.username ? '<span>' + escape(p.username) + '</span>' : '') +
          (p?.phone ? '<span>Phone: ' + escape(p.phone) + '</span>' : '') +
          (p?.birthday ? '<span>Birthday: ' + escape(dateLabel(p.birthday)) + '</span>' : '');
      if (node.innerHTML !== html) node.innerHTML = html;
    });
  }
  window.paintProfiles = paintProfiles;
  function openAvatar(subject) {
    const cid = Number.isFinite(Number(subject)) && String(subject).trim() !== '' ? String(Number(subject)) : subject;
    const url = profileViews[subject]?.avatarUrl || (cid !== subject ? profileViews[cid]?.avatarUrl : null);
    if (!url?.startsWith('/api/messages/avatar?')) return;
    const node = dialog('Photo', '<img class="chat-avatar-full" src="' + escape(url) + '" alt="Profile photo">');
    node.classList.add('chat-avatar-dialog');
    node.style.maxWidth = 'min(92vw,1000px)';
    node.addEventListener('click', (event) => {
      const r = node.getBoundingClientRect();
      if (
        event.target === node &&
        (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
      )
        node.close();
    });
  }
  function editAvatar(bitmap) {
    return new Promise((resolve) => {
      const node = dialog(
        'Edit photo',
        '<canvas class="chat-photo-crop" width="360" height="360" aria-label="Move photo inside the avatar circle"></canvas><div class="chat-photo-tools"><button type="button" class="chat-icon" data-crop-rotate title="Rotate" aria-label="Rotate">' +
          icon('rotate-cw') +
          '</button><button type="button" class="chat-icon" data-crop-flip title="Mirror" aria-label="Mirror">' +
          icon('flip-horizontal') +
          '</button><button type="button" class="chat-icon" data-crop-reset title="Reset" aria-label="Reset">' +
          icon('rotate-ccw') +
          '</button><label>Zoom<input type="range" min="1" max="4" step="0.01" value="1" data-crop-zoom></label></div><div class="chat-photo-actions"><button type="button" class="chat-link" data-crop-cancel>Cancel</button><button type="button" class="primary" data-crop-done>Done</button></div>',
      );
      node.classList.add('chat-photo-editor');
      let rotation = 0,
        mirror = 1,
        zoom = 1,
        x = 0,
        y = 0,
        drag = null,
        result = null;
      const canvas = node.querySelector('canvas'),
        context = canvas.getContext('2d'),
        slider = node.querySelector('[data-crop-zoom]'),
        size = 360,
        diameter = 320;
      const scale = () =>
        zoom *
        Math.max(
          diameter / (rotation % 180 ? bitmap.height : bitmap.width),
          diameter / (rotation % 180 ? bitmap.width : bitmap.height),
        );
      function draw(target = context, output = 360, mask = true) {
        const s = scale(),
          w = (rotation % 180 ? bitmap.height : bitmap.width) * s,
          h = (rotation % 180 ? bitmap.width : bitmap.height) * s;
        x = Math.max(-(w - diameter) / 2, Math.min((w - diameter) / 2, x));
        y = Math.max(-(h - diameter) / 2, Math.min((h - diameter) / 2, y));
        target.clearRect(0, 0, output, output);
        target.save();
        target.scale(output / (mask ? size : diameter), output / (mask ? size : diameter));
        target.fillStyle = '#fff';
        target.fillRect(0, 0, mask ? size : diameter, mask ? size : diameter);
        target.translate((mask ? size : diameter) / 2 + x, (mask ? size : diameter) / 2 + y);
        target.rotate((rotation * Math.PI) / 180);
        target.scale(mirror * s, s);
        target.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
        target.restore();
        if (mask) {
          target.fillStyle = 'rgba(0,0,0,.65)';
          target.beginPath();
          target.rect(0, 0, size, size);
          target.arc(size / 2, size / 2, diameter / 2, 0, Math.PI * 2, true);
          target.fill('evenodd');
          target.strokeStyle = 'rgba(255,255,255,.65)';
          target.lineWidth = 1;
          target.beginPath();
          target.arc(size / 2, size / 2, diameter / 2, 0, Math.PI * 2);
          target.stroke();
        }
      }
      slider.oninput = () => {
        zoom = Number(slider.value);
        draw();
      };
      node.querySelector('[data-crop-rotate]').onclick = () => {
        rotation = (rotation + 90) % 360;
        x = y = 0;
        draw();
      };
      node.querySelector('[data-crop-flip]').onclick = () => {
        mirror *= -1;
        draw();
      };
      node.querySelector('[data-crop-reset]').onclick = () => {
        rotation = 0;
        mirror = zoom = 1;
        x = y = 0;
        slider.value = '1';
        draw();
      };
      canvas.onpointerdown = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        drag = { x: event.clientX, y: event.clientY, offsetX: x, offsetY: y };
        canvas.setPointerCapture(event.pointerId);
      };
      canvas.onpointermove = (event) => {
        if (!drag) return;
        const ratio = size / canvas.getBoundingClientRect().width;
        x = drag.offsetX + (event.clientX - drag.x) * ratio;
        y = drag.offsetY + (event.clientY - drag.y) * ratio;
        draw();
      };
      canvas.onpointerup =
        canvas.onpointercancel =
        canvas.onlostpointercapture =
          () => {
            drag = null;
          };
      canvas.addEventListener(
        'wheel',
        (event) => {
          event.preventDefault();
          zoom = Math.max(1, Math.min(4, zoom - event.deltaY * 0.002));
          slider.value = String(zoom);
          draw();
        },
        { passive: false },
      );
      node.querySelector('[data-crop-cancel]').onclick = () => node.close();
      node.querySelector('[data-crop-done]').onclick = () => {
        const output = document.createElement('canvas');
        output.width = output.height = 1024;
        draw(output.getContext('2d'), 1024, false);
        result = output;
        node.close();
      };
      node.addEventListener('close', () => resolve(result), { once: true });
      draw();
      icons();
    });
  }
  async function uploadAvatar(subject, file) {
    if (!file) return;
    const gen = generation;
    if (file.size > 25 * 1024 * 1024) throw new Error('Maximum file size is 25 MB.');
    let source = file;
    if (/\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type)) {
      const module = await import('/heic-to-1.6.6.js');
      source = await module.heicTo({ blob: file, type: 'image/jpeg', quality: 0.9 });
    }
    const bitmap = await createImageBitmap(source);
    let canvas;
    try {
      canvas = await editAvatar(bitmap);
    } finally {
      bitmap.close();
    }
    if (!canvas || gen !== generation) return;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size > 2 * 1024 * 1024) throw new Error('Photo is too large. Choose a smaller image.');
    if (gen !== generation) return;
    const response = await fetch('/api/messages/avatar?subject=' + encodeURIComponent(subject), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': blob.type },
        body: blob,
      }),
      result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Photo upload failed.');
    if (gen !== generation) return;
    profileViews[result.profile.id] = result.profile;
    settingsProfileCache = null;
    scheduleProfiles();
  }
  document.addEventListener(
    'click',
    (event) => {
      if (event.target.closest('[data-profile-edit]')) {
        settings();
        return;
      }
      const upload = event.target.closest('[data-avatar-upload]');
      if (upload) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*,.heic,.heif';
        input.onchange = async () => {
          upload.disabled = true;
          try {
            await uploadAvatar(upload.dataset.avatarUpload, input.files[0]);
          } catch (error) {
            dialog('Photo upload', '<p>' + escape(error.message || 'Unsupported image format.') + '</p>');
          } finally {
            upload.disabled = false;
          }
        };
        input.click();
        return;
      }
      const node = event.target.closest('[data-avatar-subject].has-avatar-photo');
      if (!node || node.closest('.brand-account')) return;
      if (node.closest('#messages .msg-room, #messages [data-contact-id], #messages [data-chat-group]')) return;
      if (node.closest('#msgProfile, .user-profile-pill-wrap, .user-profile-pill, .user-profile-popover, [data-mobile-profile-tab]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (node.closest('#msgRoomAvatar, #msgTimeline')) {
        showInfo().catch(() => {});
        return;
      }
      openAvatar(node.dataset.avatarSubject);
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      const node = event.target.closest('[data-avatar-subject].has-avatar-photo');
      if (!node || node.closest('.brand-account') || !['Enter', ' '].includes(event.key)) return;
      if (node.closest('#messages .msg-room, #messages [data-contact-id], #messages [data-chat-group]')) return;
      if (node.closest('#msgProfile, .user-profile-pill-wrap, .user-profile-pill, .user-profile-popover, [data-mobile-profile-tab]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (node.closest('#msgRoomAvatar, #msgTimeline')) showInfo().catch(() => {});
      else openAvatar(node.dataset.avatarSubject);
    },
    true,
  );
  const key = () => room + ':' + kind;
  const draftKey = () => 'english-chat-draft-v1:' + account + ':' + room;
  const state = () => historyCache.get(key());
  const findMessage = (id) =>
    (state()?.rows || []).find((m) => m.id === id) ||
    (historyCache.get(room + ':personal')?.rows || []).find((m) => m.id === id) ||
    (historyCache.get(room + ':learning')?.rows || []).find((m) => m.id === id);
  const bottom = () => timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 60;
  timeline.addEventListener(
    'scroll',
    () => {
      if (bottom()) stickBottom = true;
    },
    { passive: true },
  );
  timeline.addEventListener(
    'wheel',
    (event) => {
      if (event.deltaY < 0) stickBottom = false;
    },
    { passive: true },
  );
  let touchY;
  timeline.addEventListener(
    'touchstart',
    (event) => {
      touchY = event.touches[0]?.clientY;
    },
    { passive: true },
  );
  timeline.addEventListener(
    'touchmove',
    (event) => {
      const y = event.touches[0]?.clientY;
      if (y > touchY) stickBottom = false;
      touchY = y;
    },
    { passive: true },
  );
  timeline.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) stickBottom = false;
  });
  const timelineResize = new ResizeObserver(() => {
    if (stickBottom) timeline.scrollTop = timeline.scrollHeight;
  });
  timelineResize.observe(timeline);
  try {
    window.addEventListener('storage', (e) => {
      if (!e || !e.key || e.key.startsWith('lumiscia-user-status')) {
        paintProfiles();
        if (typeof paintRooms === 'function') paintRooms();
        if (typeof syncOwnPresence === 'function') syncOwnPresence();
        else if (typeof window.syncOwnPresence === 'function') window.syncOwnPresence();
      }
    });
    window.addEventListener('lumiscia:user-status-changed', () => {
      paintProfiles();
      if (typeof paintRooms === 'function') paintRooms();
      if (typeof syncOwnPresence === 'function') syncOwnPresence();
      else if (typeof window.syncOwnPresence === 'function') window.syncOwnPresence();
    });
  } catch {}
  function status(text) {
    el('msgStatus').textContent = text;
    el('msgStatus').hidden = !text;
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      const notice = el('msgStatus');
      if (!notice.hidden && !notice.contains(event.target)) {
        if (event.button === 2) return;
        status('');
      }
    },
    { capture: true, passive: true },
  );
  function savePrefs() {
    try {
      localStorage.setItem('english-chat-settings:' + account, JSON.stringify(prefs));
    } catch {}
  }
  function remember() {
    scheduleInputFit();
    if (!account || !room) return;
    try {
      localStorage.setItem(draftKey(), JSON.stringify({ text: composer.value, format, pending, reply, files }));
    } catch {}
  }
  function scheduleInputFit() {
    if (inputFrame) return;
    inputFrame = requestAnimationFrame(() => {
      inputFrame = 0;
      fitInput();
    });
  }
  function fitInput() {
    if (!active()) return;
    if (el('msgCompose').hidden) {
      section.style.setProperty('--chat-composer-offset', '16px');
      return;
    }
    const rich = composer.parentElement.querySelector('.text-color-rich:not([hidden])'),
      input = rich || composer,
      style = getComputedStyle(composer);
    if (!inputBase)
      inputBase = Math.max(
        58,
        (parseFloat(style.lineHeight) || 24) * 2 +
          (parseFloat(style.paddingTop) || 0) +
          (parseFloat(style.paddingBottom) || 0),
      );
    const form = el('msgCompose'),
      formStyle = getComputedStyle(form),
      fixed = [...chatCenter.children]
        .filter((n) => n !== form && n !== timeline && getComputedStyle(n).position !== 'absolute')
        .reduce((sum, n) => sum + n.getBoundingClientRect().height, 0);
    const overhead =
      el('msgReply').getBoundingClientRect().height +
      el('msgAttachments').getBoundingClientRect().height +
      (el('msgCompose').querySelector('.chat-record-frame:not([hidden])')?.getBoundingClientRect().height || 0) +
      el('msgCompose').querySelector('.chat-compose-tools').getBoundingClientRect().height +
      (parseFloat(formStyle.paddingTop) || 0) +
      (parseFloat(formStyle.paddingBottom) || 0) +
      (parseFloat(formStyle.marginBottom) || 0) +
      10;
    const maximum = Math.min(
        inputBase * 4,
        Math.max(inputBase, chatCenter.clientHeight - fixed - overhead - Math.min(100, chatCenter.clientHeight * 0.2)),
      ),
      wasBottom = stickBottom || bottom(),
      scroll = input.scrollTop;
    input.style.minHeight = inputBase + 'px';
    input.style.maxHeight = maximum + 'px';
    input.style.height = 'auto';
    input.style.height = Math.min(maximum, Math.max(inputBase, input.scrollHeight)) + 'px';
    input.scrollTop = scroll;
    section.style.setProperty(
      '--chat-composer-offset',
      Math.ceil(form.getBoundingClientRect().height + (parseFloat(formStyle.marginBottom) || 0) + 12) + 'px',
    );
    if (wasBottom) timeline.scrollTop = timeline.scrollHeight;
  }
  function focusComposer() {
    const rich = composer.parentElement.querySelector('.text-color-rich:not([hidden])');
    (rich || composer).focus();
  }
  window.TextColors?.mount(composer, {
    fullColorPicker: true,
    onChange: (value) => {
      format = value;
      remember();
    },
  });
  const colorTools = composer.parentElement.querySelector('.text-color-tools');
  if (colorTools) el('msgStickers').after(colorTools);
  function loadDraft() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(draftKey()) || '{}');
    } catch {}
    composer.value = saved.text || '';
    format = saved.format || null;
    pending = saved.pending || null;
    reply = saved.reply || null;
    files = saved.files || [];
    window.TextColors?.sync(composer, format);
    paintDraft();
  }
  function paintDraft() {
    if (pending && pending.quote === undefined) pending.quote = null;
    el('msgReply').hidden = !reply;
    el('msgReply').innerHTML = reply
      ? '<span>' +
        escape(reply.sender) +
        ': ' +
        escape(reply.text?.slice(0, 160)) +
        '</span><button type="button" class="chat-icon" data-msg-cancel-reply title="Cancel reply" aria-label="Cancel reply">' +
        icon('x') +
        '</button>'
      : '';
    el('msgAttachments').replaceChildren();
    paintUploads();
    if (typeof syncMiniAttachments === 'function') syncMiniAttachments();
    scheduleInputFit();
    icons();
  }
  function request(action, body = {}) {
    if (!ready || socket?.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error('Chat is reconnecting. Your draft is saved.'));
    const requestId = crypto.randomUUID(),
      gen = generation;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        requests.delete(requestId);
        reject(new Error('No acknowledgement yet. Retry safely.'));
      }, 20000);
      requests.set(requestId, { resolve, reject, timer, gen });
      socket.send(JSON.stringify({ requestId, action, body }));
    });
  }
  function syncOwnPresence() {
    if (!ready || socket?.readyState !== WebSocket.OPEN) return;
    let st = '';
    if (typeof getUserStatus === 'function') st = getUserStatus();
    else if (typeof window.getUserStatus === 'function') st = window.getUserStatus();
    if (!st) {
      try { st = localStorage.getItem('lumiscia-user-status') || ''; } catch {}
    }
    if (!st) st = 'online';
    request('presence', { status: st }).catch(() => {});
  }
  window.syncOwnPresence = syncOwnPresence;
  function chatSnapshotRooms(current, incoming) {
    const kept = new Map((current || []).map((row) => [row.id, row]));
    return (incoming || []).map((row) => {
      const old = kept.get(row.id);
      if (old && (old.revision || 0) > (row.revision || 0)) return old;
      return row;
    });
  }
  function chatReconnectPlan(count, event = {}) {
    if (event.force || event.opened) return { count: 0, delay: 0, stop: false, signOut: false };
    if (event.code === 1000 || event.code === 4003)
      return { count, delay: 0, stop: true, signOut: event.code === 4003 };
    if (count >= 8) return { count, delay: 0, stop: true, signOut: false };
    return { count: count + 1, delay: Math.min(30000, 700 * 2 ** count), stop: false, signOut: false };
  }
  let pingTimer = 0;
  function stopPing() {
    clearInterval(pingTimer);
    pingTimer = 0;
  }
  function startPing() {
    stopPing();
    pingTimer = setInterval(() => {
      if (ready && socket?.readyState === WebSocket.OPEN) request('ping').catch(() => {});
    }, 30000);
  }
  function disconnect() {
    clearTimeout(reconnectTimer);
    stopPing();
    ready = false;
    const old = socket;
    socket = null;
    old?.close();
    for (const p of requests.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Connection interrupted. Your draft is saved.'));
    }
    requests.clear();
  }
  function connect(force = false) {
    if (!signedIn() || (!force && socket) || !account) return;
    if (force && socket) {
      try { socket.close(); } catch {}
      socket = null;
    }
    if (force) reconnectCount = chatReconnectPlan(reconnectCount, { force: true }).count;
    clearTimeout(reconnectTimer);
    const gen = generation;
    status('Connecting...');
    const ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/messages/socket?after=' + seq,
    );
    socket = ws;
    void readChatCache().then((cached) => {
      if (gen !== generation || socket !== ws || ready) return;
      if (applyChatCache(cached)) {
        paintRooms();
        badge();
      }
    });
    ws.onmessage = (event) => {
      if (socket !== ws || gen !== generation) return;
      let value;
      try {
        value = JSON.parse(event.data);
      } catch {
        return;
      }
      if (value.type === 'response') {
        const p = requests.get(value.requestId);
        if (!p) return;
        clearTimeout(p.timer);
        requests.delete(value.requestId);
        if (value.error) p.reject(new Error(value.error));
        else p.resolve(value.result);
      } else if (value.type === 'snapshot') {
        profileRequested.clear();
        Object.assign(profileViews, value.data.profiles || {});
        if (value.data.profile) {
          profileViews[value.data.profile.id] = {
            ...profileViews[value.data.profile.id],
            ...value.data.profile,
          };
          if (!account || String(account) !== String(value.data.profile.id)) {
            account = String(value.data.profile.id);
          }
        }
        const reconnect = ready;
        value.data.rooms = chatSnapshotRooms(data.rooms, value.data.rooms);
        ready = true;
        reconnectCount = chatReconnectPlan(reconnectCount, { opened: true }).count;
        startPing();
        data = value.data;
        if ((data.catalogVersion || 0) !== catalogVersion) {
          catalogVersion = data.catalogVersion || 0;
          scheduleExamRefresh();
        }
        seq = Math.max(seq, data.seq || 0);
        status('');
        void writeChatCache(data);
        paintRooms();
        paintProfiles();
        badge();
        syncOwnPresence();
        const windowRoom = new URL(location.href).searchParams.get('chatWindow');
        if (!reconnect && windowRoom && data.rooms.some((r) => r.id === windowRoom)) {
          window.enquizVisit('messages');
          section.classList.add('chat-detached');
          panel('left', false);
          openRoom(windowRoom).catch((error) => status(error.message));
        }
        if (room && !data.rooms.some((row) => row.id === room)) {
          room = '';
          timeline.replaceChildren();
          paintRooms();
        }
        if ((active() || miniActive()) && room) {
          if (reconnect || state()?.loaded) history({ refresh: true }).catch((error) => status(error.message));
          else history().catch((error) => status(error.message));
        } else if ((active() || miniActive()) && !room) {
          let saved;
          try {
            saved = sessionStorage.getItem('enquiz-chat-room:' + account);
          } catch {}
          if (data.rooms.some((row) => row.id === saved)) openRoom(saved).catch((error) => status(error.message));
        }
        acknowledgeSnapshot();
        flushUnacked();
      } else if (value.type === 'event') {
        seq = Math.max(seq, value.seq || 0);
        receive(value.event);
      }
    };
    ws.onclose = (event) => {
      if (socket !== ws || gen !== generation) return;
      disconnect();
      const plan = chatReconnectPlan(reconnectCount, { code: event.code });
      reconnectCount = plan.count;
      if (plan.signOut && current() && typeof leaveAccount === 'function') void leaveAccount({ signedOut: true });
      if (event.code !== 1000 && event.code !== 4003) void window.DatabaseContext?.check?.();
      if (plan.stop) {
        if (!plan.signOut && event.code !== 1000) status('Chat unavailable. Click Chats to reconnect.');
        return;
      }
      if (!signedIn()) return;
      if (event.code === 4001 || event.code === 4002) {
        status('Chat permissions updated. Reconnecting...');
      } else {
        status('Connection interrupted. Reconnecting...');
      }
      reconnectTimer = setTimeout(connect, plan.delay + Math.random() * 300);
    };
    ws.onerror = () => {
      if (socket === ws) status('Unable to connect. Your draft is saved.');
    };
  }
  function chatUnreadMerge(previous, incoming, revision, nextRevision, isCurrentRoom = false) {
    const base = { personal: previous?.personal || 0, learning: previous?.learning || 0 };
    if (isCurrentRoom && typeof kind === 'string' && kind) base[kind] = 0;
    if (!incoming) return base;
    if ((revision || 0) > (nextRevision || 0)) return base;
    if ((revision || 0) < (nextRevision || 0)) {
      const res = { personal: incoming.personal || 0, learning: incoming.learning || 0 };
      if (isCurrentRoom && typeof kind === 'string' && kind) res[kind] = 0;
      return res;
    }
    return {
      personal: isCurrentRoom && kind === 'personal' ? 0 : Math.min(base.personal, incoming.personal || 0),
      learning: isCurrentRoom && kind === 'learning' ? 0 : Math.min(base.learning, incoming.learning || 0),
    };
  }
  function upsertRoom(row) {
    if (!row) return;
    const old = data.rooms.find((r) => r.id === row.id);
    if (old && (old.revision || 0) > (row.revision || 0)) return;
    const isCurrent = Boolean(row.id && row.id === room && (active() || miniActive()));
    if (old) {
      const unread = chatUnreadMerge(old.unread, row.unread, old.revision, row.revision, isCurrent);
      Object.assign(old, row);
      old.unread = unread;
    } else data.rooms.push(row);
    if (isCurrent) {
      const activeItem = old || row;
      if (activeItem.unread && kind) {
        activeItem.unread[kind] = 0;
      }
    }
  }
  function badge() {
    const unread = { personal: 0, learning: 0 };
    for (const r of data.rooms)
      if (!r.archived && !r.access?.blockedByMe)
        for (const c of ['personal', 'learning']) unread[c] += r.unread?.[c] || 0;
    data.unread = unread;
    data.total = unread.personal + unread.learning;
    try { window.__chatUnreadTotal = data.total; } catch (e) {}
    if (typeof paintHomeStats === 'function') try { paintHomeStats(); } catch (e) {}
    document.querySelectorAll('[data-exam-unread]').forEach((node) => node.remove());
    document.querySelectorAll('.side-foot [data-jump="account"], .shell-settings [data-jump="account"], .mobile-tools [data-jump="account"]').forEach((button) => {
      button.textContent = 'My account' + (data.total ? ' \u00b7 ' + data.total : '');
    });
    document.querySelectorAll('.side-foot [data-msg-open], .shell-settings [data-msg-open], .mobile-tools [data-msg-open], #homeUnreadTile').forEach((button) => {
      if (button.id === 'homeUnreadTile') return;
      const label = button.childElementCount ? null : 'Messages';
      if (label) button.textContent = 'Messages' + (data.total ? ' \u00b7 ' + data.total : '');
    });
    document.querySelectorAll('.side nav [data-msg-open], .tabbar [data-msg-open]').forEach((button) => {
      const base = 'Messages';
      const text = Array.from(button.childNodes).reverse().find((n) => n.nodeType === 3);
      if (text) text.textContent = base + (data.total ? ' · ' + data.total : '');
      else button.append(document.createTextNode(base + (data.total ? ' · ' + data.total : '')));
    });
    section.querySelectorAll('[data-msg-category]').forEach((button) => {
      const c = button.dataset.msgCategory;
      button.textContent = (c === 'learning' ? 'Study alerts' : 'Personal') + (unread[c] ? ' \u00b7 ' + unread[c] : '');
      button.classList.toggle('on', listMode === 'chats' && c === kind);
      button.setAttribute('aria-selected', String(listMode === 'chats' && c === kind));
    });
    el('msgContactsTab').classList.toggle('on', listMode === 'contacts');
    el('msgContactsTab').setAttribute('aria-selected', String(listMode === 'contacts'));
  }
  function chatRequestWait(access, actor) {
    if (!access || access.protected || access.blocked || access.state !== 'pending') return '';
    if (String(access.requestedBy) !== String(actor)) return '';
    return 'Wait for this person to accept your message request.';
  }
  function paintRooms() {
    scheduleProfiles();
    const query = el('msgRoomSearch').value.trim().toLocaleLowerCase(),
      folder = (data.folders || []).find((f) => f.id === chatListView),
      blocked = new Set(data.rooms.filter((r) => r.access?.blockedByMe).map((r) => r.peerId)),
      filed = new Set((data.folders || []).flatMap((f) => f.roomIds));
    const rows = data.rooms
      .filter(
        (r) =>
          !r.access?.blockedByMe &&
          (chatListView === 'archive' ? r.archived : !r.archived) &&
          (folder
            ? folder.roomIds.includes(r.id)
            : chatListView === 'archive' ||
              (kind === 'personal'
                ? !r.personalHidden &&
                  !filed.has(r.id) &&
                  (r.kind === 'direct' || isGroupChat(r)) &&
                  (r.hadPersonal || r.has?.personal)
                : r.has?.learning)) &&
          (!unreadOnly || r.unread?.[kind]) &&
          (!query ||
            (roomTitle(r) + ' ' + (profileViews[r.peerId]?.username || '') + ' ' + (r.lastMessage?.text || ''))
              .toLocaleLowerCase()
              .includes(query)),
      )
      .sort((a, b) =>
        a.pinOrder && b.pinOrder
          ? a.pinOrder - b.pinOrder
          : a.pinOrder
            ? -1
            : b.pinOrder
              ? 1
              : (b.lastMessage?.createdMs || 0) - (a.lastMessage?.createdMs || 0),
      );
    let html = rows.length
      ? rows
          .map(
            (r) =>
              '<button type="button" class="msg-room' +
              (r.id === room ? ' on' : '') +
              '" data-msg-room="' +
              escape(r.id) +
              '">' +
              avatar(r.title, isGroupChat(r), isGroupChat(r) ? r.id : r.peerId) +
              '<span class="chat-room-copy"><span class="chat-room-top"><b>' +
              escape(roomTitle(r)) +
              '</b><time>' +
              (r.lastMessage ? escape(roomTime(r.lastMessage.createdMs)) : '') +
              '</time></span><span class="chat-room-preview">' +
              (r.pinOrder
                ? '<span class="chat-room-pin" title="Pinned conversation" aria-label="Pinned conversation">' +
                  icon('pin') +
                  '</span>'
                : '') +
              (r.id !== room && r.unread?.[kind] ? '<span class="chat-counter">' + r.unread[kind] + '</span>' : '') +
              escape(roomPreview(r.lastMessage?.text || (isGroupChat(r) ? 'Group chat' : 'Private conversation'))) +
              '</span></span></button>',
          )
          .join('')
      : '<div class="chat-empty">No conversations here yet.</div>';
    if (listMode === 'contacts') {
      if (contactGroupView) {
        const members = (contactGroupView.members || []).filter(
          (m) =>
            String(m.id) !== String(account) &&
            (!query ||
              (m.name + ' ' + (m.role || '') + ' ' + (profileViews[m.id]?.username || ''))
                .toLocaleLowerCase()
                .includes(query)),
        );
        html =
          '<button type="button" class="chat-contact" data-contact-group-back>' +
          icon('arrow-left') +
          '<span>Back</span></button>' +
          '<button type="button" class="chat-contact" data-contact-group-open="' +
          escape(String(contactGroupView.groupId)) +
          '">' +
          icon('message-circle') +
          '<span>Open group chat</span></button>' +
          '<h3 class="chat-list-heading">' +
          escape(contactGroupView.title || 'Members') +
          '</h3>' +
          (members.length
            ? members
                .map(
                  (m) =>
                    '<button type="button" class="chat-contact" data-contact-id="' +
                    escape(m.id) +
                    '">' +
                    avatar(m.name, false, m.id) +
                    '<span><strong>' +
                    escape(m.name) +
                    '</strong><small>' +
                    escape(profileViews[m.id]?.username || m.role || 'Member') +
                    '</small></span></button>',
                )
                .join('')
            : '<div class="chat-empty">No members found.</div>');
      } else {
        const contactMap = new Map();
        for (const c of data.contacts) {
          contactMap.set(String(c.id), { ...c, role: c.role || 'Contact' });
        }
        for (const r of data.rooms) {
          if (r.kind === 'direct' && r.peerId) {
            const sid = String(r.peerId);
            const existing = contactMap.get(sid);
            contactMap.set(sid, {
              id: r.peerId,
              name: existing?.name || r.title,
              role: existing?.role || r.peerRole || 'Contact',
              ...existing,
            });
          }
        }
        const contacts = [...contactMap.values()]
          .filter(
            (p) =>
              !blocked.has(p.id) &&
              !data.rooms.some((r) => String(r.peerId) === String(p.id) && r.archived) &&
              (!query ||
                (p.name + ' ' + p.role + ' ' + (p.login || '') + ' ' + (p.email || '') + ' ' + (p.searchQuery || '') + ' ' + (profileViews[p.id]?.username || '')).toLocaleLowerCase().includes(query)),
          )
          .sort((a, b) => a.name.localeCompare(b.name));
        const groupMap = new Map();
        for (const g of data.groups) {
          groupMap.set(String(g.id), g);
        }
        const classGroups = [...groupMap.values()]
          .filter(
            (g) =>
              !data.rooms.some((r) => String(r.id) === 'group:' + String(g.id) && r.archived) &&
              (!query || g.title.toLocaleLowerCase().includes(query)),
          )
          .sort((a, b) => a.title.localeCompare(b.title));
        const circleGroups = data.rooms
          .filter(
            (r) =>
              r.kind === 'circle' &&
              !r.archived &&
              !r.access?.blockedByMe &&
              (!query || (r.title || '').toLocaleLowerCase().includes(query)),
          )
          .sort((a, b) => a.title.localeCompare(b.title));
        html =
          '<h3 class="chat-list-heading">Groups</h3>' +
          '<button type="button" class="chat-contact" data-create-group>' +
          icon('users-round') +
          '<span><strong>Create group</strong><small>Name, members and limits</small></span></button>' +
          classGroups
            .map(
              (g) =>
                '<button type="button" class="chat-contact" data-chat-group="' +
                g.id +
                '">' +
                avatar(g.title, true, 'group:' + g.id) +
                '<span><strong>' +
                escape(g.title) +
                '</strong><small>Class group</small></span></button>',
            )
            .join('') +
          circleGroups
            .map(
              (r) =>
                '<button type="button" class="chat-contact" data-chat-circle="' +
                escape(r.id) +
                '">' +
                avatar(r.title, true, r.id) +
                '<span><strong>' +
                escape(r.title) +
                '</strong><small>Group chat</small></span></button>',
            )
            .join('') +
          '<h3 class="chat-list-heading">People</h3>' +
          contacts
            .map(
              (p) =>
                '<button type="button" class="chat-contact" data-contact-id="' +
                escape(p.id) +
                '">' +
                avatar(p.name, false, p.id) +
                '<span><strong>' +
                escape(roomTitle({ title: p.name, kind: 'direct', peerRole: p.role })) +
                '</strong><small>' +
                escape(profileViews[p.id]?.username || p.role) +
                '</small></span></button>',
            )
            .join('');
      }
    }
    if (listMode === 'chats' && !chatListView && kind === 'personal') {
      const folders = (data.folders || [])
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f) => {
          const unread = folderUnread(f);
          return (
            '<button type="button" class="chat-contact" data-chat-folder="' +
            escape(f.id) +
            '">' +
            icon('folder') +
            '<span>' +
            escape(f.name) +
            (unread ? ' · ' + unread : '') +
            '</span></button>'
          );
        })
        .join('');
      html = folders + html;
      if (data.rooms.some((r) => r.archived && !r.access?.blockedByMe))
        html =
          '<button type="button" class="chat-contact" data-chat-archive>' +
          icon('archive') +
          '<span>Archived</span></button>' +
          html;
    }
    if (chatListView)
      html =
        '<button type="button" class="chat-contact" data-chat-list-back>' +
        icon('arrow-left') +
        '<span>Back</span></button>' +
        html;
    el('msgListTitle').textContent = listMode === 'contacts' ? 'Contacts' : 'Chats';
    el('msgRoomSearch').placeholder = listMode === 'contacts' ? 'Name, full email or login' : 'Chats, contacts';
    el('msgUnread').hidden = listMode === 'contacts';
    el('msgChats').classList.toggle('selected', listMode === 'chats');
    el('msgContacts').classList.toggle('selected', listMode === 'contacts');
    if (el('msgRooms').dataset.renderedHtml !== html) {
      el('msgRooms').innerHTML = html;
      el('msgRooms').dataset.renderedHtml = html;
    }
    if (chatListView) el('msgListTitle').textContent = chatListView === 'archive' ? 'Archive' : folder?.name || 'Chats';
    if (listMode === 'contacts' && contactGroupView)
      el('msgListTitle').textContent = contactGroupView.title || 'Members';
    el('msgRooms')
      .querySelectorAll('[data-msg-room]')
      .forEach((node) => {
        const row = data.rooms.find((r) => r.id === node.dataset.msgRoom);
        if (!row) return;
        node.setAttribute('aria-label', roomTitle(row));
        node.title = roomTitle(row);
        if (row.pinOrder) {
          node.draggable = true;
          node.dataset.pinOrder = String(row.pinOrder);
          node.title += ' · Pinned conversation';
        }
      });
    el('msgRooms')
      .querySelectorAll('[data-chat-folder],[data-chat-archive]')
      .forEach((node) => {
        node.title = node.textContent.trim();
        node.setAttribute('aria-label', node.title);
      });
    const selected = data.rooms.find((r) => r.id === room);
    el('msgRoomTitle').textContent = selected ? roomTitle(selected) : 'Messages';
    if (selected) {
      if (isGroupChat(selected)) {
        delete el('msgRoomSubtitle').dataset.presenceSubject;
        el('msgRoomSubtitle').textContent = selected.members + ' members';
      } else {
        const sid = selected.peerId;
        const cid = Number.isFinite(Number(sid)) && String(sid).trim() !== '' ? String(Number(sid)) : sid;
        const peer = profileViews[sid] || (cid !== sid ? profileViews[cid] : null);
        const presence = typeof getSubjectPresence === 'function' ? getSubjectPresence(sid, peer) : null;
        el('msgRoomSubtitle').dataset.presenceSubject = sid;
        el('msgRoomSubtitle').textContent = presence?.label || (peer ? (peer.online ? 'Online' : 'Offline') : 'Online');
      }
    } else {
      delete el('msgRoomSubtitle').dataset.presenceSubject;
      el('msgRoomSubtitle').textContent = 'Choose a conversation';
    }
    if (listMode === 'contacts') el('msgRoomSearch').placeholder = 'Name, email, login or @username';
    const face = el('msgRoomAvatar'),
      subject = selected ? (isGroupChat(selected) ? selected.id : selected.peerId) : '',
      name = selected?.title || 'Messages';
    if (selected && (face.dataset.avatarSubject !== subject || face.dataset.avatarName !== name)) {
      face.innerHTML = isGroupChat(selected) ? icon('users-round') : escape(initials(name));
      face.dataset.avatarSubject = subject;
      face.dataset.avatarName = name;
      delete face.dataset.avatarState;
    } else if (!selected && !room && (face.dataset.avatarSubject || face.dataset.avatarName !== name)) {
      face.innerHTML = icon('users-round');
      face.dataset.avatarSubject = '';
      face.dataset.avatarName = 'Messages';
      delete face.dataset.avatarState;
    }
    const requestWait = chatRequestWait(selected?.access, account);
    el('msgCompose').hidden = !selected || (selected.access?.canSend === false && !requestWait) || (kind === 'learning' && !reviewer());
    el('msgText').placeholder = requestWait || 'Enter message';
    el('msgSearch').disabled = !selected;
    el('msgInfo').disabled = !selected;
    el('msgRoomInfo').disabled = !selected;
    const access = selected?.access;
    el('msgAccess').hidden = !access || access.protected || (access.state === 'accepted' && !access.blocked);
    el('msgAccess').innerHTML = !access
      ? ''
      : access.blocked
        ? access.blockedByMe
          ? 'You blocked this person. <button type="button" data-relation="unblock">Unblock</button>'
          : 'This conversation is blocked.'
        : access.canAccept
          ? 'Message request <button type="button" data-relation="accept">Accept</button><button type="button" data-relation="reject">Decline</button><button type="button" data-relation="block">Block</button>'
          : access.state === 'pending'
            ? 'Waiting for this person to accept your message request.'
            : access.state === 'rejected'
              ? 'The message request was declined.'
              : 'Your first message will be sent as a request. Wait for acceptance before sending more.';
    const pins = selected?.pins?.length ? selected.pins : selected?.pinned ? [selected.pinned] : [];
    const pinned = pins.length ? pins[pins.length - 1] : null;
    if (pinCycleRoom !== room) {
      pinCycleRoom = room;
      pinCycleIndex = pins.length;
    }
    el('msgPinned').hidden = !pinned;
    el('msgPinned').innerHTML = pinned ? icon('pin') + ' ' + escape(pinned.text || 'Attachment') : '';
    scheduleInputFit();
    icons();
  }
  function panel(which, show) {
    if (which === 'left') {
      prefs.left = show;
      el('msgRooms').closest('.chat-list').hidden = !show;
      el('msgListBack').hidden = show;
      if (show && innerWidth <= 700) panel('right', false);
    } else {
      prefs.right = show;
      el('msgRight').hidden = !show;
      if (show && innerWidth <= 700) panel('left', false);
      const isSearchActive = !!show && rightMode === 'search';
      el('msgSearch')?.classList.toggle('is-active', isSearchActive);
      el('msgSearch')?.setAttribute('aria-pressed', String(isSearchActive));
    }
    savePrefs();
    fitPanels();
  }
  function fitPanels() {
    const narrow = innerWidth <= 700,
      left = section.querySelector('.chat-list'),
      right = el('msgRight'),
      rail = section.querySelector('.chat-rail').getBoundingClientRect().width,
      budget = Math.max(240, section.querySelector('.chat-shell').clientWidth - rail - 360);
    let lw = Math.min(
        prefs.leftWidth || (innerWidth > 1380 ? 400 : innerWidth > 1050 ? 320 : 300),
        Math.max(80, budget),
      ),
      rw = Math.min(
        prefs.rightWidth || (innerWidth > 1380 ? 400 : innerWidth > 1050 ? 320 : 360),
        Math.max(240, budget),
      );
    if (innerWidth > 1050 && !left.hidden && !right.hidden && lw + rw > budget) {
      const ratio = budget / (lw + rw);
      lw = Math.max(240, Math.floor(lw * ratio));
      rw = Math.max(240, budget - lw);
    }
    left.classList.toggle('is-compact', !narrow && lw < 180);
    left.style.width = narrow ? '' : lw + 'px';
    left.style.flexBasis = narrow ? '' : lw + 'px';
    right.style.width = narrow ? '' : rw + 'px';
    right.style.flexBasis = narrow ? '' : rw + 'px';
    for (const [id, node, width] of [
      ['msgResizeLeft', left, lw],
      ['msgResizeRight', right, rw],
    ]) {
      const handle = el(id);
      handle.hidden = narrow || node.hidden || (id === 'msgResizeRight' && innerWidth <= 1050);
      handle.setAttribute('aria-valuemin', id === 'msgResizeLeft' ? '80' : '240');
      handle.setAttribute('aria-valuemax', String(Math.max(240, budget)));
      handle.setAttribute('aria-valuenow', String(Math.round(width)));
    }
    scheduleInputFit();
  }
  for (const [id, name, side] of [
    ['msgResizeLeft', 'leftWidth', 1],
    ['msgResizeRight', 'rightWidth', -1],
  ]) {
    const handle = el(id);
    let drag;
    handle.onpointerdown = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      drag = {
        x: event.clientX,
        width:
          side === 1
            ? section.querySelector('.chat-list').getBoundingClientRect().width
            : el('msgRight').getBoundingClientRect().width,
      };
      handle.setPointerCapture(event.pointerId);
      section.classList.add('is-resizing');
    };
    handle.onpointermove = (event) => {
      if (!drag) return;
      prefs[name] = Math.max(
        id === 'msgResizeLeft' ? 80 : 240,
        Math.min(640, drag.width + side * (event.clientX - drag.x)),
      );
      fitPanels();
    };
    const end = () => {
      if (!drag) return;
      drag = null;
      section.classList.remove('is-resizing');
      savePrefs();
    };
    handle.onpointerup = end;
    handle.onpointercancel = end;
    handle.onlostpointercapture = end;
    handle.onkeydown = (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const min = id === 'msgResizeLeft' ? 80 : 240;
      prefs[name] =
        event.key === 'Home'
          ? min
          : event.key === 'End'
            ? 640
            : Math.max(
                min,
                Math.min(
                  640,
                  Number(handle.getAttribute('aria-valuenow')) +
                    (event.key === 'ArrowRight' ? 1 : -1) * side * (event.shiftKey ? 40 : 10),
                ),
              );
      fitPanels();
      savePrefs();
    };
  }
  let lastAlert = 0;
  const alertSeen = new Set();
  function unlockAlertAudio(event) {
    if (!event.isTrusted || !current()) return;
    window.NotificationSounds?.unlock().catch(() => {});
  }
  document.addEventListener('pointerdown', unlockAlertAudio, { passive: true });
  document.addEventListener('keydown', unlockAlertAudio, { passive: true });
  function messageSound(event, isNew) {
    const id = event.room.id + ':' + event.message.id;
    if (alertSeen.has(id)) return;
    alertSeen.add(id);
    if (alertSeen.size > 500) alertSeen.delete(alertSeen.values().next().value);
    let userStatus = typeof getUserStatus === 'function' ? getUserStatus() : (typeof window.getUserStatus === 'function' ? window.getUserStatus() : null);
    if (!userStatus) {
      try { userStatus = localStorage.getItem('lumiscia-user-status'); } catch {}
    }
    if (userStatus === 'in_class' && event.message?.category !== 'learning') return;
    if (userStatus === 'away' && event.message?.category !== 'learning') return;
    if (
      !isNew ||
      mutedChat(event.room) ||
      String(event.message.senderId) === String(account) ||
      !current() ||
      Date.now() - lastAlert < 400
    )
      return;
    try {
      const key = 'english-chat-alert:' + account + ':' + event.room.id + ':' + event.message.id;
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, String(Date.now()));
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const old = localStorage.key(i);
        if (old?.startsWith('english-chat-alert:') && Number(localStorage.getItem(old)) < Date.now() - 86400000)
          localStorage.removeItem(old);
      }
    } catch {}
    lastAlert = Date.now();
    try {
      const sounds = window.NotificationSounds;
      if (sounds?.playFor) sounds.playFor(event.room.sound).catch(() => {});
      else sounds?.play();
    } catch {}
  }
  window.messageSound = messageSound;
  function receive(event) {
    if (event.profile) {
      const prev = profileViews[event.profile.id];
      const changed = (prev?.username || '') !== (event.profile.username || '') ||
                      (prev?.status || '') !== (event.profile.status || '') ||
                      (prev?.online !== event.profile.online);
      profileViews[event.profile.id] = { ...prev, ...event.profile };
      if (changed) paintRooms();
      paintProfiles();
      scheduleProfiles();
      return;
    }
    if (event.catalogVersion && event.catalogVersion > catalogVersion) {
      catalogVersion = event.catalogVersion;
      scheduleExamRefresh();
    } else if (event.type === 'message' && event.message?.category === 'learning' && event.message.examId)
      scheduleExamRefresh();
    if (event.removeRoom) {
      data.rooms = data.rooms.filter((r) => r.id !== event.removeRoom);
      for (const cache of historyCache.keys()) if (cache.startsWith(event.removeRoom + ':')) historyCache.delete(cache);
      if (room === event.removeRoom) {
        cancelUploads();
        room = '';
        timeline.replaceChildren();
        el('msgCompose').hidden = true;
      }
    }
    upsertRoom(event.room);
    if (event.cleared && event.room) {
      const key = event.room.id + ':' + event.cleared.category;
      historyCache.delete(key);
      cursors.delete(key);
      if (room === event.room.id && kind === event.cleared.category) {
        reply = null;
        pending = null;
        paintDraft();
        history().catch((error) => status(error.message));
      }
    }
    if (event.message && event.room) {
      const cacheKey = event.room.id + ':' + event.message.category,
        cache = historyCache.get(cacheKey);
      if (event.type === 'message')
        messageSound(event, !cache?.rows.some((message) => message.id === event.message.id));
      if (cache?.loaded) {
        const existing = cache.rows.find((m) => m.id === event.message.id);
        if (existing) Object.assign(existing, event.message);
        else cache.rows.push(event.message);
        cache.rows.sort((a, b) => a.id - b.id);
      }
      if ((active() || miniActive()) && room === event.room.id && kind === event.message.category) {
        const wasBottom = bottom();
        if (cache?.loaded) mergeNode(event.message);
        else history().catch((error) => status(error.message));
        if (wasBottom || isOwnMessage(event.message)) timeline.scrollTop = timeline.scrollHeight;
        else el('msgLatest').hidden = false;
        scheduleRead();
      }
      if (
        rightMode === 'info' &&
        prefs.right &&
        room === event.room.id &&
        active() &&
        (event.message.deleted || event.message.files)
      )
        showInfo(infoTab).catch(() => {});
      if (ready && event.type === 'message') ack('delivered', event.room.id, event.message.category, event.message.id);
      if (
        event.type === 'message' &&
        prefs.notifications !== false &&
        !isOwnMessage(event.message) &&
        !mutedChat(event.room) &&
        document.visibilityState === 'hidden' &&
        window.Notification?.permission === 'granted'
      )
        new Notification(event.room.title, { body: event.message.text.slice(0, 160), tag: event.room.id });
    }
    if (event.receipt && event.room) {
      const c = event.receipt.category;
      const cache = historyCache.get(event.room.id + ':' + c);
      if (cache)
        for (const message of cache.rows)
          if (isOwnMessage(message)) {
            Object.assign(message, chatReceiptMarks(message.id, event.receipt.readers, myAccountId(), isGroupChat(event.room)));
            if ((active() || miniActive()) && room === event.room.id && kind === c) mergeNode(message);
          }
      if (miniActive() && room === event.room.id && kind === c && typeof syncMiniTimeline === 'function') {
        syncMiniTimeline();
      }
    }
    if (event.room && event.type === 'room') {
      membersCache.delete(event.room.id);
      if (rightMode === 'info' && prefs.right && room === event.room.id && active()) showInfo(infoTab).catch(() => {});
    }
    badge();
    paintRooms();
  }
  window.chatReceive = receive;
  function attachment(file) {
    const url = String(file.url || '');
    if (!url.startsWith('/api/messages/file?')) return '';
    const label = escape(file.name),
      href = escape(url),
      attr = ' class="chat-file" data-file-id="' + escape(file.id) + '"';
    if (file.mime.startsWith('image/') || /\.(heic|heif|avif|bmp|tiff?)$/i.test(file.name))
      return (
        '<button type="button"' +
        attr +
        ' data-photo-preview="' +
        href +
        '" aria-label="' +
        label +
        '"><img loading="lazy" src="' +
        href +
        '" alt="' +
        label +
        '"></button>'
      );
    if (file.mime.startsWith('audio/'))
      return (
        '<div class="chat-file chat-audio" data-file-id="' +
        escape(file.id) +
        '"><audio preload="metadata" src="' +
        href +
        '" aria-label="' +
        label +
        '"></audio><button type="button" class="chat-audio-play" data-audio-play aria-label="Play audio">' +
        icon('play') +
        '</button><div class="chat-audio-track"><div class="chat-audio-wave" role="slider" tabindex="0" aria-label="Audio position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
        Array.from({ length: 40 }, () => '<span></span>').join('') +
        '</div><small class="chat-audio-duration">0:00</small></div></div>'
      );
    if (file.mime.startsWith('video/') && /^video-\d+\.(webm|mp4)$/i.test(file.name))
      return (
        '<div class="chat-file chat-round-video" data-file-id="' +
        escape(file.id) +
        '"><video autoplay muted loop playsinline preload="metadata" src="' +
        href +
        '" aria-label="' +
        label +
        '"></video><button type="button" class="chat-round-sound" data-round-sound aria-label="Enable sound" title="Enable sound" aria-pressed="false">' +
        icon('volume-x') +
        '</button></div>'
      );
    if (file.mime.startsWith('video/'))
      return (
        '<div' +
        attr +
        '><video controls playsinline preload="none" src="' +
        href +
        '" aria-label="' +
        label +
        '"></video></div>'
      );
    return (
      '<a' +
      attr +
      ' href="' +
      href +
      '">' +
      icon('file') +
      ' ' +
      label +
      ' (' +
      Math.ceil(file.size / 1024) +
      ' KB)</a>'
    );
  }
  function previewText(value, max = 320) {
    return new DOMParser()
      .parseFromString('<body>' + String(value || '').replace(/</g, '&lt;'), 'text/html')
      .body.textContent.replace(/[\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  }
  function decorateLinks(node) {
    const text = node.querySelector('.chat-message-text');
    if (!text) return;
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT),
      nodes = [];
    let part,
      offset = 0;
    while ((part = walker.nextNode())) {
      nodes.push({ node: part, start: offset, end: offset + part.length });
      offset += part.length;
    }
    const source = text.textContent,
      matches = [];
    for (const match of source.matchAll(/\[([^\]\r\n]+)\]\(((?:https?:\/\/|www\.)[^\s\)]+)\)/gu)) {
      const label = match[1];
      const rawUrl = match[2];
      let url;
      try {
        url = new URL(rawUrl.startsWith('www.') ? 'https://' + rawUrl : rawUrl);
      } catch {
        continue;
      }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
      matches.push({ start: match.index, end: match.index + match[0].length, url, label, isMarkdown: true });
    }
    for (const match of source.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>]+/giu)) {
      if (matches.some((m) => match.index >= m.start && match.index < m.end)) continue;
      let label = match[0].replace(/[.,;:!?"']+$/g, '');
      for (const [open, close] of [
        ['(', ')'],
        ['[', ']'],
      ])
        while (label.endsWith(close) && label.split(close).length > label.split(open).length)
          label = label.slice(0, -1);
      let url;
      try {
        url = new URL(label.startsWith('www.') ? 'https://' + label : label);
      } catch {
        continue;
      }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
      matches.push({ start: match.index, end: match.index + label.length, url, isMarkdown: false });
    }
    matches.sort((a, b) => a.start - b.start);
    // DOM ranges preserve text colors even when a URL spans multiple formatting runs.
    for (const match of [...matches].reverse()) {
      const start = nodes.find((n) => n.end > match.start),
        end = nodes.find((n) => n.end >= match.end);
      if (!start || !end) continue;
      const range = document.createRange();
      range.setStart(start.node, match.start - start.start);
      range.setEnd(end.node, match.end - end.start);
      const link = document.createElement('a');
      link.href = match.url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (match.isMarkdown) {
        link.className = 'chat-action-btn';
        range.deleteContents();
        link.textContent = match.label;
        if (/\.(ics|ical|csv|json|xml|pdf|zip)$/i.test(match.url.pathname) || /download/i.test(match.label)) {
          link.setAttribute('download', '');
        }
      } else {
        link.append(range.extractContents());
      }
      range.insertNode(link);
    }
    const gen = generation;
    const previewCandidates = [...new Map(matches.map((m) => [m.url.href, m.url])).values()].filter((url) => {
      if (url.pathname.startsWith('/api/')) return false;
      if (/\.(ics|ical|csv|json|xml|txt)$/i.test(url.pathname)) return false;
      if (url.hostname.includes('calendar.google.com')) return false;
      return true;
    });
    for (const url of previewCandidates.slice(0, 3)) {
      const card = document.createElement('a');
      card.className = 'chat-preview';
      card.href = url.href;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
      card.innerHTML =
        '<span class="chat-preview-copy"><small>' +
        escape(url.hostname) +
        '</small><strong>' +
        escape(url.pathname === '/' ? url.hostname : url.pathname) +
        '</strong></span>';
      text.after(card);
      if (!previewCache.has(url.href))
        previewCache.set(
          url.href,
          domain('/preview', { url: url.href }).catch(() => null),
        );
      previewCache.get(url.href).then((result) => {
        if (!card.isConnected || gen !== generation) return;
        if (!result || (!result.title && !result.description && !result.image)) {
          card.remove();
          return;
        }
        const copy = card.querySelector('.chat-preview-copy');
        copy.querySelector('strong').textContent = previewText(result.title, 200) || url.hostname;
        if (result.description) {
          const description = document.createElement('span');
          description.textContent = previewText(result.description);
          copy.append(description);
        }
        if (/^\/api\/messages\/preview-image\?id=[a-f0-9]{64}$/.test(result.image || '')) {
          const image = document.createElement('img');
          image.alt = '';
          image.loading = 'lazy';
          image.src = result.image;
          image.onerror = () => image.remove();
          card.prepend(image);
        }
      });
    }
  }
  function chatReceiptMarks(messageId, readers, actor, group) {
    const user = typeof signedIn === 'function' ? signedIn() : null;
    const prof = typeof data !== 'undefined' ? data?.profile : null;
    const acc = typeof account !== 'undefined' ? account : '';
    const myId = typeof myAccountId === 'function' ? myAccountId() : '';
    const canonical = (val) => {
      const s = String(val ?? '').trim();
      const n = Number(s);
      return Number.isFinite(n) && s !== '' ? String(n) : s;
    };
    const rawAuthors = [actor, myId, prof?.id, prof?.login, acc, user?.id, user?.login].filter(Boolean);
    const authorIds = new Set([
      ...rawAuthors.map(String),
      ...rawAuthors.map(canonical),
    ].filter(Boolean));
    const peers = (readers || []).filter((r) => !authorIds.has(String(r.id)) && !authorIds.has(canonical(r.id)));
    const memberCount = peers.length;
    const readCount = peers.filter((r) => (r.read || 0) >= messageId).length;
    const deliveredCount = peers.filter((r) => (r.delivered || 0) >= messageId).length;
    const readAll = memberCount > 0 && Math.min(...peers.map((r) => r.read || 0)) >= messageId;
    const deliveredAll = memberCount > 0 && Math.min(...peers.map((r) => r.delivered || 0)) >= messageId;
    if (!group) return { read: readAll, delivered: deliveredAll, readSome: readAll, readCount: readAll ? memberCount : 0, memberCount };
    return { read: readAll, delivered: deliveredCount > 0, readSome: readCount > 0, readCount, memberCount };
  }
  function chatReceiptFace(m) {
    if (m.pending) return { label: 'Sending', title: 'Sending', read: false, some: false, delivered: false, mark: 'clock' };
    if (m.failed) return { label: 'Retry', title: 'Retry', read: false, some: false, delivered: false, mark: 'circle-alert' };
    if (m.read) return { label: 'Read', title: 'Read by everyone', read: true, some: false, delivered: true, mark: 'check-check' };
    if (m.readSome)
      return {
        label: 'Read by ' + (m.readCount || 0) + ' of ' + (m.memberCount || 0),
        title: 'Read by ' + (m.readCount || 0) + ' of ' + (m.memberCount || 0),
        read: false,
        some: true,
        delivered: true,
        mark: 'check-check',
      };
    if (m.delivered) return { label: 'Delivered', title: 'Delivered', read: false, some: false, delivered: true, mark: 'check-check' };
    return { label: 'Sent', title: 'Sent', read: false, some: false, delivered: false, mark: 'check' };
  }
  function messageHTML(m) {
    const own = typeof isOwnMessage === 'function' ? isOwnMessage(m) : (String(m?.senderId) === String(typeof account !== 'undefined' ? account : '')),
      date = new Date(m.createdMs || m.created * 1000),
      face = chatReceiptFace(m);
    return (
      (m.forwarded ? '' : '<header><strong>' + escape(m.sender) + '</strong></header>') +
      (m.forwarded
        ? '<button type="button" class="chat-forwarded" data-msg-original="' +
          m.id +
          '" title="Go to original message">' +
          icon('forward') +
          ' Forwarded from ' +
          escape(m.forwarded.sender || 'Unknown author') +
          '</button>' +
          (m.forwarded.text && m.forwarded.text !== m.text
            ? '<blockquote class="chat-study-reference">' + escape(m.forwarded.text) + '</blockquote>'
            : '')
        : '') +
      (m.replyTo && !m.deleted
        ? '<button type="button" class="msg-quote" data-msg-quote="' +
          m.replyTo +
          '"><b>' +
          escape(m.replySender || 'Original message') +
          '</b>' +
          escape((m.replyText || 'Attachment or unavailable message').slice(0, 240)) +
          '</button>'
        : '') +
      (() => {
        const media = (m.files || []).map(attachment).join('');
        const text =
          '<p class="chat-message-text' +
          (media && m.text?.trim() ? ' chat-media-caption' : '') +
          '">' +
          (window.TextColors ? window.TextColors.html(m.text, m.format) : escape(m.text)) +
          '</p>';
        const photos = (m.files || []).some(
          (f) => String(f.mime || '').startsWith('image/') || /\.(heic|heif|jpe?g|png|gif|webp)$/i.test(f.name || ''),
        );
        return photos && m.text?.trim() ? media + text : text + media;
      })() +
      (m.examId
        ? '<button type="button" class="chat-link" data-msg-exam="' +
          m.examId +
          '"' +
          (m.assignmentActive === false ? ' disabled' : '') +
          '>' +
          (m.assignmentActive === false ? 'Assignment cancelled' : 'Open exam') +
          '</button>'
        : '') +
      ((m.reactions || []).length
        ? '<div class="chat-reactions">' +
          m.reactions
            .map(
              (r) =>
                '<button type="button" data-reaction="' +
                escape(r.emoji) +
                '" data-reaction-id="' +
                m.id +
                '" aria-pressed="' +
                r.mine +
                '">' +
                escape(r.emoji) +
                ' ' +
                r.count +
                '</button>',
            )
            .join('') +
          '</div>'
        : '') +
      ((data.rooms.find((r) => r.id === room)?.pins || []).some((p) => p.id === m.id) ||
      data.rooms.find((r) => r.id === room)?.pinned?.id === m.id
        ? '<button type="button" class="chat-message-pin" data-msg-unpin="' +
          m.id +
          '" title="Pinned" aria-label="Pinned message">' +
          icon('pin') +
          '</button>'
        : '') +
      '<div class="chat-message-foot">' +
      (m.editedMs ? '<span>Edited</span>' : '') +
      '<time datetime="' +
      date.toISOString() +
      '" title="' +
      escape(stamp(date.getTime())) +
      '">' +
      escape(time(date.getTime())) +
      '</time>' +
      (own
        ? '<span class="msg-receipt' +
          (face.read ? ' is-read' : face.some ? ' is-read-some' : face.delivered ? ' is-delivered' : ' is-sent') +
          '" aria-label="' +
          escape(face.label) +
          '" title="' +
          escape(face.title) +
          '">' +
          icon(face.mark) +
          '</span>'
        : '') +
      '</div>'
    );
  }
  const roundVideos = new WeakSet();
  const videoPosters = new Map();
  function saveVideoPoster(id, poster) {
    videoPosters.set(id, poster);
    if (videoPosters.size > 32) videoPosters.delete(videoPosters.keys().next().value);
  }
  function videoFirstFrame(video) {
    try {
      if (!video.videoWidth) return '';
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 240;
      const context = canvas.getContext('2d'),
        side = Math.min(video.videoWidth, video.videoHeight);
      context.drawImage(
        video,
        (video.videoWidth - side) / 2,
        (video.videoHeight - side) / 2,
        side,
        side,
        0,
        0,
        240,
        240,
      );
      return canvas.toDataURL('image/jpeg', 0.8);
    } catch {
      return '';
    }
  }
  const roundVideoObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target;
        if (!video.isConnected) {
          roundVideoObserver.unobserve(video);
          continue;
        }
        if (entry.isIntersecting && active() && document.visibilityState === 'visible') {
          if (!video.ended) video.play().catch(() => {});
        } else video.pause();
      }
    },
    { threshold: 0.2 },
  );
  function watchRoundVideos(root) {
    root.querySelectorAll('.chat-round-video video').forEach((video) => {
      if (roundVideos.has(video)) return;
      roundVideos.add(video);
      video.muted = true;
      video.loop = false;
      video.removeAttribute('loop');
      video.preload = 'auto';
      const id = video.parentElement.dataset.fileId,
        cover = document.createElement('canvas');
      cover.className = 'chat-video-cover';
      cover.width = 240;
      cover.height = 240;
      cover.setAttribute('aria-hidden', 'true');
      video.after(cover);
      const context = cover.getContext('2d');
      if (!context) return;
      const staging = document.createElement('canvas');
      staging.width = 240;
      staging.height = 240;
      const stage = staging.getContext('2d');
      const probe = document.createElement('canvas');
      probe.width = 8;
      probe.height = 8;
      const pixels = probe.getContext('2d', { willReadFrequently: true });
      let painted = false,
        callback = 0,
        firstFrame = false,
        restarting = false,
        knownDuration = 0;
      const duration = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : knownDuration);
      const restart = () => {
        if (video.seeking || restarting || !video.isConnected) return;
        restarting = true;
        video.currentTime = 0;
        video.play().catch(() => {});
      };
      const checkEnd = () => {
        const end = duration();
        if (
          end > 0 &&
          !video.paused &&
          !video.seeking &&
          !restarting &&
          video.currentTime >= end - Math.min(end / 4, 0.08)
        )
          restart();
      };
      const poster = videoPosters.get(id);
      if (poster) {
        video.poster = poster;
        const image = new Image();
        image.onload = () => {
          if (!painted) {
            context.drawImage(image, 0, 0, 240, 240);
            painted = true;
            video.parentElement.classList.add('has-video-frame');
          }
        };
        image.src = poster;
      }
      const draw = () => {
        if (video.readyState < 2 || video.seeking || restarting || !video.videoWidth) return;
        try {
          const side = Math.min(video.videoWidth, video.videoHeight);
          stage.drawImage(
            video,
            (video.videoWidth - side) / 2,
            (video.videoHeight - side) / 2,
            side,
            side,
            0,
            0,
            240,
            240,
          );
          const end = duration();
          if (!end || video.currentTime < 0.15 || video.currentTime > end - 0.15) {
            pixels.drawImage(staging, 0, 0, 8, 8);
            const data = pixels.getImageData(0, 0, 8, 8).data;
            let black = true;
            for (let i = 0; i < data.length; i += 4)
              if (data[i] > 6 || data[i + 1] > 6 || data[i + 2] > 6) {
                black = false;
                break;
              }
            if (black) return;
          }
          context.drawImage(staging, 0, 0);
          painted = true;
          video.parentElement.classList.add('has-video-frame');
          if (!firstFrame) {
            firstFrame = true;
            const frame = videoPosters.get(id) || cover.toDataURL('image/jpeg', 0.8);
            saveVideoPoster(id, frame);
            video.poster = frame;
          }
        } catch {}
      };
      const frame = () => {
        callback = 0;
        if (!video.isConnected) return;
        checkEnd();
        draw();
        if (!video.paused)
          callback = video.requestVideoFrameCallback
            ? video.requestVideoFrameCallback(frame)
            : requestAnimationFrame(frame);
      };
      const resume = () => {
        if (callback) return;
        callback = video.requestVideoFrameCallback
          ? video.requestVideoFrameCallback(frame)
          : requestAnimationFrame(frame);
      };
      const pause = () => {
        if (callback) {
          if (video.requestVideoFrameCallback) video.cancelVideoFrameCallback(callback);
          else cancelAnimationFrame(callback);
          callback = 0;
        }
      };
      video.addEventListener('loadeddata', () => {
        draw();
        if (!video.paused) resume();
      });
      video.addEventListener('playing', resume);
      video.addEventListener('pause', pause);
      video.addEventListener('seeked', () => {
        restarting = false;
        draw();
        if (!video.paused) resume();
      });
      video.addEventListener('timeupdate', checkEnd);
      video.addEventListener('ended', () => {
        if (!knownDuration && Number.isFinite(video.currentTime)) knownDuration = video.currentTime;
        restart();
      });
      roundVideoObserver.observe(video);
    });
  }
  const audioPlayers = new WeakSet();
  const imagePreviews = new Map();
  let heicDecoder;
  function watchImages(root) {
    root.querySelectorAll('.chat-file img:not(.chat-video-cover)').forEach((image) => {
      const link = image.closest('.chat-file'),
        name = image.alt,
        id = link.dataset.fileId;
      let converting = false;
      image.onerror = async () => {
        if (converting) return;
        converting = true;
        try {
          if (!/\.(heic|heif)$/i.test(name)) throw Error('Unsupported image format.');
          let preview = imagePreviews.get(id);
          if (!preview) {
            heicDecoder ||= import('/heic-to-1.6.6.js');
            const decoder = await heicDecoder;
            const response = await fetch(link.dataset.photoPreview || image.src);
            if (!response.ok) throw Error('Image download failed.');
            const blob = await decoder.heicTo({ blob: await response.blob(), type: 'image/jpeg', quality: 0.85 });
            preview = URL.createObjectURL(blob);
            imagePreviews.set(id, preview);
            if (imagePreviews.size > 16) {
              const key = imagePreviews.keys().next().value;
              URL.revokeObjectURL(imagePreviews.get(key));
              imagePreviews.delete(key);
            }
          }
          if (image.isConnected) {
            image.src = preview;
            image.onerror = null;
          }
        } catch {
          if (image.isConnected) {
            image.hidden = true;
            const fallback = document.createElement('span');
            fallback.className = 'chat-media-fallback';
            fallback.textContent = name + ' — Preview unavailable. Download original';
            link.append(fallback);
          }
        }
      };
      if (image.complete && !image.naturalWidth) image.onerror();
    });
    root.querySelectorAll('.chat-file video').forEach((video) => {
      video.onerror = () => {
        if (video.parentElement.querySelector('.chat-media-fallback')) return;
        video.hidden = true;
        const link = document.createElement('a');
        link.className = 'chat-media-fallback';
        link.href = video.src;
        link.textContent = 'Preview unavailable. Download original';
        link.setAttribute('download', '');
        video.parentElement.append(link);
      };
    });
  }
  function watchAudio(root) {
    root.querySelectorAll('.chat-audio').forEach((player) => {
      if (audioPlayers.has(player)) return;
      audioPlayers.add(player);
      const audio = player.querySelector('audio'),
        button = player.querySelector('[data-audio-play]'),
        wave = player.querySelector('.chat-audio-wave'),
        duration = player.querySelector('.chat-audio-duration');
      const clock = (value) => {
        const seconds = Math.floor(Number.isFinite(value) ? value : 0);
        return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      };
      const sync = () => {
        const label = audio.paused ? 'Play audio' : 'Pause audio';
        if (button.getAttribute('aria-label') !== label || !button.firstChild) {
          button.innerHTML = icon(audio.paused ? 'play' : 'pause');
          button.setAttribute('aria-label', label);
          icons();
        }
        duration.textContent = clock(audio.paused && audio.currentTime === 0 ? audio.duration : audio.currentTime);
        const percent =
          Number.isFinite(audio.duration) && audio.duration > 0 ? (audio.currentTime / audio.duration) * 100 : 0;
        wave.setAttribute('aria-valuenow', String(Math.round(percent)));
        wave.querySelectorAll('span').forEach((bar, i) => bar.classList.toggle('played', (i / 40) * 100 < percent));
      };
      let decoded = false;
      const decode = async () => {
        if (decoded) return;
        decoded = true;
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        let context;
        try {
          const response = await fetch(audio.src);
          if (!response.ok) return;
          context = new AudioContext();
          const data = await context.decodeAudioData(await response.arrayBuffer()),
            samples = data.getChannelData(0),
            bars = [...wave.children],
            levels = bars.map((_, i) => {
              const from = Math.floor((i * samples.length) / bars.length),
                to = Math.floor(((i + 1) * samples.length) / bars.length);
              let peak = 0;
              for (let j = from; j < to; j++) peak = Math.max(peak, Math.abs(samples[j]));
              return peak;
            }),
            maximum = Math.max(...levels, 0.001);
          bars.forEach((bar, i) => (bar.style.height = Math.max(3, (levels[i] / maximum) * 24) + 'px'));
        } catch {
        } finally {
          context?.close().catch(() => {});
        }
      };
      button.onclick = () => {
        if (audio.paused) {
          section.querySelectorAll('audio').forEach((other) => {
            if (other !== audio) other.pause();
          });
          audio.play().catch((error) => status(error.message));
        } else audio.pause();
      };
      wave.onclick = (event) => {
        if (Number.isFinite(audio.duration)) {
          const rect = wave.getBoundingClientRect();
          audio.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * audio.duration;
        }
      };
      wave.onkeydown = (event) => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) && Number.isFinite(audio.duration)) {
          event.preventDefault();
          audio.currentTime =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? audio.duration
                : Math.max(0, Math.min(audio.duration, audio.currentTime + (event.key === 'ArrowRight' ? 5 : -5)));
        }
      };
      for (const name of ['loadedmetadata', 'durationchange', 'timeupdate', 'play', 'pause', 'ended'])
        audio.addEventListener(name, sync);
      audio.addEventListener('play', decode, { once: true });
      sync();
    });
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('#messages [data-round-sound]');
    if (!button) return;
    const video = button.parentElement.querySelector('video');
    video.muted = !video.muted;
    button.innerHTML = icon(video.muted ? 'volume-x' : 'volume-2');
    button.title = video.muted ? 'Enable sound' : 'Mute';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(!video.muted));
    icons();
    video.play().catch(() => {});
  });
  document.addEventListener('visibilitychange', () => {
    section.querySelectorAll('.chat-round-video video').forEach((video) => {
      if (document.visibilityState === 'hidden') video.pause();
      else if (active()) {
        const rect = video.getBoundingClientRect();
        if (rect.bottom > 0 && rect.top < innerHeight) video.play().catch(() => {});
      }
    });
  });
  function mergeNode(m, group = true) {
    const own = typeof isOwnMessage === 'function' ? isOwnMessage(m) : (String(m?.senderId) === String(typeof account !== 'undefined' ? account : ''));
    let node =
      timeline.querySelector('[data-msg-id="' + CSS.escape(String(m.id)) + '"]') ||
      (m.clientKey ? timeline.querySelector('[data-client-key="' + CSS.escape(m.clientKey) + '"]') : null);
    const content = JSON.stringify([
      m.id,
      m.text,
      m.format,
      m.files,
      m.forwarded,
      m.replyTo,
      m.replyText,
      m.replySender,
      m.sender,
      m.senderId,
      m.createdMs,
      m.examId,
      m.assignmentActive,
      m.pending,
      m.failed,
      m.deleted,
      m.editedMs,
      m.reactions,
      (data.rooms.find((r) => r.id === room)?.pins || []).some((p) => p.id === m.id) ||
        data.rooms.find((r) => r.id === room)?.pinned?.id === m.id,
    ]);
    if (node?.dataset.content === content) {
      node.classList?.toggle('is-own', own);
      const receipt = node.querySelector('.msg-receipt'),
        face = chatReceiptFace(m);
      if (
        receipt &&
        (receipt.getAttribute('aria-label') !== face.label ||
          receipt.classList.contains('is-read') !== face.read ||
          receipt.classList.contains('is-read-some') !== face.some ||
          receipt.classList.contains('is-delivered') !== Boolean(face.delivered && !face.read && !face.some))
      ) {
        receipt.classList.toggle('is-read', face.read);
        receipt.classList.toggle('is-read-some', face.some);
        receipt.classList.toggle('is-delivered', Boolean(face.delivered && !face.read && !face.some));
        receipt.classList.toggle('is-sent', !face.read && !face.some && !face.delivered && !m.pending && !m.failed);
        receipt.setAttribute('aria-label', face.label);
        receipt.title = face.title;
        receipt.innerHTML = icon(face.mark);
        icons();
      }
      return;
    }
    const html = messageHTML(m);
    if (!node) {
      node = document.createElement('article');
      node.tabIndex = -1;
      timeline.append(node);
      timelineResize.observe(node);
    }
    const existingAvatar = node.querySelector('.msg-sender-avatar');
    if (node.innerHTML !== html) {
      node.innerHTML = html;
      if (existingAvatar) {
        node.insertAdjacentElement('afterbegin', existingAvatar);
      }
    }
    node.className =
      'msg-message' +
      (own ? ' is-own' : '') +
      (m.category === 'learning' ? ' is-learning' : '') +
      (m.deleted ? ' is-deleted' : '') +
      (selection.has(m.id) ? ' is-selected' : '');
    node.dataset.msgId = m.id;
    node.dataset.clientKey = m.clientKey || '';
    node.dataset.content = content;
    node.dataset.day = dateLabel(m.createdMs || m.created * 1000);
    node.dataset.senderId = m.senderId || m.sender_id || '';
    node.dataset.senderName = m.sender || '';
    node.dataset.createdMs = String(m.createdMs || m.created * 1000);
    if (!m.deleted) decorateLinks(node);
    if (group) syncDays();
    icons();
    const emojis = emojiParts(m);
    if (!m.text?.trim() && m.files?.length === 1 && node.querySelector('.chat-round-video'))
      node.classList.add('is-video-message');
    if (!m.text?.trim() && m.files?.length === 1 && node.querySelector('.chat-audio'))
      node.classList.add('is-audio-message');
    watchRoundVideos(node);
    watchAudio(node);
    watchImages(node);
    if (emojis.length) {
      node.classList.add('is-emoji-only', 'emoji-count-' + (emojis.length <= 3 ? emojis.length : 'many'));
      const text = node.querySelector('.chat-message-text');
      text.replaceChildren();
      text.classList.add('emoji-big-wrap');
      emojis.forEach((emoji, i) => {
        const part = document.createElement('span');
        part.className = 'emoji-big appear';
        part.textContent = emoji;
        part.style.animationDelay = Math.min(i * 0.06, 0.6) + 's';
        part.addEventListener('animationend', () => {
          part.classList.remove('appear', 'bounce');
          part.style.animationDelay = '0s';
        });
        part.addEventListener('click', () => {
          part.classList.remove('appear', 'bounce');
          part.style.animationDelay = '0s';
          void part.offsetWidth;
          part.classList.add('bounce');
        });
        text.append(part);
      });
    }
  }
  function sameSenderSeries(previous, message) {
    if (!previous || !message || !message.senderId) return false;
    const pId = String(previous.senderId || '');
    const mId = String(message.senderId || '');
    const pCid = Number.isFinite(Number(pId)) && pId.trim() !== '' ? String(Number(pId)) : pId;
    const mCid = Number.isFinite(Number(mId)) && mId.trim() !== '' ? String(Number(mId)) : mId;
    if (pId !== mId && pCid !== mCid) return false;
    if (previous.deleted || message.deleted) return false;
    if (previous.day !== message.day) return false;
    const prevMs = Number(previous.createdMs), msgMs = Number(message.createdMs);
    const gap = msgMs - prevMs;
    if (!Number.isFinite(gap) || gap < 0 || gap > 60000) return false;
    const d1 = new Date(prevMs), d2 = new Date(msgMs);
    return d1.getMinutes() === d2.getMinutes() && d1.getHours() === d2.getHours() && d1.getDate() === d2.getDate();
  }
  function syncDays() {
    timeline.querySelectorAll('.chat-empty,.msg-day').forEach((n) => n.remove());
    const groupChat = isGroupChat(data.rooms.find(row => row.id === room));
    let day = '', previous = null, addedAvatar = false;
    for (const node of timeline.querySelectorAll('.msg-message')) {
      const message = {...node.dataset, deleted: node.classList.contains('is-deleted')};
      const continuation = sameSenderSeries(previous, message);
      node.classList.toggle('is-series-continuation', continuation);
      node.classList.toggle('is-group-message', groupChat);
      const face = node.querySelector('.msg-sender-avatar');
      const own = node.classList.contains('is-own');
      if (!continuation && !message.deleted && !face) {
        const name = own ? (data?.profile?.name || message.senderName || 'Me') : message.senderName;
        const id = own ? ((typeof myAccountId === 'function' ? myAccountId() : '') || message.senderId) : message.senderId;
        node.insertAdjacentHTML('afterbegin', avatar(name, false, id));
        node.firstElementChild.classList.add('msg-sender-avatar');
        addedAvatar = true;
      } else if ((continuation || message.deleted) && face) face.remove();
      if (node.dataset.day !== day) {
        day = node.dataset.day;
        const heading = document.createElement('p');
        heading.className = 'msg-day';
        heading.textContent = day;
        node.before(heading);
      }
      previous = message;
    }
    if (addedAvatar) scheduleProfiles();
  }
  function paintMessages() {
    timelineResize.disconnect();
    timelineResize.observe(timeline);
    const renderKey = myAccountId() + ':' + key();
    if (timeline.dataset.chatKey !== renderKey) {
      timeline.replaceChildren();
      timeline.dataset.chatKey = renderKey;
    }
    const rows = state()?.rows || [],
      ids = new Set(rows.map((m) => String(m.id)));
    timeline.querySelectorAll('.msg-message').forEach((node) => {
      if (!ids.has(node.dataset.msgId) && !(node.dataset.msgId === 'pending' && pending?.category === kind))
        node.remove();
    });
    let older = el('msgOlder');
    if (!older) {
      older = document.createElement('button');
      older.type = 'button';
      older.id = 'msgOlder';
      older.className = 'chat-link';
      older.textContent = 'Earlier messages';
      older.onclick = () => loadEarlier();
      timeline.prepend(older);
    }
    older.hidden = !state()?.more;
    let previous = older;
    for (const m of rows) {
      mergeNode(m, false);
      const node = [...timeline.querySelectorAll('.msg-message')].find((n) => n.dataset.msgId === String(m.id));
      if (node) {
        let next = previous.nextElementSibling;
        while (next?.classList.contains('msg-day')) next = next.nextElementSibling;
        if (next !== node) previous.after(node);
        timelineResize.observe(node);
        previous = node;
      }
    }
    syncDays();
    paintUploads();
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'chat-empty';
      empty.textContent = 'No messages yet.';
      timeline.append(empty);
    }
    if (pending && pending.category === kind && !rows.some((m) => m.clientKey === pending.clientKey))
      mergeNode({
        ...pending,
        id: 'pending',
        senderId: myAccountId(),
        sender: data.profile?.name || current()?.name || 'Me',
        createdMs: pending.createdMs || Date.now(),
        pending: busy,
        failed: !busy,
      });
  }
  let historyFlight = 0;
  function chatEarlierRequest(scrollTop, rows, more, pending) {
    if (pending || more !== true || !rows?.length || scrollTop > 1) return null;
    return rows[0].id;
  }
  function loadEarlier() {
    const before = chatEarlierRequest(0, state()?.rows, state()?.more, olderPending || historyFlight > 0);
    if (before == null) return;
    olderPending = true;
    history({ older: true })
      .catch((error) => status(error.message))
      .finally(() => {
        olderPending = false;
      });
  }
  let olderPending = false;
  async function history({ older = false, refresh = false, before = 0 } = {}) {
    if (!room || !ready) return;
    if (older && historyFlight) return;
    historyFlight++;
    try {
    const token = ++loading,
      cacheKey = key(),
      roomId = room,
      category = kind,
      cache = state();
    if (cache?.loaded && !older && !refresh && !before) {
      paintMessages();
      timeline.scrollTop = timeline.scrollHeight;
      scheduleRead(roomId, category);
      return;
    }
    const height = timeline.scrollHeight,
      top = timeline.scrollTop,
      wasBottom = bottom(),
      result = await request('history', {
        roomId,
        category,
        ...(older && cache?.rows.length ? { before: cache.rows[0].id } : {}),
        ...(before ? { before } : {}),
      });
    if (token !== loading || cacheKey !== key()) return;
    const combined = older || refresh ? [...(cache?.rows || []), ...result.messages] : result.messages,
      rows = [...new Map(combined.map((m) => [m.id, m])).values()].sort((a, b) => a.id - b.id);
    historyCache.set(cacheKey, {
      loaded: true,
      rows,
      more: older || !refresh ? result.more : cache?.more || result.more,
    });
    upsertRoom(result.room);
    const readKey = roomId + ':' + category;
    const cursor = cursors.get(readKey) || {};
    cursor.read = Math.max(cursor.read || 0, result.readThrough || 0);
    cursors.set(readKey, cursor);
    paintMessages();
    timeline.scrollTop = older
      ? top + timeline.scrollHeight - height
      : refresh && !wasBottom
        ? top
        : timeline.scrollHeight;
    ack('delivered', roomId, category, result.messages.at(-1)?.id || 0);
    scheduleRead(roomId, category);
    } finally { historyFlight--; }
  }
  async function openRoom(id) {
    stickBottom = true;
    remember();
    if (id !== room) cancelUploads();
    closeEmoji();
    closeContext();
    clearSelection();
    if (recordGesture) cancelRecording();
    loading++;
    room = id;
    const openedKind = kind;
    const activeRow = data.rooms.find((item) => item.id === id);
    const hadUnread = Boolean(activeRow?.unread && kind && (activeRow.unread[kind] || 0) > 0);
    if (activeRow?.unread && kind) {
      activeRow.unread[kind] = 0;
      if (typeof writeChatCache === 'function') writeChatCache();
    }
    reply = null;
    pending = null;
    files = [];
    rightMode = '';
    listMode = 'chats';
    el('msgTextSearch').value = '';
    el('msgLatest').hidden = true;
    el('msgSendState').textContent = '';
    loadDraft();
    badge();
    paintRooms();
    if (prefs.right && innerWidth > 700) showInfo().catch((error) => status(error.message));
    else panel('right', false);
    if (innerWidth <= 700) panel('left', false);
    try {
      sessionStorage.setItem('enquiz-chat-room:' + account, room);
    } catch {}
    try {
      await history();
    } finally {
      markRead(true, id, openedKind);
    }
  }
  function chatCategoryReadThrough(rows) {
    return (rows || []).reduce((max, row) => Math.max(max, Number(row.id) || 0), 0);
  }
  function chatAckAdmission(entry, column, through, force) {
    const pending = entry[column + 'Pending'] || 0,
      done = entry[column] || 0,
      covered = Math.max(done, pending);
    if (through <= covered && (!force || pending)) return { action: 'skip' };
    if (pending) return { action: 'queue', queued: Math.max(entry[column + 'Queued'] || 0, through) };
    return { action: 'send' };
  }
  function chatAckRetry(entry, column) {
    const queued = entry[column + 'Queued'] || 0;
    return queued > (entry[column] || 0) ? queued : 0;
  }
  function ack(action, id, category, through, force) {
    if (!ready || !through) return;
    const k = id + ':' + category,
      entry = cursors.get(k) || {},
      column = action === 'read' ? 'read' : 'delivered';
    const admission = chatAckAdmission(entry, column, through, force);
    if (admission.action === 'skip') return;
    if (admission.action === 'queue') {
      entry[column + 'Queued'] = admission.queued;
      cursors.set(k, entry);
      return;
    }
    entry[column + 'Pending'] = through;
    cursors.set(k, entry);
    const row = data.rooms.find((item) => item.id === id);
    const cleared = action === 'read' && force && row?.unread ? row.unread[category] || 0 : 0;
    if (cleared) {
      row.unread[category] = 0;
      badge();
      paintRooms();
      if (typeof writeChatCache === 'function') writeChatCache();
    }
    request(action, { roomId: id, category, through })
      .then((result) => {
        entry[column] = Math.max(entry[column] || 0, through);
        if (result.room) upsertRoom(result.room);
        else if (force && action === 'read' && row?.unread) row.unread[category] = 0;
        badge();
        paintRooms();
        if (typeof writeChatCache === 'function') writeChatCache();
      })
      .catch(() => {
        if (cleared && row?.unread && !row.unread[category]) row.unread[category] = cleared;
        badge();
        paintRooms();
        if (typeof writeChatCache === 'function') writeChatCache();
      })
      .finally(() => {
        entry[column + 'Pending'] = 0;
        const retry = chatAckRetry(entry, column);
        entry[column + 'Queued'] = 0;
        if (retry) ack(action, id, category, retry, true);
      });
  }
  function acknowledgeSnapshot() {
    for (const r of data.rooms) if (r.lastMessage) ack('delivered', r.id, r.lastMessage.category, r.lastMessage.id);
    if ((active() || miniActive()) && room) markRead();
  }
  function markRead(force = false, roomId = room, category = kind) {
    if (
      !ready ||
      (!active() && !miniActive()) ||
      !roomId ||
      roomId !== room ||
      document.visibilityState !== 'visible' ||
      (active() && rightMode === 'search') ||
      (!force && active() && innerWidth <= 700 && prefs.left)
    )
      return;
    const current = data.rooms.find((item) => item.id === roomId);
    const rows =
      roomId === room && category === kind ? state()?.rows : historyCache.get(roomId + ':' + category)?.rows;
    const through = Math.max(
      chatCategoryReadThrough(rows),
      Number(current?.lastId) || 0,
      Number(current?.lastMessage?.id) || 0,
    );
    ack('read', roomId, category, through, force || (current?.unread?.[category] || 0) > 0);
  }
  function scheduleRead(roomId = room, category = kind) {
    clearTimeout(readTimer);
    readTimer = setTimeout(() => markRead(false, roomId, category), 250);
  }
  timeline.addEventListener('scroll', () => {
    scheduleRead();
    if (bottom()) el('msgLatest').hidden = true;
    if (chatEarlierRequest(timeline.scrollTop, state()?.rows, state()?.more, olderPending || historyFlight > 0) != null)
      loadEarlier();
  });
  function chatSendDraft(saved, body) {
    if (saved && typeof saved.clientKey === 'string' && saved.clientKey)
      return { ...body, clientKey: saved.clientKey, createdMs: saved.createdMs || Date.now() };
    return { ...body, clientKey: crypto.randomUUID(), createdMs: Date.now() };
  }
  function chatUnackedSend(saved) {
    if (!saved || typeof saved.clientKey !== 'string' || !saved.clientKey) return null;
    return saved;
  }
  async function transmit(sent) {
    const gen = generation;
    let succeeded = false;
    busy = true;
    el('msgSend').disabled = true;
    el('msgSendState').textContent = 'Sending...';
    paintUploads();
    if (kind === sent.category) {
      mergeNode({ ...sent, id: 'pending', senderId: myAccountId(), sender: data.profile?.name || 'Me', pending: true });
      timeline.scrollTop = timeline.scrollHeight;
    }
    try {
      const result = await request('send', sent);
      if (gen !== generation || pending !== sent) return;
      const cache = historyCache.get(sent.roomId + ':' + sent.category);
      if (cache && !cache.rows.some((m) => m.id === result.message.id)) cache.rows.push(result.message);
      if (room === sent.roomId && kind === sent.category) mergeNode(result.message);
      if (sent.category === 'personal') {
        const currentRoom = data.rooms.find((r) => r.id === sent.roomId);
        if (currentRoom?.personalHidden)
          setRoomSettings(sent.roomId, { personalHidden: false }).catch(() => {});
        else {
          if (currentRoom) {
            currentRoom.hadPersonal = true;
            if (currentRoom.has) currentRoom.has.personal = true;
          }
          paintRooms();
        }
      }
      pending = null;
      if (composer.value.trim() === sent.text) {
        reply = null;
        files = [];
        format = null;
        composer.value = '';
        window.TextColors?.sync(composer, null);
      }
      paintDraft();
      remember();
      el('msgSendState').textContent = '';
      succeeded = true;
    } catch (error) {
      if (gen !== generation) return;
      el('msgSendState').textContent = error.message;
      if (room === sent.roomId && kind === sent.category)
        mergeNode({ ...sent, id: 'pending', senderId: myAccountId(), sender: data.profile?.name || 'Me', failed: true });
    } finally {
      busy = false;
      composer.disabled = false;
      el('msgSend').disabled = false;
      paintUploads();
      if (succeeded && gen === generation && room === sent.roomId && active() && !el('msgCompose').hidden) {
        window.TextColors?.sync(composer, null);
        focusComposer();
      }
    }
  }
  function flushUnacked() {
    const sent = chatUnackedSend(pending);
    if (!sent || busy) return;
    void transmit(sent);
  }
  function chatRetryClick(label, sending) {
    return label === 'Retry' && !sending;
  }
  timeline.addEventListener('click', (event) => {
    const receipt = event.target.closest('.msg-receipt');
    if (!receipt || !timeline.contains(receipt) || !chatRetryClick(receipt.getAttribute('aria-label'), busy)) return;
    event.preventDefault();
    flushUnacked();
  });
  async function send() {
    if(recordGesture){finishRecording(false);return;}
    if ([...uploads.values()].some((item) => item.roomId === room && !item.cancelled)) {
      status('Wait for the attachments to finish uploading, or cancel them.');
      return;
    }
    if (busy || !room || (!composer.value.trim() && !files.length)) return;
    if (composer.value.length > 4000) {
      status('Maximum message length is 4000 characters.');
      return;
    }
    status('');
    const text = composer.value.trim(),
      category = reviewer() ? kind : 'personal',
      body = {
        roomId: room,
        text,
        category,
        replyTo: reply?.id || null,
        quote: reply?.quote || null,
        format: window.TextColors?.trim(format, composer.value) || null,
        files: files.map((f) => f.id),
      };
    pending = chatSendDraft(pending, body);
    remember();
    await transmit(pending);
  }
  el('msgCompose').onsubmit = (event) => {
    event.preventDefault();
    send();
  };
  composer.addEventListener('input', remember);
  let composing = false,
    shifted = false;
  composer.addEventListener('compositionstart', () => {
    composing = true;
  });
  composer.addEventListener('compositionend', () => {
    composing = false;
  });
  composer.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    shifted = event.shiftKey;
    if (prefs.enter === false || shifted || event.isComposing || composing || event.keyCode === 229) return;
    event.preventDefault();
    send();
  });
  composer.addEventListener('keyup', () => {
    shifted = false;
  });
  function enterInput(event) {
    if (
      prefs.enter === false ||
      shifted ||
      composing ||
      event.isComposing ||
      !event.cancelable ||
      !['insertParagraph', 'insertLineBreak'].includes(event.inputType)
    )
      return;
    event.preventDefault();
    send();
  }
  composer.addEventListener('beforeinput', enterInput);
  composer.parentElement.querySelector('.text-color-rich')?.addEventListener('beforeinput', enterInput);
  const emojiSets = {
    smileys: [
      [0x1f600, 'Smile'],
      [0x1f603, 'Grinning'],
      [0x1f604, 'Happy'],
      [0x1f601, 'Beaming'],
      [0x1f606, 'Laughing'],
      [0x1f605, 'Relieved'],
      [0x1f602, 'Laugh'],
      [0x1f923, 'Rolling laugh'],
      [0x1f642, 'Slight smile'],
      [0x1f643, 'Upside down'],
      [0x1f609, 'Wink'],
      [0x1f60a, 'Blushing'],
      [0x1f607, 'Angel'],
      [0x1f60d, 'Heart eyes'],
      [0x1f970, 'Loved'],
      [0x1f618, 'Kiss'],
      [0x1f60b, 'Delicious'],
      [0x1f61b, 'Tongue'],
      [0x1f60e, 'Cool'],
      [0x1f973, 'Party face'],
      [0x1f929, 'Star eyes'],
      [0x1f914, 'Thinking'],
      [0x1f917, 'Hug'],
      [0x1f92d, 'Surprised smile'],
      [0x1f92b, 'Quiet'],
      [0x1f910, 'Zipped mouth'],
      [0x1f610, 'Neutral'],
      [0x1f644, 'Eye roll'],
      [0x1f62c, 'Grimace'],
      [0x1f634, 'Sleeping'],
      [0x1f60c, 'Peaceful'],
      [0x1f614, 'Pensive'],
      [0x1f622, 'Sad'],
      [0x1f62d, 'Crying'],
      [0x1f631, 'Shocked'],
      [0x1f620, 'Angry'],
      [0x1f624, 'Determined'],
      [0x1f92f, 'Mind blown'],
      [0x1f913, 'Nerd'],
      [0x1f9d0, 'Monocle'],
    ],
    hands: [
      [0x1f44d, 'Thumbs up'],
      [0x1f44e, 'Thumbs down'],
      [0x1f44b, 'Wave'],
      [0x1f44f, 'Applause'],
      [0x1f64f, 'Thanks'],
      [0x1f64c, 'Celebrate'],
      [0x1f91d, 'Handshake'],
      [0x1f44c, 'OK'],
      [0x270c, 'Victory'],
      [0x1f4aa, 'Strength'],
      [0x1f44a, 'Fist'],
      [0x1f91e, 'Crossed fingers'],
      [0x1f91f, 'Love gesture'],
      [0x1f446, 'Up'],
      [0x1f447, 'Down'],
      [0x1f448, 'Left'],
      [0x1f449, 'Right'],
      [0x1f590, 'Hand'],
    ],
    symbols: [
      [0x2764, 'Heart'],
      [0x1f49a, 'Green heart'],
      [0x1f499, 'Blue heart'],
      [0x1f49b, 'Yellow heart'],
      [0x1f90d, 'White heart'],
      [0x1f4af, 'Hundred'],
      [0x2705, 'Done'],
      [0x274c, 'No'],
      [0x2757, 'Important'],
      [0x2753, 'Question'],
      [0x1f4a1, 'Idea'],
      [0x1f525, 'Fire'],
      [0x2728, 'Sparkles'],
      [0x2b50, 'Star'],
      [0x1f389, 'Celebrate'],
      [0x1f3c6, 'Trophy'],
      [0x1f3af, 'Target'],
      [0x1f514, 'Bell'],
    ],
    objects: [
      [0x1f4da, 'Books'],
      [0x1f4d6, 'Book'],
      [0x1f4dd, 'Notes'],
      [0x270f, 'Pencil'],
      [0x1f393, 'Graduation'],
      [0x1f4bb, 'Laptop'],
      [0x1f4f1, 'Phone'],
      [0x1f3a7, 'Headphones'],
      [0x1f3b5, 'Music'],
      [0x1f4f7, 'Camera'],
      [0x1f50d, 'Search'],
      [0x1f4c5, 'Calendar'],
      [0x23f0, 'Clock'],
      [0x1f4ce, 'Attachment'],
      [0x1f4e9, 'Envelope'],
      [0x1f511, 'Key'],
      [0x1f680, 'Rocket'],
      [0x1f30d, 'World'],
    ],
    nature: [
      [0x1f338, 'Blossom'],
      [0x1f33b, 'Sunflower'],
      [0x1f337, 'Tulip'],
      [0x1f333, 'Tree'],
      [0x1f331, 'Seedling'],
      [0x1f340, 'Clover'],
      [0x2600, 'Sun'],
      [0x1f319, 'Moon'],
      [0x1f308, 'Rainbow'],
      [0x1f3d6, 'Beach'],
      [0x1f34e, 'Apple'],
      [0x1f353, 'Strawberry'],
      [0x1f349, 'Watermelon'],
      [0x2615, 'Coffee'],
      [0x1f370, 'Cake'],
      [0x1f355, 'Pizza'],
      [0x1f3c0, 'Basketball'],
      [0x26bd, 'Football'],
    ],
  };
  emojiSets.smileys.push(
    ...[
      [0x1f972, 'Happy tears'],
      [0x1f979, 'Holding back tears'],
      [0x1f971, 'Yawning'],
      [0x1f92a, 'Zany'],
      [0x1f92e, 'Sick'],
      [0x1f922, 'Nauseous'],
      [0x1f927, 'Sneezing'],
      [0x1f912, 'Thermometer'],
      [0x1f915, 'Bandaged'],
      [0x1f637, 'Mask'],
      [0x1f975, 'Hot'],
      [0x1f976, 'Cold'],
      [0x1f974, 'Woozy'],
      [0x1f635, 'Dizzy'],
      [0x1f62e, 'Open mouth'],
      [0x1f62f, 'Hushed'],
      [0x1f632, 'Astonished'],
      [0x1f633, 'Flushed'],
      [0x1f626, 'Frowning'],
      [0x1f627, 'Anguished'],
      [0x1f628, 'Fearful'],
      [0x1f630, 'Anxious'],
      [0x1f625, 'Disappointed'],
      [0x1f613, 'Sweating'],
      [0x1f616, 'Confounded'],
      [0x1f623, 'Persevering'],
      [0x1f61e, 'Disappointed face'],
      [0x1f61f, 'Worried'],
      [0x1f629, 'Weary'],
      [0x1f62b, 'Tired'],
      [0x1f621, 'Pouting'],
      [0x1f92c, 'Swearing'],
      [0x1f608, 'Mischievous'],
      [0x1f47b, 'Ghost'],
      [0x1f47d, 'Alien'],
      [0x1f916, 'Robot'],
      [0x1f63a, 'Happy cat'],
      [0x1f638, 'Grinning cat'],
      [0x1f639, 'Laughing cat'],
      [0x1f63b, 'Heart eyes cat'],
      [0x1f63c, 'Smirking cat'],
      [0x1f63d, 'Kissing cat'],
      [0x1f640, 'Surprised cat'],
      [0x1f63f, 'Crying cat'],
      [0x1f63e, 'Pouting cat'],
      [0x1fae0, 'Melting'],
      [0x1fae1, 'Saluting'],
      [0x1fae2, 'Hand over mouth'],
      [0x1fae3, 'Peeking'],
      [0x1fae4, 'Diagonal mouth'],
      [0x1fae5, 'Dotted face'],
      [0x1fae8, 'Shaking face'],
    ],
  );
  emojiSets.hands.push(
    ...[
      [0x1f91b, 'Left fist'],
      [0x1f91c, 'Right fist'],
      [0x1f91a, 'Raised back hand'],
      [0x270b, 'Raised hand'],
      [0x1f596, 'Vulcan salute'],
      [0x1f918, 'Rock on'],
      [0x1f919, 'Call me'],
      [0x1f90c, 'Pinched fingers'],
      [0x1f90f, 'Pinching hand'],
      [0x1f932, 'Open palms'],
      [0x1f450, 'Open hands'],
      [0x1faf0, 'Finger heart'],
      [0x1faf1, 'Rightwards hand'],
      [0x1faf2, 'Leftwards hand'],
      [0x1faf3, 'Palm down'],
      [0x1faf4, 'Palm up'],
      [0x1faf5, 'Pointing at you'],
      [0x1faf6, 'Heart hands'],
    ],
  );
  const modifiers = [0x1f3fb, 0x1f3fc, 0x1f3fd, 0x1f3fe, 0x1f3ff];
  for (const [code, label] of emojiSets.hands.filter(([code]) => code !== 0x1f91d))
    for (let i = 0; i < modifiers.length; i++)
      emojiSets.hands.push([[code, modifiers[i]], label + ' - skin tone ' + (i + 1)]);
  emojiSets.symbols.push(
    ...[
      [0x1f9e1, 'Orange heart'],
      [0x1f49c, 'Purple heart'],
      [0x1f90e, 'Brown heart'],
      [0x1f5a4, 'Black heart'],
      [0x1f494, 'Broken heart'],
      [0x1f495, 'Two hearts'],
      [0x1f496, 'Sparkling heart'],
      [0x1f497, 'Growing heart'],
      [0x1f498, 'Gift heart'],
      [0x1f49d, 'Ribbon heart'],
      [0x1f49f, 'Heart decoration'],
      [0x1f4a5, 'Boom'],
      [0x1f4a4, 'Sleep'],
      [0x1f4ac, 'Speech'],
      [0x1f4ad, 'Thought'],
      [0x1f4a8, 'Speed'],
      [0x26a1, 'Lightning'],
      [0x26a0, 'Warning'],
      [0x1f6ab, 'Forbidden'],
      [0x267b, 'Recycle'],
      [0x267e, 'Infinity'],
      [0x2714, 'Check'],
      [0x2795, 'Plus'],
      [0x2796, 'Minus'],
      [0x1f195, 'New'],
      [0x1f197, 'OK sign'],
      [0x1f198, 'SOS'],
      [0x1f199, 'Up sign'],
      [0x1f51d, 'Top'],
      [0x1f519, 'Back'],
      [0x1f512, 'Locked'],
      [0x1f513, 'Unlocked'],
    ],
  );
  emojiSets.objects.push(
    ...[
      [0x1f4d2, 'Notebook'],
      [0x1f4d3, 'Journal'],
      [0x1f4d4, 'Decorated notebook'],
      [0x1f4d5, 'Red book'],
      [0x1f4d7, 'Green book'],
      [0x1f4d8, 'Blue book'],
      [0x1f4d9, 'Orange book'],
      [0x1f4c3, 'Page'],
      [0x1f4c4, 'Document'],
      [0x1f4cb, 'Clipboard'],
      [0x1f4cc, 'Pin'],
      [0x1f58a, 'Pen'],
      [0x1f58d, 'Crayon'],
      [0x1f58c, 'Brush'],
      [0x1f4cf, 'Ruler'],
      [0x1f4c1, 'Folder'],
      [0x1f5c2, 'Index cards'],
      [0x1f4e7, 'Email'],
      [0x1f4e6, 'Package'],
      [0x1f381, 'Gift'],
      [0x1f3a8, 'Art'],
      [0x1f3ad, 'Theatre'],
      [0x1f3ac, 'Cinema'],
      [0x1f3b8, 'Guitar'],
      [0x1f3b9, 'Piano'],
      [0x1f3ba, 'Trumpet'],
      [0x1f941, 'Drum'],
      [0x1f3a4, 'Microphone'],
      [0x1f50b, 'Battery'],
      [0x1f50c, 'Plug'],
      [0x1f4fa, 'TV'],
      [0x1f4a1, 'Light bulb'],
      [0x1f9ed, 'Compass'],
      [0x1f9f0, 'Toolbox'],
      [0x1f9ea, 'Test tube'],
      [0x1f52c, 'Microscope'],
      [0x1f52d, 'Telescope'],
    ],
  );
  emojiSets.nature.push(
    ...[
      [0x1f335, 'Cactus'],
      [0x1f334, 'Palm tree'],
      [0x1f332, 'Evergreen'],
      [0x1f33f, 'Herb'],
      [0x1f342, 'Leaf'],
      [0x1f343, 'Leaves'],
      [0x1f339, 'Rose'],
      [0x1f33a, 'Hibiscus'],
      [0x1f33c, 'Flower'],
      [0x1f490, 'Bouquet'],
      [0x1f30a, 'Wave'],
      [0x1f30b, 'Volcano'],
      [0x1f30c, 'Milky way'],
      [0x1f320, 'Shooting star'],
      [0x1f31f, 'Glowing star'],
      [0x1f31e, 'Sun face'],
      [0x1f31d, 'Moon face'],
      [0x1f327, 'Rain'],
      [0x1f328, 'Snow'],
      [0x1f329, 'Storm'],
      [0x1f32a, 'Tornado'],
      [0x2601, 'Cloud'],
      [0x2744, 'Snowflake'],
      [0x26c4, 'Snowman'],
    ],
  );
  emojiSets.animals = [
    [0x1f436, 'Dog'],
    [0x1f431, 'Cat'],
    [0x1f42d, 'Mouse'],
    [0x1f439, 'Hamster'],
    [0x1f430, 'Rabbit'],
    [0x1f98a, 'Fox'],
    [0x1f43b, 'Bear'],
    [0x1f43c, 'Panda'],
    [0x1f428, 'Koala'],
    [0x1f42f, 'Tiger'],
    [0x1f981, 'Lion'],
    [0x1f42e, 'Cow'],
    [0x1f437, 'Pig'],
    [0x1f438, 'Frog'],
    [0x1f435, 'Monkey'],
    [0x1f986, 'Duck'],
    [0x1f985, 'Eagle'],
    [0x1f989, 'Owl'],
    [0x1f987, 'Bat'],
    [0x1f43a, 'Wolf'],
    [0x1f417, 'Boar'],
    [0x1f434, 'Horse'],
    [0x1f984, 'Unicorn'],
    [0x1f41d, 'Bee'],
    [0x1f98b, 'Butterfly'],
    [0x1f41e, 'Ladybug'],
    [0x1f40c, 'Snail'],
    [0x1f422, 'Turtle'],
    [0x1f40d, 'Snake'],
    [0x1f438, 'Frog'],
    [0x1f419, 'Octopus'],
    [0x1f420, 'Fish'],
    [0x1f42c, 'Dolphin'],
    [0x1f433, 'Whale'],
    [0x1f988, 'Shark'],
    [0x1f980, 'Crab'],
    [0x1f99c, 'Parrot'],
    [0x1f9a2, 'Swan'],
    [0x1f99a, 'Peacock'],
    [0x1f9a5, 'Sloth'],
  ];
  emojiSets.food = [
    [0x1f34f, 'Green apple'],
    [0x1f350, 'Pear'],
    [0x1f34a, 'Tangerine'],
    [0x1f34b, 'Lemon'],
    [0x1f34c, 'Banana'],
    [0x1f347, 'Grapes'],
    [0x1f348, 'Melon'],
    [0x1f352, 'Cherries'],
    [0x1f351, 'Peach'],
    [0x1f34d, 'Pineapple'],
    [0x1f95d, 'Kiwi'],
    [0x1f951, 'Avocado'],
    [0x1f966, 'Broccoli'],
    [0x1f955, 'Carrot'],
    [0x1f33d, 'Corn'],
    [0x1f952, 'Cucumber'],
    [0x1f954, 'Potato'],
    [0x1f35e, 'Bread'],
    [0x1f950, 'Croissant'],
    [0x1f9c0, 'Cheese'],
    [0x1f95a, 'Egg'],
    [0x1f373, 'Cooking'],
    [0x1f953, 'Bacon'],
    [0x1f354, 'Burger'],
    [0x1f35f, 'Fries'],
    [0x1f32d, 'Hot dog'],
    [0x1f32e, 'Taco'],
    [0x1f32f, 'Burrito'],
    [0x1f96a, 'Sandwich'],
    [0x1f35d, 'Pasta'],
    [0x1f35c, 'Noodles'],
    [0x1f35b, 'Curry'],
    [0x1f363, 'Sushi'],
    [0x1f361, 'Dango'],
    [0x1f368, 'Ice cream'],
    [0x1f369, 'Doughnut'],
    [0x1f36a, 'Cookie'],
    [0x1f382, 'Birthday cake'],
    [0x1f36b, 'Chocolate'],
    [0x1f36c, 'Candy'],
    [0x1f36d, 'Lollipop'],
    [0x1f36f, 'Honey'],
    [0x1f375, 'Tea'],
    [0x1f95b, 'Milk'],
    [0x1f964, 'Drink'],
    [0x1f37f, 'Popcorn'],
  ];
  emojiSets.travel = [
    [0x1f697, 'Car'],
    [0x1f695, 'Taxi'],
    [0x1f68c, 'Bus'],
    [0x1f68e, 'Trolleybus'],
    [0x1f693, 'Police car'],
    [0x1f691, 'Ambulance'],
    [0x1f692, 'Fire engine'],
    [0x1f69a, 'Truck'],
    [0x1f6b2, 'Bicycle'],
    [0x1f6f4, 'Scooter'],
    [0x1f3cd, 'Motorbike'],
    [0x1f682, 'Train'],
    [0x1f687, 'Metro'],
    [0x1f68a, 'Tram'],
    [0x2708, 'Airplane'],
    [0x1f681, 'Helicopter'],
    [0x1f6f3, 'Ship'],
    [0x26f5, 'Sailboat'],
    [0x1f6f6, 'Canoe'],
    [0x1f3e0, 'Home'],
    [0x1f3eb, 'School'],
    [0x1f3e5, 'Hospital'],
    [0x1f3e6, 'Bank'],
    [0x1f3e8, 'Hotel'],
    [0x1f3f0, 'Castle'],
    [0x1f5fc, 'Tokyo tower'],
    [0x1f5fd, 'Statue of Liberty'],
    [0x1f3d4, 'Mountain'],
    [0x1f3dd, 'Island'],
    [0x1f3d5, 'Camping'],
    [0x26fa, 'Tent'],
    [0x1f3a1, 'Ferris wheel'],
    [0x1f3a2, 'Roller coaster'],
    [0x1f3a0, 'Carousel'],
    [0x1f3aa, 'Circus'],
  ];
  emojiSets.sports = [
    [0x1f3be, 'Tennis'],
    [0x1f3d0, 'Volleyball'],
    [0x1f3c8, 'American football'],
    [0x26be, 'Baseball'],
    [0x1f3c9, 'Rugby'],
    [0x1f3b1, 'Billiards'],
    [0x1f3d3, 'Table tennis'],
    [0x1f3f8, 'Badminton'],
    [0x1f94a, 'Boxing'],
    [0x1f94b, 'Martial arts'],
    [0x1f3bf, 'Skis'],
    [0x26f8, 'Skates'],
    [0x1f6f9, 'Skateboard'],
    [0x1f3c4, 'Surfing'],
    [0x1f3ca, 'Swimming'],
    [0x1f6b4, 'Cycling'],
    [0x1f3c3, 'Running'],
    [0x1f3cb, 'Weightlifting'],
    [0x1f9d8, 'Meditation'],
    [0x1f3c5, 'Medal'],
    [0x1f947, 'Gold'],
    [0x1f948, 'Silver'],
    [0x1f949, 'Bronze'],
    [0x1f3ae, 'Video game'],
    [0x1f3b2, 'Dice'],
    [0x1f9e9, 'Puzzle'],
    [0x265f, 'Chess'],
    [0x1f3b3, 'Bowling'],
    [0x1f3a3, 'Fishing'],
  ];
  const emojiIcons = {
    hands: 'hand',
    symbols: 'heart',
    objects: 'book-open',
    nature: 'flower-2',
    animals: 'paw-print',
    food: 'apple',
    travel: 'plane',
    sports: 'trophy',
  };
  const emojiValue = (code) =>
    String.fromCodePoint(...(Array.isArray(code) ? code : code < 0x1f000 ? [code, 0xfe0f] : [code]));
  function closeEmoji() {
    el('msgEmojiPicker').hidden = true;
    emojiMode = '';
    el('msgEmoji').setAttribute('aria-expanded', 'false');
    el('msgStickers').setAttribute('aria-expanded', 'false');
  }
  function paintEmoji(category) {
    const mode = emojiMode,
      node = el('msgEmojiPicker'),
      sets = mode === 'smileys' ? ['smileys'] : Object.keys(emojiIcons);
    node.innerHTML =
      (mode === 'emoji'
        ? '<div class="chat-emoji-tabs">' +
          sets
            .map(
              (c) =>
                '<button type="button" data-emoji-category="' +
                c +
                '" class="' +
                (c === category ? 'on' : '') +
                '" aria-label="' +
                c +
                '" title="' +
                c +
                '">' +
                icon(emojiIcons[c]) +
                '</button>',
            )
            .join('') +
          '</div>'
        : '') +
      '<label class="chat-emoji-search"><input type="search" placeholder="Search emoji" aria-label="Search emoji"></label><div class="chat-emoji-grid">' +
      emojiSets[category]
        .map(
          ([code, label]) =>
            '<button type="button" data-emoji="' +
            emojiValue(code) +
            '" data-emoji-name="' +
            label.toLocaleLowerCase() +
            '" aria-label="' +
            label +
            '" title="' +
            label +
            '">' +
            emojiValue(code) +
            '</button>',
        )
        .join('') +
      '</div>';
    node.querySelector('input').oninput = (event) => {
      const q = event.target.value.trim().toLocaleLowerCase();
      node
        .querySelectorAll('[data-emoji-name]')
        .forEach((button) => (button.hidden = !button.dataset.emojiName.includes(q)));
    };
    icons();
  }
  function emojiPicker(mode) {
    if (emojiMode === mode && !el('msgEmojiPicker').hidden) {
      closeEmoji();
      return;
    }
    emojiMode = mode;
    el('msgEmojiPicker').hidden = false;
    paintEmoji(mode === 'smileys' ? 'smileys' : 'hands');
    el('msgEmoji').setAttribute('aria-expanded', String(mode === 'smileys'));
    el('msgStickers').setAttribute('aria-expanded', String(mode === 'emoji'));
  }
  el('msgEmoji').onclick = () => emojiPicker('smileys');
  el('msgStickers').onclick = () => emojiPicker('emoji');
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#msgEmojiPicker,#msgEmoji,#msgStickers')) closeEmoji();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeEmoji();
  });
  function paintUploads() {
    const wasBottom = bottom(),
      items = [
        ...files.map((file) => ({
          id: 'file:' + file.id,
          fileId: file.id,
          name: file.name,
          createdMs: file.createdMs || Date.now(),
          progress: 100,
          state: 'ready',
        })),
        ...[...uploads.values()].filter((item) => item.roomId === room && !item.cancelled),
      ],
      ids = new Set(items.map((item) => item.id));
    for (const node of timeline.querySelectorAll('.chat-upload')) if (!ids.has(node.dataset.uploadId)) node.remove();
    for (const item of items) {
      let node = [...timeline.querySelectorAll('.chat-upload')].find((n) => n.dataset.uploadId === item.id);
      if (!node) {
        node = document.createElement('article');
        node.className = 'chat-upload is-own';
        node.dataset.uploadId = item.id;
        node.innerHTML =
          '<div class="chat-upload-body"><button type="button" class="chat-upload-cancel" data-cancel-upload="' +
          escape(item.id) +
          '" title="Cancel upload" aria-label="Cancel upload">' +
          icon('x') +
          '</button><span class="chat-upload-meter" role="progressbar" aria-label="' +
          escape('Upload ' + item.name) +
          '" aria-valuemin="0" aria-valuemax="100"></span><div class="chat-upload-copy"><strong>' +
          escape(item.name) +
          '</strong><small data-upload-state></small></div></div><div class="chat-message-foot"><time title="' +
          escape(stamp(item.createdMs)) +
          '">' +
          escape(time(item.createdMs)) +
          '</time><span data-upload-clock>' +
          icon('clock') +
          '</span></div>';
        timeline.append(node);
      }
      const cancel = node.querySelector('[data-cancel-upload]');
      cancel.style.setProperty('--upload-progress', item.progress + '%');
      cancel.setAttribute('aria-label', item.state === 'ready' ? 'Remove attachment' : 'Cancel upload');
      cancel.title = cancel.getAttribute('aria-label');
      cancel.disabled = item.state === 'ready' && busy;
      node.querySelector('[data-upload-state]').textContent =
        item.state === 'ready'
          ? pending && !busy
            ? 'Retry sending'
            : 'Uploaded'
          : item.state === 'failed'
            ? item.error
            : item.state === 'queued'
              ? 'Queued'
              : item.progress + '% uploaded' + (item.state === 'processing' ? ' - Processing...' : '');
      node.querySelector('[data-upload-clock]').hidden = item.state === 'ready';
      node.dataset.uploadState = item.state;
      const meter = node.querySelector('.chat-upload-meter');
      meter.hidden = item.state === 'ready';
      meter.setAttribute('aria-valuenow', String(item.progress));
      meter.setAttribute('aria-valuetext', item.progress + '% uploaded');
    }
    if (items.length) timeline.querySelectorAll('.chat-empty').forEach((n) => n.remove());
    if (wasBottom) timeline.scrollTop = timeline.scrollHeight;
    icons();
  }
  function updateUpload(item) {
    const node = [...timeline.querySelectorAll('.chat-upload')].find((n) => n.dataset.uploadId === item.id);
    if (!node) return;
    node.querySelector('[data-cancel-upload]').style.setProperty('--upload-progress', item.progress + '%');
    const meter = node.querySelector('.chat-upload-meter');
    meter.setAttribute('aria-valuenow', String(item.progress));
    meter.setAttribute('aria-valuetext', item.progress + '% uploaded');
    node.querySelector('[data-upload-state]').textContent =
      item.progress + '% uploaded' + (item.state === 'processing' ? ' - Processing...' : '');
    node.dataset.uploadState = item.state;
  }
  function cancelUploads(id) {
    for (const item of uploads.values())
      if (!id || item.id === id) {
        item.cancelled = true;
        item.xhr?.abort();
        uploads.delete(item.id);
      }
    section.classList.remove('is-file-drop');
    dragDepth = 0;
    paintUploads();
  }
  function queueUpload(file) {
    const item = {
      id: crypto.randomUUID(),
      file,
      name: file.name,
      roomId: room,
      gen: generation,
      progress: 0,
      state: 'queued',
      createdMs: Date.now(),
      cancelled: false,
    };
    uploads.set(item.id, item);
    paintUploads();
    const job = uploadQueue.then(async () => {
      if (item.cancelled || item.gen !== generation || item.roomId !== room) return;
      item.state = 'uploading';
      updateUpload(item);
      try {
        const result = await new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          item.xhr = xhr;
          xhr.open('POST', '/api/messages/upload?' + new URLSearchParams({ roomId: item.roomId, name: file.name }));
          xhr.withCredentials = true;
          xhr.responseType = 'json';
          xhr.timeout = 180000;
          xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
          xhr.upload.onprogress = (event) => {
            if (item.cancelled || item.gen !== generation || item.roomId !== room) return;
            item.progress = Math.min(
              100,
              Math.floor((event.loaded / (event.lengthComputable ? event.total : file.size || 1)) * 100),
            );
            updateUpload(item);
          };
          xhr.upload.onload = () => {
            if (item.cancelled) return;
            item.progress = 100;
            item.state = 'processing';
            updateUpload(item);
          };
          xhr.onload = () => {
            const value = xhr.response;
            if (xhr.status < 200 || xhr.status >= 300 || !value?.file)
              reject(new Error(value?.error || 'Upload failed.'));
            else resolve(value.file);
          };
          xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
          xhr.ontimeout = () => reject(new Error('Upload timed out. Try again.'));
          xhr.onabort = () => reject(new DOMException('Upload cancelled.', 'AbortError'));
          xhr.send(file);
        });
        if (item.cancelled || item.gen !== generation || item.roomId !== room) return;
        if (file.chatPoster) saveVideoPoster(result.id, file.chatPoster);
        files.push({ ...result, createdMs: item.createdMs });
        uploads.delete(item.id);
        remember();
        paintDraft();
        return result;
      } catch (error) {
        if (item.cancelled || item.gen !== generation || item.roomId !== room) return;
        item.state = 'failed';
        item.error = error.message;
        paintUploads();
        status(error.message);
      } finally {
        item.xhr = null;
      }
    });
    uploadQueue = job.catch(() => {});
    return job;
  }
  async function addFiles(incoming) {
    status('');
    try {
      if (!room || el('msgCompose').hidden || !ready)
        throw new Error('Open an available conversation before attaching files.');
      if (busy) throw new Error('Wait for the current message to be sent.');
      const targetRoom = room,
        gen = generation,
        selected = Array.from(incoming),
        waiting = [...uploads.values()].filter((item) => item.roomId === room && !item.cancelled).length;
      if (files.length + waiting + selected.length > 5) throw new Error('Attach up to five files.');
      if (selected.some((file) => file.size > 25 * 1024 * 1024)) throw new Error('Maximum attachment size is 25 MB.');
      const results = await Promise.all(selected.map(queueUpload));
      const uploaded = selected.length > 0 && results.every(Boolean);
      const hasPhoto = selected.some(
        (file) =>
          String(file.type || '').startsWith('image/') ||
          /\.(heic|heif|avif|bmp|tiff?|jpe?g|png|gif|webp)$/i.test(file.name || ''),
      );
      if (
        uploaded &&
        !hasPhoto &&
        room === targetRoom &&
        generation === gen &&
        ![...uploads.values()].some((item) => item.roomId === room && !item.cancelled)
      )
        await send();
      else if (uploaded && hasPhoto) {
        paintDraft();
        focusComposer();
        status('Add a caption if you want, then press Enter to send.');
      }
      return uploaded;
    } catch (error) {
      status(error.message);
    }
  }
  async function upload(file) {
    return addFiles([file]);
  }
  async function archiveFolder(entries, name) {
    status('Archiving folder...');
    let total = 0;
    const data = [];
    if (entries.length > 2000) throw Error('A folder can contain up to 2000 entries.');
    for (const entry of entries) {
      total += entry.file?.size || 0;
      if (total > 100 * 1024 * 1024) throw Error('Maximum folder size before compression is 100 MB.');
      data.push({
        path: entry.path,
        bytes: entry.file ? new Uint8Array(await entry.file.arrayBuffer()) : new Uint8Array(),
      });
    }
    const bytes = await new Promise((resolve, reject) => {
      const worker = new Worker('/chat-archive-worker.js');
      const timer = setTimeout(() => {
        worker.terminate();
        reject(Error('Folder compression timed out.'));
      }, 120000);
      const done = () => {
        clearTimeout(timer);
        worker.terminate();
      };
      worker.onmessage = (event) => {
        done();
        if (event.data.error) reject(Error(event.data.error));
        else resolve(event.data.archive);
      };
      worker.onerror = () => {
        done();
        reject(Error('Folder compression failed.'));
      };
      worker.postMessage(
        data,
        data.map((item) => item.bytes.buffer),
      );
    });
    return new File([bytes], name + '.zip', { type: 'application/zip' });
  }
  async function readFolder(entry, path, files) {
    if (files.length >= 2000) throw Error('A folder can contain up to 2000 entries.');
    if (entry.isFile) {
      files.push({ path, file: await new Promise((resolve, reject) => entry.file(resolve, reject)) });
      return;
    }
    files.push({ path: path + '/', file: null });
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await readFolder(child, path + '/' + child.name, files);
    }
  }
  async function dropFiles(items, fallback) {
    const targetRoom = room,
      gen = generation;
    try {
      const entries = items.map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
      if (!entries.length) {
        await addFiles(fallback);
        return;
      }
      if (entries.length > 5) throw Error('Attach up to five files.');
      const incoming = [];
      for (const entry of entries) {
        if (entry.isDirectory) {
          const files = [];
          await readFolder(entry, entry.name, files);
          incoming.push(await archiveFolder(files, entry.name));
        } else incoming.push(await new Promise((resolve, reject) => entry.file(resolve, reject)));
      }
      if (room === targetRoom && generation === gen) await addFiles(incoming);
    } catch (error) {
      status(error.message);
    }
  }
  const folderInput = document.createElement('input');
  folderInput.type = 'file';
  folderInput.multiple = true;
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.hidden = true;
  el('msgCompose').append(folderInput);
  folderInput.onchange = async () => {
    const targetRoom = room,
      gen = generation;
    try {
      const selected = Array.from(folderInput.files);
      if (!selected.length) return;
      const root = selected[0].webkitRelativePath.split('/')[0] || 'Folder';
      const archive = await archiveFolder(
        selected.map((file) => ({ path: file.webkitRelativePath || root + '/' + file.name, file })),
        root,
      );
      if (room === targetRoom && generation === gen) await addFiles([archive]);
    } catch (error) {
      status(error.message);
    } finally {
      folderInput.value = '';
    }
  };
  const attachMenu = document.createElement('div');
  attachMenu.className = 'chat-attachment-menu';
  attachMenu.hidden = true;
  attachMenu.innerHTML =
    '<button type="button" data-attach-files>' +
    icon('file') +
    'Files</button><button type="button" data-attach-folder>' +
    icon('folder') +
    'Folder</button>';
  el('msgCompose').append(attachMenu);
  attachMenu.querySelector('[data-attach-files]').onclick = () => {
    attachMenu.hidden = true;
    el('msgFile').click();
  };
  attachMenu.querySelector('[data-attach-folder]').onclick = () => {
    attachMenu.hidden = true;
    folderInput.click();
  };
  el('msgAttach').onclick = () => {
    attachMenu.hidden = !attachMenu.hidden;
    icons();
  };
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#msgAttach,.chat-attachment-menu')) attachMenu.hidden = true;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') attachMenu.hidden = true;
  });
  el('msgFile').onchange = async () => {
    await addFiles(el('msgFile').files);
    el('msgFile').value = '';
  };
  section.addEventListener('dragenter', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    dragDepth++;
    section.classList.add('is-file-drop');
  });
  section.addEventListener('dragover', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    section.classList.add('is-file-drop');
  });
  section.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) {
      dragDepth = 0;
      section.classList.remove('is-file-drop');
    }
  });
  section.addEventListener('drop', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    dragDepth = 0;
    section.classList.remove('is-file-drop');
    dropFiles(Array.from(event.dataTransfer.items), Array.from(event.dataTransfer.files));
  });
  composer.parentElement.addEventListener(
    'paste',
    (event) => {
      if (event.clipboardData.files.length) {
        event.preventDefault();
        addFiles(event.clipboardData.files);
      }
    },
    true,
  );
  const recordButton = el('msgMic');
  const videoButton = el('msgVideo');
  const recordPreview = document.createElement('video');
  recordPreview.className = 'chat-record-preview';
  recordPreview.muted = true;
  recordPreview.autoplay = true;
  recordPreview.playsInline = true;
  recordPreview.hidden = true;
  const recordFrame = document.createElement('div');
  recordFrame.className = 'chat-record-frame';
  recordFrame.hidden = true;
  recordFrame.setAttribute('role', 'progressbar');
  recordFrame.setAttribute('aria-label', 'Video recording time');
  recordFrame.setAttribute('aria-valuemin', '0');
  recordFrame.setAttribute('aria-valuemax', '60');
  recordFrame.append(recordPreview);
  chatCenter.append(recordFrame);
  recordPreview.addEventListener('loadeddata', () => {
    if (recordGesture && !recordGesture.poster) recordGesture.poster = videoFirstFrame(recordPreview);
  });
  let recordPress = null;
  function paintRecordButtons() {
    const recording = !!recordGesture && (recordGesture.awaitingPermission || recordGesture.recorder);
    const mode = recordGesture?.mode || recordMode;
    const locked = !!(recordGesture?.locked && recording);
    recordButton.innerHTML = icon(locked ? 'send-horizontal' : mode === 'video' ? 'video' : 'mic');
    recordButton.title = locked ? 'Send recording' : mode === 'video'
      ? 'Hold to record video; click to switch to voice'
      : 'Hold to record voice; click to switch to video';
    recordButton.setAttribute('aria-label', recordButton.title);
    videoButton.setAttribute('aria-label', videoButton.title);
    recordButton.hidden = false;
    videoButton.hidden = true;
    recordButton.dataset.recordMode = mode;
    el('msgCancelRecording').hidden = !recording;
    el('msgCancelRecording').title = locked ? 'Delete recording' : 'Cancel recording';
    el('msgCancelRecording').setAttribute('aria-label', el('msgCancelRecording').title);
    const miniMic = el('miniMic');
    if (miniMic) {
      miniMic.innerHTML = mode === 'video'
        ? '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>'
        : '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';
      miniMic.title = locked ? 'Send recording' : mode === 'video'
        ? 'Hold to record video; click to switch to voice'
        : 'Hold to record voice; click to switch to video';
      miniMic.setAttribute('aria-label', miniMic.title);
      miniMic.dataset.recordMode = mode;
    }
    icons();
  }
  function finishRecording(cancel = false) {
    const gesture = recordGesture;
    const miniFrame = el('miniRecordFrame');
    const miniStatus = el('miniRecordStatus');
    const miniPreview = el('miniRecordPreview');
    if (miniFrame) miniFrame.hidden = true;
    if (miniStatus) miniStatus.hidden = true;
    if (miniPreview) miniPreview.srcObject = null;
    if (!gesture) return;
    if(gesture.awaitingPermission&&!cancel){gesture.released=true;gesture.locked=false;return;}
    clearTimeout(recordTimer);
    clearInterval(recordProgressTimer);
    gesture.awaitingPermission = false;
    gesture.cancelled ||= cancel;
    if (gesture.recorder?.state === 'recording') gesture.recorder.stop();
    else {
      gesture.cancelled = true;
      recordGesture = null;
      gesture.stream?.getTracks().forEach((t) => t.stop());
      recordPreview.srcObject = null;
      recordPreview.hidden = true;
      recordFrame.hidden = true;
      el('msgSendState').textContent = '';
      paintRecordButtons();
      scheduleInputFit();
    }
  }
  function cancelRecording() {
    if(recordPress)clearTimeout(recordPress.timer);
    recordPress=null;
    const miniFrame = el('miniRecordFrame');
    const miniStatus = el('miniRecordStatus');
    const miniPreview = el('miniRecordPreview');
    if (miniFrame) miniFrame.hidden = true;
    if (miniStatus) miniStatus.hidden = true;
    if (miniPreview) miniPreview.srcObject = null;
    finishRecording(true);
  }
  function interruptRecording() {
    if(recordPress&&!recordPress.started){clearTimeout(recordPress.timer);recordPress=null;}
    if (recordGesture?.awaitingPermission) return;
    if (!recordGesture) return;
    if (recordGesture.locked) return;
    cancelRecording();
  }
  el('msgCancelRecording').onclick = () => {
    if (recordGesture?.locked) cancelRecording();
    else cancelRecording();
  };
  async function startRecording(mode, pointerId, startX = 0, startY = 0) {
    if (recordUploading || busy || !ready || !room || el('msgCompose').hidden) return;
    if (recordGesture) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status('Recording is unavailable in this browser.');
      return;
    }
    const video = mode === 'video';
    const gesture = {
      mode,
      roomId: room,
      gen: generation,
      cancelled: false,
      awaitingPermission: true,
      recorder: null,
      stream: null,
      poster: '',
      locked: false,
      pointerId,
      startX,
      startY,
      released: false,
    };
    recordGesture = gesture;
    recordMode = mode;
    paintRecordButtons();
    let stream;
    try {
      el('msgSendState').textContent = video
        ? 'Waiting for camera permission...'
        : 'Waiting for microphone permission...';
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        ...(video ? { video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } } : {}),
      });
      gesture.awaitingPermission = false;
      if (recordGesture !== gesture || gesture.cancelled || room !== gesture.roomId || generation !== gesture.gen || (!active() && !miniActive())) {
        stream.getTracks().forEach((t) => t.stop());
        if (recordGesture === gesture) finishRecording(true);
        return;
      }
      if(gesture.released&&!gesture.locked){
        stream.getTracks().forEach(track=>track.stop());recordGesture=null;paintRecordButtons();
        el('msgSendState').textContent='';status('Permission granted. Hold again to record.');return;
      }
      gesture.stream = stream;
      const mime = (
        video
          ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
          : ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']
      ).find((type) => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error('Recording format is unsupported in this browser.');
      const chunks = [];
      let size = 0;
      const recording = new MediaRecorder(stream, { mimeType: mime });
      recorder = recording;
      gesture.recorder = recording;
      recording.ondataavailable = (event) => {
        if (event.data.size) {
          chunks.push(event.data);
          size += event.data.size;
        }
        if (size > 25 * 1024 * 1024) {
          status('Maximum attachment size is 25 MB.');
          finishRecording(true);
        }
      };
      recording.onerror = () => {
        status('Recording failed. Please try again.');
        finishRecording(true);
      };
      recording.onstop = async () => {
        clearTimeout(recordTimer);
        clearInterval(recordProgressTimer);
        stream.getTracks().forEach((t) => t.stop());
        if (recorder === recording) recorder = null;
        if (recordGesture === gesture) {
          recordGesture = null;
          recordPreview.poster = gesture.poster || '';
          recordPreview.srcObject = null;
          recordPreview.load();
          recordFrame.hidden = gesture.cancelled || !video;
          recordPreview.hidden = recordFrame.hidden;
          el('msgSendState').textContent = '';
          paintRecordButtons();
          scheduleInputFit();
        }
        const miniFrame = el('miniRecordFrame');
        const miniStatus = el('miniRecordStatus');
        const miniPreview = el('miniRecordPreview');
        if (miniFrame) miniFrame.hidden = true;
        if (miniStatus) miniStatus.hidden = true;
        if (miniPreview) miniPreview.srcObject = null;
        if (gesture.cancelled || room !== gesture.roomId || generation !== gesture.gen || (!active() && !miniActive())) return;
        const blob = new Blob(chunks, { type: mime.split(';')[0] });
        if (!blob.size) {
          recordFrame.hidden = true;
          recordPreview.hidden = true;
          status('Recording was empty. Try again.');
          return;
        }
        recordUploading = true;
        el('msgSendState').textContent = 'Sending recording...';
        try {
          const extension = mime.includes('mp4') ? '.mp4' : mime.includes('ogg') ? '.ogg' : '.webm';
          const file = new File([blob], (video ? 'video-' : 'voice-') + Date.now() + extension, { type: blob.type });
          file.chatPoster = gesture.poster;
          const uploaded=await upload(file);
          if(!uploaded)return;
        } catch (error) {
          status(error.message);
        } finally {
          recordUploading = false;
          recordFrame.hidden = true;
          recordPreview.hidden = true;
          if(!pending)el('msgSendState').textContent = '';
        }
      };
      recording.start(250);
      const startedAt = performance.now();
      const tick = () => {
        if (recordGesture !== gesture || gesture.cancelled) return;
        const elapsed = (performance.now() - startedAt) / 1000;
        const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
        const ss = String(Math.floor(elapsed % 60)).padStart(2, '0');
        const frac = String(Math.floor((elapsed % 1) * 10));
        if (gesture.locked)
          el('msgSendState').textContent =
            (video ? 'Video locked · ' : 'Audio locked · ') +
            mm +
            ':' +
            ss +
            ',' +
            frac +
            ' · Delete or send';
        else
          el('msgSendState').textContent =
            (video ? 'Recording video · ' : 'Recording · ') +
            mm +
            ':' +
            ss +
            ',' +
            frac +
            ' · Slide up to lock, release to send';
        if (video) {
          recordFrame.style.setProperty('--record-progress', Math.min(60, elapsed) * 6 + 'deg');
          recordFrame.setAttribute('aria-valuenow', String(Math.floor(elapsed)));
        }
        if (miniActive()) {
          const miniStatus = el('miniRecordStatus');
          const miniFrame = el('miniRecordFrame');
          const miniText = el('miniRecordText');
          const miniPreview = el('miniRecordPreview');
          if (miniStatus) miniStatus.hidden = false;
          if (miniText) {
            miniText.textContent =
              (video ? (gesture.locked ? 'Video locked · ' : 'Recording video · ') : (gesture.locked ? 'Audio locked · ' : 'Recording audio · ')) +
              mm +
              ':' +
              ss +
              ',' +
              frac;
          }
          if (video) {
            if (miniFrame) miniFrame.hidden = false;
            if (miniPreview && miniPreview.srcObject !== stream) {
              miniPreview.srcObject = stream;
              miniPreview.play().catch(() => {});
            }
          } else {
            if (miniFrame) miniFrame.hidden = true;
          }
        }
      };
      tick();
      recordProgressTimer = setInterval(tick, 100);
      paintRecordButtons();
      if (video) {
        recordPreview.poster = '';
        recordPreview.srcObject = stream;
        recordPreview.hidden = false;
        recordFrame.hidden = false;
        recordPreview.play().catch(() => {});
        scheduleInputFit();
        if (miniActive()) {
          const miniFrame = el('miniRecordFrame');
          const miniPreview = el('miniRecordPreview');
          if (miniFrame) miniFrame.hidden = false;
          if (miniPreview && miniPreview.srcObject !== stream) {
            miniPreview.srcObject = stream;
            miniPreview.play().catch(() => {});
          }
        }
      }
      if(video)recordTimer = setTimeout(() => finishRecording(), 60000);
      if(gesture.released&&!gesture.locked)finishRecording(false);
    } catch (error) {
      gesture.awaitingPermission = false;
      stream?.getTracks().forEach((t) => t.stop());
      if (recordGesture === gesture) {
        status(error.name==='NotAllowedError'?'Allow microphone'+(video?' and camera':'')+' access in your browser settings.':error.name==='NotFoundError'?'No microphone'+(video?' or camera':'')+' was found.':error.message || 'Camera or microphone unavailable.');
        finishRecording(true);
      }
    }
  }
  function onRecordPointerDown(event) {
    if (event.button != null && event.button !== 0) return;
    event.preventDefault();
    if (recordGesture?.locked) {
      finishRecording(false);
      return;
    }
    if (recordGesture||recordPress||recordUploading||busy) return;
    try{(event.currentTarget||recordButton).setPointerCapture?.(event.pointerId);}catch{}
    const press={pointerId:event.pointerId,x:event.clientX,y:event.clientY,started:false};
    recordPress=press;
    press.timer=setTimeout(()=>{
      if(recordPress!==press)return;
      if(!ready||!room){recordPress=null;status('Open a connected conversation before recording.');return;}
      press.started=true;
      startRecording(recordMode,press.pointerId,press.x,press.y);
    },200);
  }
  function onRecordPointerMove(event) {
    const press=recordPress;
    if(press&&!press.started&&press.pointerId===event.pointerId&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>56){
      clearTimeout(press.timer);press.started=true;startRecording(recordMode,press.pointerId,press.x,press.y);
    }
    const gesture = recordGesture;
    if (!gesture || gesture.locked) return;
    if (gesture.pointerId != null && event.pointerId !== gesture.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (Math.hypot(dx,dy)>56) {
      gesture.locked = true;
      paintRecordButtons();
      el('msgSendState').textContent =
        (gesture.mode === 'video' ? 'Video locked' : 'Audio locked') + ' · Delete or send';
    }
  }
  function onRecordPointerUp(event) {
    if(recordPress){
      if(event.pointerId!==recordPress.pointerId)return;
      const press=recordPress;recordPress=null;clearTimeout(press.timer);
      if(!press.started){recordMode=recordMode==='audio'?'video':'audio';paintRecordButtons();return;}
    }
    const gesture = recordGesture;
    if (!gesture) return;
    if (gesture.pointerId != null && event.pointerId !== gesture.pointerId) return;
    if (gesture.awaitingPermission) {gesture.released=true;return;}
    if (gesture.locked) return;
    finishRecording(false);
  }
  recordButton.addEventListener('pointerdown', onRecordPointerDown);
  recordButton.addEventListener('pointermove', onRecordPointerMove);
  recordButton.addEventListener('pointerup', onRecordPointerUp);
  recordButton.addEventListener('pointercancel', () => {
    if (!recordGesture?.locked) cancelRecording();
  });
  const miniMicBtn = el('miniMic');
  if (miniMicBtn) {
    miniMicBtn.addEventListener('pointerdown', onRecordPointerDown);
    miniMicBtn.addEventListener('pointermove', onRecordPointerMove);
    miniMicBtn.addEventListener('pointerup', onRecordPointerUp);
    miniMicBtn.addEventListener('pointercancel', () => {
      if (!recordGesture?.locked) cancelRecording();
    });
  }
  recordButton.addEventListener('contextmenu', (event) => event.preventDefault());
  recordButton.addEventListener('keydown', (event) => {
    if ([' ', 'Enter'].includes(event.key)) {
      event.preventDefault();
      if (!event.repeat) {
        if (recordGesture?.locked) finishRecording(false);
        else if (!recordGesture) startRecording(recordMode);
      }
    } else if (event.key === 'Escape') cancelRecording();
  });
  recordButton.addEventListener('keyup', (event) => {
    if([' ','Enter'].includes(event.key)&&recordGesture&&!recordGesture.locked){
      if(recordGesture.awaitingPermission)recordGesture.released=true;
      else finishRecording(false);
    }
  });
  window.addEventListener('blur', interruptRecording);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && recordGesture) cancelRecording();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') interruptRecording();
  });
  const miniCancelBtn = el('miniCancelRecord');
  if (miniCancelBtn) miniCancelBtn.onclick = () => cancelRecording();
  const miniSendBtn = el('miniSendRecord');
  if (miniSendBtn) miniSendBtn.onclick = () => finishRecording(false);
  paintRecordButtons();
  async function showInfo(tab = infoTab || 'members') {
    if (!room) return;
    if (!['members', 'media', 'files', 'links'].includes(tab)) tab = 'members';
    infoTab = tab;
    rightMode = 'info';
    panel('right', true);
    el('msgRightTitle').textContent = 'Info';
    el('msgInfoContent').hidden = false;
    el('msgSearchContent').hidden = true;
    const selected = data.rooms.find((r) => r.id === room);
    if (!selected) return;
    const id = room;
    let members = membersCache.get(id);
    if (!members) {
      const result = await request('members', { roomId: id });
      members = result.members;
      membersCache.set(id, members);
    }
    if (id !== room || rightMode !== 'info') return;
    const rows = [
      ...(historyCache.get(room + ':personal')?.rows || []),
      ...(historyCache.get(room + ':learning')?.rows || []),
    ];
    let extra = '';
    if (tab === 'members')
      extra =
        '<div class="chat-info-members"><h3>Members \u00b7 ' +
        members.length +
        '</h3><label class="chat-search">' +
        icon('search') +
        '<input type="search" id="msgMemberSearch" placeholder="Name" aria-label="Search members"></label>' +
        members
          .map(
            (m) =>
              '<div class="chat-member" data-member-name="' +
              escape(m.name.toLocaleLowerCase()) +
              '">' +
              avatar(m.name, false, m.id) +
              '<span><strong>' +
              escape(m.name) +
              '</strong><small>' +
              escape(m.role) +
              '</small></span></div>',
          )
          .join('') +
        '</div>';
    else {
      const attachments = rows
        .filter((m) => !m.deleted)
        .flatMap((m) => m.files || [])
        .filter((f) =>
          tab === 'media'
            ? /^(image|audio|video)\//.test(f.mime)
            : tab === 'files'
              ? !/^(image|audio|video)\//.test(f.mime)
              : false,
        );
      const links =
        tab === 'links'
          ? rows.filter((m) => !m.deleted).flatMap((m) => m.text.match(/https?:\/\/[^\s<>]+/g) || [])
          : [];
      extra =
        '<p class="chat-empty">From loaded messages</p>' +
        attachments.map(attachment).join('') +
        links
          .map(
            (url) =>
              '<a class="chat-file" target="_blank" rel="noopener" href="' + escape(url) + '">' + escape(url) + '</a>',
          )
          .join('');
    }
    el('msgInfoContent').innerHTML =
      '<div class="chat-info-profile">' +
      avatar(selected.title, isGroupChat(selected), isGroupChat(selected) ? selected.id : selected.peerId) +
      '<h3>' +
      escape(selected.title) +
      '</h3><small>' +
      escape(isGroupChat(selected) ? members.length + ' members' : 'Private conversation') +
      '</small>' +
      (selected.kind === 'circle' && selected.restrictions
        ? '<p class="chat-group-limits">Send: ' +
          escape(selected.restrictions.send) +
          ' · Invite: ' +
          escape(selected.restrictions.invite) +
          ' · Media: ' +
          escape(selected.restrictions.media) +
          '</p>'
        : '') +
      '</div><div class="chat-info-tabs">' +
      ['members', 'media', 'files', 'links']
        .map(
          (t) =>
            '<button type="button" data-info-tab="' +
            t +
            '"' +
            (t === tab ? ' class="on" aria-current="page"' : '') +
            '>' +
            (t === 'members' ? 'Members' : t[0].toUpperCase() + t.slice(1)) +
            '</button>',
        )
        .join('') +
      '</div><label class="chat-setting-row"><span>Mute notifications</span><input id="msgMute" type="checkbox" ' +
      (selected.muted ? 'checked' : '') +
      '></label>' +
      (selected.access && !selected.access.protected
        ? '<button type="button" class="chat-link danger" data-relation="' +
          (selected.access.blockedByMe ? 'unblock' : 'block') +
          '">' +
          (selected.access.blockedByMe ? 'Unblock' : 'Block user') +
          '</button>'
        : '') +
      extra;
    if (isGroupChat(selected) && (reviewer() || String(selected.ownerId) === String(account)))
      el('msgInfoContent')
        .querySelector('.chat-info-profile')
        .insertAdjacentHTML(
          'beforeend',
          '<button type="button" class="chat-link" data-avatar-upload="' +
            escape(selected.id) +
            '">Upload group photo</button>',
        );
    if (selected.kind === 'direct')
      el('msgInfoContent')
        .querySelector('.chat-info-profile')
        .insertAdjacentHTML(
          'beforeend',
          '<div class="chat-profile-details" data-profile-details-subject="' + escape(selected.peerId) + '"></div>',
        );
    el('msgMute').onchange = async (event) => {
      try {
        const result = await request('mute', { roomId: id, muted: event.target.checked });
        upsertRoom(result.room);
      } catch (error) {
        status(error.message);
      }
    };
    el('msgMemberSearch')?.addEventListener('input', (event) => {
      const q = event.target.value.toLocaleLowerCase();
      el('msgInfoContent')
        .querySelectorAll('[data-member-name]')
        .forEach((n) => (n.hidden = !n.dataset.memberName.includes(q)));
    });
    icons();
    scheduleProfiles();
  }
  function showSearch() {
    if (!room) return;
    if (prefs.right && rightMode === 'search' && !el('msgRight').hidden) {
      rightMode = '';
      panel('right', false);
      scheduleRead();
      return;
    }
    rightMode = 'search';
    panel('right', true);
    el('msgRightTitle').textContent = 'Search';
    el('msgInfoContent').hidden = true;
    el('msgSearchContent').hidden = false;
    if (!el('msgSearchOptions')) {
      el('msgTextSearch')
        .closest('label')
        .insertAdjacentHTML(
          'afterend',
          '<div id="msgSearchOptions" class="chat-search-options"><label><span>Mode</span><select id="msgSearchMode" aria-label="Search mode"><option value="prefix">Words</option><option value="exact">Exact phrase</option></select></label><label class="chat-mute-choice"><span>Case sensitive</span><input id="msgSearchCase" type="checkbox"></label></div>',
        );
      el('msgSearchMode').onchange = () => search().catch((error) => status(error.message));
      el('msgSearchCase').onchange = () => search().catch((error) => status(error.message));
    }
    el('msgTextSearch').focus();
  }
  function chatSearchRanges(text) {
    const query = el('msgTextSearch').value.trim().slice(0, 120);
    if (!query) return [];
    const mode = el('msgSearchMode')?.value || 'prefix';
    const sensitive = !!el('msgSearchCase')?.checked;
    const ranges = [];
    if (mode === 'prefix') {
      const terms = (query.match(/[\p{L}\p{N}_]+/gu) || []).map(term => sensitive ? term : term.toLocaleLowerCase());
      for (const word of text.matchAll(/[\p{L}\p{N}_]+/gu)) {
        const value = sensitive ? word[0] : word[0].toLocaleLowerCase();
        if (terms.some(term => value.startsWith(term))) ranges.push([word.index, word.index + word[0].length]);
        if (ranges.length >= 1000) break;
      }
    } else if (mode === 'exact') {
      const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      try {
        for (const match of text.matchAll(new RegExp(pattern, sensitive ? 'g' : 'gi'))) {
          if (match[0]) ranges.push([match.index, match.index + match[0].length]);
          if (ranges.length >= 1000) break;
        }
      } catch {}
    }
    return ranges;
  }
  function chatSearchSnippet(text) {
    const first = chatSearchRanges(text)[0]?.[0] || 0;
    const start = Math.max(0, first - 60), end = Math.min(text.length, start + 240);
    const snippet = text.slice(start, end);
    let html = start ? '…' : '', offset = 0;
    for (const [from, to] of chatSearchRanges(snippet)) {
      html += escape(snippet.slice(offset, from)) + '<mark class="chat-search-highlight">' + escape(snippet.slice(from, to)) + '</mark>';
      offset = to;
    }
    return html + escape(snippet.slice(offset)) + (end < text.length ? '…' : '');
  }
  function highlightChatSearch(root = timeline) {
    root.querySelectorAll('mark.chat-search-highlight').forEach(mark => {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent.normalize();
    });
    root.querySelectorAll('.chat-message-text').forEach(text => {
      const ranges = chatSearchRanges(text.textContent);
      const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
      const parts = [];
      let part, offset = 0;
      while ((part = walker.nextNode())) {
        parts.push({node:part,offset,length:part.length});
        offset += part.length;
      }
      for (const {node,offset,length} of parts) {
        // Work backwards so earlier offsets remain valid within this text node.
        for (const [from, to] of ranges.slice().reverse()) {
          if (to <= offset || from >= offset + length) continue;
          const range = document.createRange();
          range.setStart(node, Math.max(0, from - offset));
          range.setEnd(node, Math.min(length, to - offset));
          const mark = document.createElement('mark');mark.className = 'chat-search-highlight';
          range.surroundContents(mark);
        }
      }
    });
  }
  async function search(older = false) {
    const q = el('msgTextSearch').value.trim(),
      id = room,
      c = kind,
      token = ++searchToken,
      searchMode = el('msgSearchMode')?.value || 'prefix',
      caseSensitive = !!el('msgSearchCase')?.checked;
    el('msgSearchMore').hidden = true;
    highlightChatSearch();
    if (!q) {
      el('msgSearchResults').replaceChildren();
      return;
    }
    const result = await request('history', {
      roomId: id,
      category: c,
      q,
      searchMode,
      caseSensitive,
      ...(older ? { before: searchBefore } : {}),
    });
    if (token !== searchToken || id !== room || q !== el('msgTextSearch').value.trim()) return;
    const html = [...result.messages]
      .reverse()
      .map(
        (m) =>
          '<button type="button" class="chat-search-result" data-search-id="' +
          m.id +
          '"><strong>' +
          escape(m.sender) +
          '</strong>' +
          chatSearchSnippet(m.text) +
          '<small>' +
          escape(stamp(m.createdMs || m.created * 1000)) +
          '</small></button>',
      )
      .join('');
    if (older) el('msgSearchResults').insertAdjacentHTML('beforeend', html);
    else el('msgSearchResults').innerHTML = html || '<div class="chat-empty">No matches.</div>';
    searchBefore = result.messages[0]?.id || 0;
    el('msgSearchMore').hidden = !result.more;
  }
  let messageFocusTimer;
  function clearMessageFocus() {
    clearTimeout(messageFocusTimer);
    timeline.querySelectorAll('.is-focused').forEach((node) => node.classList.remove('is-focused'));
    timeline.querySelectorAll('mark.chat-quote-highlight').forEach((node) => node.replaceWith(...node.childNodes));
  }
  function highlightQuote(node, quote) {
    const text = node.querySelector('.chat-message-text');
    if (!text || !quote) return;
    const start = text.textContent.indexOf(quote);
    if (start < 0) return;
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT),
      parts = [];
    let part,
      offset = 0;
    while ((part = walker.nextNode())) {
      const end = offset + part.length;
      if (end > start && offset < start + quote.length)
        parts.push({
          node: part,
          start: Math.max(0, start - offset),
          end: Math.min(part.length, start + quote.length - offset),
        });
      offset = end;
    }
    for (const p of parts) {
      const range = document.createRange();
      range.setStart(p.node, p.start);
      range.setEnd(p.node, p.end);
      const mark = document.createElement('mark');
      mark.className = 'chat-quote-highlight';
      range.surroundContents(mark);
    }
  }
  timeline.addEventListener('click', clearMessageFocus);
  async function focusMessage(id, category = kind, quote = '', fromSearch = false) {
    if (category !== kind) {
      kind = category;
      badge();
    }
    let node = timeline.querySelector('[data-msg-id="' + id + '"]');
    if (!node) {
      await history({ before: id + 1 });
      node = timeline.querySelector('[data-msg-id="' + id + '"]');
    }
    if (!node) {
      status('Original message unavailable.');
      return;
    }
    stickBottom = false;
    rightMode = '';
    if (innerWidth <= 700) panel('right', false);
    clearMessageFocus();
    node.classList.add('is-focused');
    highlightQuote(node, quote);
    if (fromSearch) highlightChatSearch(node);
    messageFocusTimer = setTimeout(clearMessageFocus, 1500);
    node.scrollIntoView({ block: 'center' });
    node.focus({ preventScroll: true });
    scheduleRead();
  }
  el('msgTextSearch').oninput = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => search().catch((error) => status(error.message)), 220);
  };
  el('msgSearchMore').onclick = () => search(true).catch((error) => status(error.message));
  function dialog(title, html, submit) {
    const node = document.createElement('dialog');
    node.className = 'chat-dialog';
    node.style.maxWidth = '520px';
    node.innerHTML =
      '<header class="chat-dialog-head"><h2>' +
      escape(title) +
      '</h2><button type="button" class="chat-icon" data-msg-close title="Close" aria-label="Close">' +
      icon('x') +
      '</button></header><form>' +
      html +
      '<p role="status"></p>' +
      (submit ? '<button type="submit" class="primary">' + escape(title) + '</button>' : '') +
      '</form>';
    node.querySelector('[data-msg-close]').onclick = () => node.close();
    node.onclose = () => node.remove();
    if (submit)
      node.querySelector('form').onsubmit = async (event) => {
        event.preventDefault();
        const button = node.querySelector('[type=submit]');
        button.disabled = true;
        try {
          await submit(new FormData(event.target));
          node.close();
        } catch (error) {
          node.querySelector('[role=status]').textContent = error.message;
        } finally {
          button.disabled = false;
        }
      };
    document.body.append(node);
    node.showModal();
    icons();
    return node;
  }
  function conversationChooser(title, onChoose, details = '', onlyPerson = '') {
    if (!ready) {
      connect();
      status('Wait for the connection, then open New chat.');
      return;
    }
    const contactMap = new Map();
    for (const c of data.contacts) {
      contactMap.set(String(c.id), { ...c, role: c.role || 'Contact' });
    }
    for (const r of data.rooms) {
      if (r.kind === 'direct' && r.peerId && r.access?.state === 'accepted' && !r.access.blocked) {
        const sid = String(r.peerId);
        const existing = contactMap.get(sid);
        contactMap.set(sid, {
          id: r.peerId,
          name: existing?.name || r.title,
          role: existing?.role || r.peerRole || 'Contact',
          ...existing,
        });
      }
    }
    const groupMap = new Map();
    for (const g of data.groups) {
      groupMap.set(String(g.id), g);
    }
    const rows = [
      ...[...groupMap.values()].map((g) => ({ id: g.id, name: g.title, kind: 'group', role: 'Group chat' })),
      ...[...contactMap.values()].map((p) => ({ ...p, kind: 'direct' })),
    ].filter((p) => !onlyPerson || (p.kind === 'direct' && String(p.id) === String(onlyPerson)));
    const node = dialog(
      title,
      details +
        '<label class="chat-search"><input id="msgContactSearch" type="search" placeholder="Name, full email or login" aria-label="Search contacts"></label><button type="button" class="chat-link" data-find-person' +
        (onlyPerson ? ' hidden' : '') +
        '>' +
        icon('search') +
        ' Find by email or login</button><div class="chat-new-list"></div>',
    );
    const paint = () => {
      node.querySelector('.chat-new-list').innerHTML = rows
        .map(
          (r, i) =>
            '<button type="button" class="chat-contact" data-contact-index="' +
            i +
            '">' +
            avatar(r.name, r.kind === 'group', r.kind === 'group' ? 'group:' + r.id : r.id) +
            '<span>' +
            escape(r.name) +
            '<small>' +
            escape(r.role) +
            '</small></span></button>',
        )
        .join('');
      scheduleProfiles();
    };
    paint();
    node.querySelector('#msgContactSearch').placeholder = 'Name, email, login or @username';
    node.querySelector('[data-find-person]').lastChild.textContent = ' Find by email, login or @username';
    node.querySelector('#msgContactSearch').oninput = (event) => {
      const q = event.target.value.toLocaleLowerCase();
      node
        .querySelectorAll('[data-contact-index]')
        .forEach((n) => (n.hidden = !rows[Number(n.dataset.contactIndex)].name.toLocaleLowerCase().includes(q)));
    };
    node.querySelector('[data-find-person]').onclick = async (event) => {
      if (onlyPerson) return;
      event.currentTarget.disabled = true;
      try {
        const result = await request('lookup', { query: node.querySelector('#msgContactSearch').value });
        if (!node.open) return;
        if (!result.person) {
          node.querySelector('[role=status]').textContent = 'No account found.';
          return;
        }
        let index = rows.findIndex((r) => r.kind === 'direct' && String(r.id) === String(result.person.id));
        if (index < 0) {
          rows.push({ ...result.person, kind: 'direct' });
          index = rows.length - 1;
        }
        paint();
        node
          .querySelectorAll('[data-contact-index]')
          .forEach((b) => (b.hidden = Number(b.dataset.contactIndex) !== index));
        node.querySelector('[role=status]').textContent = '';
        icons();
      } catch (error) {
        node.querySelector('[role=status]').textContent = error.message;
      } finally {
        node.querySelector('[data-find-person]').disabled = false;
      }
    };
    node.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      node.querySelector('[data-find-person]').click();
    };
    node.querySelector('.chat-new-list').onclick = async (event) => {
      const button = event.target.closest('[data-contact-index]');
      if (!button) return;
      button.disabled = true;
      try {
        const row = rows[Number(button.dataset.contactIndex)],
          result = await request(
            'open',
            row.kind === 'group' ? { kind: 'group', groupId: row.id } : { kind: 'direct', accountId: row.id },
          );
        upsertRoom(result.room);
        await onChoose(result);
        node.close();
      } catch (error) {
        node.querySelector('[role=status]').textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
  }
  function newChat() {
    conversationChooser('New chat', async (result) => {
      kind = 'personal';
      await openRoom(result.roomId);
    });
    const open = document.querySelector('dialog.chat-dialog[open]');
    open
      ?.querySelector('form')
      ?.insertAdjacentHTML(
        'afterbegin',
        '<button type="button" class="chat-link" data-new-create-group>' +
          icon('users-round') +
          ' Create group</button>',
      );
    window.lucide?.createIcons({ nameAttr: 'data-chat-icon', root: open });
    open?.querySelector('[data-new-create-group]')?.addEventListener('click', () => {
      open.close();
      createGroupChat();
    });
  }
  function createGroupChat() {
    const contactMap = new Map();
    for (const c of data.contacts) {
      contactMap.set(String(c.id), { ...c, role: c.role || 'Contact' });
    }
    for (const r of data.rooms) {
      if (r.kind === 'direct' && r.peerId && r.access?.state === 'accepted' && !r.access.blocked) {
        const sid = String(r.peerId);
        const existing = contactMap.get(sid);
        contactMap.set(sid, {
          id: r.peerId,
          name: existing?.name || r.title,
          role: existing?.role || r.peerRole || 'Contact',
          ...existing,
        });
      }
    }
    const people = [...contactMap.values()].filter((p) => String(p.id) !== String(account));
    if (!people.length) {
      status('Add contacts before creating a group.');
      return;
    }
    const node = dialog(
      'Create group',
      '<label>Group name<input name="title" required maxlength="80" placeholder="Group name"></label>' +
        '<div class="chat-limit-row"><span class="chat-limit-label">Who can send messages</span><div class="chat-switch-group" role="radiogroup" aria-label="Who can send messages"><label class="chat-switch-btn"><input type="radio" name="send" value="everyone" required checked><span>Everyone</span></label><label class="chat-switch-btn"><input type="radio" name="send" value="admins" required><span>Admins only</span></label></div></div>' +
        '<div class="chat-limit-row"><span class="chat-limit-label">Who can add members</span><div class="chat-switch-group" role="radiogroup" aria-label="Who can add members"><label class="chat-switch-btn"><input type="radio" name="invite" value="everyone" required checked><span>Everyone</span></label><label class="chat-switch-btn"><input type="radio" name="invite" value="admins" required><span>Admins only</span></label></div></div>' +
        '<div class="chat-limit-row"><span class="chat-limit-label">Who can send media</span><div class="chat-switch-group" role="radiogroup" aria-label="Who can send media"><label class="chat-switch-btn"><input type="radio" name="media" value="everyone" required checked><span>Everyone</span></label><label class="chat-switch-btn"><input type="radio" name="media" value="admins" required><span>Admins only</span></label></div></div>' +
        '<label class="chat-search"><input id="msgCreateGroupSearch" type="search" placeholder="Filter members" aria-label="Filter members"></label>' +
        '<div class="chat-new-list chat-create-group-list">' +
        people
          .map(
            (p) =>
              '<label class="chat-contact chat-create-member" data-member-name="' +
              escape((p.name + ' ' + (p.role || '')).toLocaleLowerCase()) +
              '"><input type="checkbox" name="member" value="' +
              escape(p.id) +
              '">' +
              avatar(p.name, false, p.id) +
              '<span>' +
              escape(p.name) +
              '<small>' +
              escape(p.role || 'Contact') +
              '</small></span></label>',
          )
          .join('') +
        '</div>',
      async (form) => {
        const title = String(form.get('title') || '').trim();
        const memberIds = form.getAll('member').map(String);
        if (!memberIds.length) throw Error('Choose at least one member.');
        const restrictions = {
          send: String(form.get('send') || ''),
          invite: String(form.get('invite') || ''),
          media: String(form.get('media') || ''),
        };
        if (![restrictions.send, restrictions.invite, restrictions.media].every((v) => ['everyone', 'admins'].includes(v)))
          throw Error('Choose every group restriction.');
        const result = await request('create-group', { title, memberIds, restrictions });
        if (result.room) upsertRoom(result.room);
        kind = 'personal';
        listMode = 'chats';
        await openRoom(result.roomId);
      },
    );
    node.classList.add('chat-create-group-dialog');
    node.querySelector('#msgCreateGroupSearch').oninput = (event) => {
      const q = event.target.value.toLocaleLowerCase();
      node.querySelectorAll('[data-member-name]').forEach((row) => (row.hidden = !row.dataset.memberName.includes(q)));
    };
    scheduleProfiles();
  }
  async function setRoomSettings(id, patch) {
    const result = await request('room-settings', { roomId: id, ...patch });
    upsertRoom(result.room);
    badge();
    paintRooms();
    return result;
  }
  function managedDialog(title, html, submit) {
    const node = dialog(title, html, submit);
    node.classList.add('chat-manage-dialog');
    node.addEventListener('click', (event) => {
      if (event.target !== node) return;
      const r = node.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
        node.close();
    });
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'chat-link';
    cancel.textContent = 'Cancel';
    cancel.onclick = () => node.close();
    node.querySelector('form').append(cancel);
    return node;
  }
  function muteRoom(row, until = false) {
    if (until) {
      managedDialog(
        'Mute until…',
        '<label>Date and time<input type="datetime-local" name="until" required></label>',
        async (form) => {
          const deadline = new Date(String(form.get('until'))).getTime();
          if (!Number.isFinite(deadline) || deadline <= Date.now()) throw Error('Choose a future date and time.');
          await setRoomSettings(row.id, { muteUntil: deadline });
        },
      );
      return;
    }
    const options = [
      [3600000, 'For 1 hour'],
      [14400000, 'For 4 hours'],
      [28800000, 'For 8 hours'],
      [86400000, 'For 1 day'],
      [259200000, 'For 3 days'],
      [-1, 'Forever'],
      [0, 'Unmute'],
    ];
    const node = managedDialog(
      'Notifications',
      options
        .map(
          ([value, label]) =>
            '<label class="chat-mute-choice"><span>' +
            label +
            '</span><input type="radio" name="duration" value="' +
            value +
            '"' +
            (value === -1 ? ' checked' : '') +
            '></label>',
        )
        .join('') +
        '<button type="button" class="chat-link" data-mute-until>' +
        icon('clock') +
        ' Mute until…</button>',
      async (form) => {
        const duration = Number(form.get('duration'));
        await setRoomSettings(row.id, { muteUntil: duration > 0 ? Date.now() + duration : duration });
      },
    );
    node.querySelector('[data-mute-until]').onclick = () => {
      node.close();
      muteRoom(row, true);
    };
    node.querySelector('[type=submit]').textContent = 'Apply';
    const selected =
      row.muteUntil === -1 || (row.muteUntil === undefined && row.muted)
        ? -1
        : row.muteUntil > Date.now()
          ? options
              .filter(([value]) => value > 0)
              .sort(
                ([a], [b]) => Math.abs(a - (row.muteUntil - Date.now())) - Math.abs(b - (row.muteUntil - Date.now())),
              )[0][0]
          : 0;
    node.querySelector('input[value="' + selected + '"]').checked = true;
  }
  function folderRoom(row) {
    const folders = data.folders || [],
      node = managedDialog(
        'Add to folder',
        folders
          .map(
            (f) =>
              '<label class="chat-mute-choice"><span>' +
              escape(f.name) +
              '</span><input type="checkbox" name="folder" value="' +
              escape(f.id) +
              '"' +
              (f.roomIds.includes(row.id) ? ' checked' : '') +
              '></label>',
          )
          .join('') + '<label>New folder<input name="name" maxlength="60" placeholder="Folder name"></label>',
        async (form) => {
          const selected = new Set(form.getAll('folder'));
          for (const f of folders) {
            const included = f.roomIds.includes(row.id);
            if (included !== selected.has(f.id)) {
              const result = await request('folders', {
                op: 'save',
                id: f.id,
                name: f.name,
                roomIds: selected.has(f.id) ? [...f.roomIds, row.id] : f.roomIds.filter((id) => id !== row.id),
              });
              data.folders = result.folders;
            }
          }
          const name = String(form.get('name') || '').trim();
          if (name) {
            const result = await request('folders', { op: 'save', id: crypto.randomUUID(), name, roomIds: [row.id] });
            data.folders = result.folders;
          }
          paintRooms();
        },
      );
    node.querySelector('[type=submit]').textContent = 'Save';
  }
  function clearConversation(row, deleteChat = false) {
    const both = row.kind === 'direct' || reviewer(),
      node = managedDialog(
        deleteChat ? 'Delete chat' : 'Clear history',
        '<p>' +
          escape(
            deleteChat
              ? 'Delete this conversation and block ' + row.title + '?'
              : 'Clear all personal messages in this conversation?',
          ) +
          '</p>' +
          (both
            ? '<label class="chat-mute-choice"><span>' +
              escape(row.kind === 'direct' ? 'Delete for me and ' + row.title : 'Delete for all group members') +
              '</span><input type="checkbox" name="everyone"></label>'
            : '') +
          '<small>Study alerts are kept.</small>',
        async (form) => {
          const result = await request('clear-history', { roomId: row.id, everyone: form.has('everyone'), deleteChat });
          receive({ type: 'history-cleared', ...result });
          try {
            localStorage.removeItem('english-chat-draft-v1:' + account + ':' + row.id);
          } catch {}
        },
      );
    node.querySelector('[type=submit]').textContent = deleteChat ? 'Delete' : 'Clear';
  }
  async function soundRoom(row) {
    const choices = window.NotificationSounds?.list?.() || [],
      node = managedDialog(
        'Notification sound',
        '<label>Sound<select name="sound"><option value="">Default sound</option>' +
          choices
            .map(
              (s) =>
                '<option value="' +
                escape(s.id) +
                '"' +
                (s.id === row.sound ? ' selected' : '') +
                '>' +
                escape(s.name) +
                '</option>',
            )
            .join('') +
          '</select></label><div class="sound-actions"><button type="button" data-sound-preview class="btn">Preview</button></div><p class="hint" data-sound-status role="status"></p>',
        async (form) => {
          await setRoomSettings(row.id, { sound: String(form.get('sound')) });
        },
      );
    node.querySelector('[type=submit]').textContent = 'Save';
    const select = node.querySelector('[name=sound]'),
      statusNode = node.querySelector('[data-sound-status]');
    const preview = async () => {
      const id = String(select.value || '');
      try {
        await window.NotificationSounds?.unlock?.();
        if (!id) await window.NotificationSounds?.play?.(true);
        else await window.NotificationSounds?.playFor?.(id, true);
        if (statusNode) statusNode.textContent = '';
      } catch (error) {
        if (statusNode) statusNode.textContent = error.message || 'Preview unavailable.';
      }
    };
    select?.addEventListener('change', () => {
      preview().catch(() => {});
    });
    node.querySelector('[data-sound-preview]')?.addEventListener('click', () => {
      preview().catch(() => {});
    });
  }
  function openChatWindow(row) {
    const url = new URL(location.href);
    url.searchParams.set('chatWindow', row.id);
    url.hash = '';
    const popup = window.open(
      url.href,
      'english-chat-' + row.id.replace(/[^a-z0-9]/gi, '_'),
      'popup,width=850,height=800',
    );
    if (!popup) status('The browser blocked the chat window.');
  }
  function roomMenu(row, x, y) {
    closeContext();
    let node = document.getElementById('chatRoomContext');
    if (!node) {
      node = document.createElement('div');
      node.id = 'chatRoomContext';
      node.className = 'chat-context chat-room-context';
      node.setAttribute('role', 'menu');
      document.body.append(node);
    }
    const limited = listMode === 'contacts' || kind === 'learning';
    const items = [
      ['window', 'external-link', 'Open in window'],
      ['pin', 'pin', row.pinOrder ? 'Unpin' : 'Pin'],
      ['up', 'arrow-up', 'Move pin up'],
      ['down', 'arrow-down', 'Move pin down'],
      ['mute', 'bell-off', 'Mute'],
      ['sound', 'music', 'Sound'],
      ...(limited
        ? []
        : [
            ['archive', 'archive', row.archived ? 'Unarchive' : 'Archive'],
            ['folder', 'folder-plus', 'Add to folder…'],
          ]),
      ...(listMode === 'chats' && kind === 'personal' && !row.personalHidden
        ? [['to-contacts', 'users-round', 'Move to Contacts']]
        : []),
      ['clear', 'eraser', 'Clear history'],
    ];
    if (isGroupChat(row) || !row.access?.protected) items.push(['delete', 'trash-2', 'Delete chat']);
    node.innerHTML = items
      .filter(([action]) => !['up', 'down'].includes(action) || row.pinOrder)
      .map(
        ([action, image, label]) =>
          '<button type="button" role="menuitem" data-room-action="' +
          action +
          '"' +
          (action === 'delete' ? ' class="danger"' : '') +
          '>' +
          icon(image) +
          '<span>' +
          label +
          '</span></button>',
      )
      .join('');
    node.hidden = false;
    icons();
    const box = node.getBoundingClientRect();
    node.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
    node.style.top = Math.max(8, Math.min(y, innerHeight - box.height - 8)) + 'px';
    node.onclick = async (event) => {
      const action = event.target.closest('[data-room-action]')?.dataset.roomAction;
      if (!action) return;
      node.hidden = true;
      try {
        if (action === 'window') openChatWindow(row);
        if (action === 'pin')
          await setRoomSettings(row.id, {
            pinOrder: row.pinOrder ? 0 : Math.max(0, ...data.rooms.map((r) => r.pinOrder || 0)) + 1,
          });
        if (action === 'up' || action === 'down') {
          const pins = data.rooms.filter((r) => r.pinOrder).sort((a, b) => a.pinOrder - b.pinOrder),
            at = pins.findIndex((r) => r.id === row.id),
            to = at + (action === 'up' ? -1 : 1);
          if (to >= 0 && to < pins.length) await reorderPin(row.id, pins[to].id);
        }
        if (action === 'mute') muteRoom(row);
        if (action === 'sound') await soundRoom(row);
        if (action === 'archive') await setRoomSettings(row.id, { archived: !row.archived });
        if (action === 'folder') folderRoom(row);
        if (action === 'to-contacts') await setRoomSettings(row.id, { personalHidden: true });
        if (action === 'clear' || action === 'delete') clearConversation(row, action === 'delete');
      } catch (error) {
        status(error.message);
      }
    };
    node.querySelector('button')?.focus();
  }
  async function reorderPin(source, target) {
    const pins = data.rooms.filter((r) => r.pinOrder).sort((a, b) => a.pinOrder - b.pinOrder),
      from = pins.findIndex((r) => r.id === source),
      to = pins.findIndex((r) => r.id === target);
    if (from < 0 || to < 0 || from === to) return;
    const [moved] = pins.splice(from, 1);
    pins.splice(to, 0, moved);
    for (let i = 0; i < pins.length; i++) await setRoomSettings(pins[i].id, { pinOrder: i + 1 });
  }
  el('msgRooms').addEventListener('contextmenu', async (event) => {
    const target = event.target.closest('[data-msg-room],[data-contact-id],[data-chat-group],[data-chat-folder]');
    if (!target) return;
    event.preventDefault();
    try {
      if (target.dataset.chatFolder) {
        const folder = data.folders?.find((f) => f.id === target.dataset.chatFolder);
        if (!folder) return;
        managedDialog(
          'Edit folder',
          '<label>Name<input name="name" maxlength="60" value="' +
            escape(folder.name) +
            '"></label><label class="chat-mute-choice"><span>Delete folder (keep chats)</span><input type="checkbox" name="remove"></label>',
          async (form) => {
            const result = await request('folders', {
              op: form.has('remove') ? 'delete' : 'save',
              id: folder.id,
              name: String(form.get('name')),
              roomIds: folder.roomIds,
            });
            data.folders = result.folders;
            if (chatListView === folder.id) chatListView = '';
            paintRooms();
          },
        );
        return;
      }
      let row = data.rooms.find(
        (r) =>
          r.id === target.dataset.msgRoom ||
          (target.dataset.contactId && String(r.peerId) === String(target.dataset.contactId)) ||
          (target.dataset.chatGroup && r.id === 'group:' + target.dataset.chatGroup),
      );
      if (!row) {
        const result = await request(
          'open',
          target.dataset.contactId
            ? { kind: 'direct', accountId: target.dataset.contactId }
            : { kind: 'group', groupId: Number(target.dataset.chatGroup) },
        );
        upsertRoom(result.room);
        row = result.room;
      }
      if (row) roomMenu(row, event.clientX, event.clientY);
    } catch (error) {
      status(error.message);
    }
  });
  el('msgRooms').addEventListener('dragstart', (event) => {
    const node = event.target.closest('[data-pin-order]');
    if (!node) return;
    draggedPin = node.dataset.msgRoom;
    event.dataTransfer.setData('application/x-chat-pin', draggedPin);
  });
  el('msgRooms').addEventListener('dragover', (event) => {
    if (draggedPin && event.target.closest('[data-pin-order]')) event.preventDefault();
  });
  el('msgRooms').addEventListener('drop', (event) => {
    if (!draggedPin) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.target.closest('[data-pin-order]')?.dataset.msgRoom,
      source = draggedPin;
    draggedPin = '';
    if (target) reorderPin(source, target).catch((error) => status(error.message));
  });
  el('msgRooms').addEventListener('dragend', () => {
    draggedPin = '';
  });
  el('msgRooms').addEventListener('click', async (event) => {
    const target = event.target.closest(
      '[data-chat-archive],[data-chat-folder],[data-chat-list-back],[data-chat-group],[data-chat-circle],[data-create-group],[data-contact-group-back],[data-contact-group-open]',
    );
    if (!target) return;
    try {
      if (target.hasAttribute('data-contact-group-back')) {
        contactGroupView = null;
        el('msgRoomSearch').value = '';
        paintRooms();
        return;
      }
      if (target.hasAttribute('data-create-group')) {
        createGroupChat();
        return;
      }
      if (target.dataset.chatCircle) {
        const result = await request('open', { kind: 'circle', roomId: target.dataset.chatCircle });
        upsertRoom(result.room);
        kind = 'personal';
        listMode = 'chats';
        await openRoom(result.roomId);
        return;
      }
      if (target.dataset.contactGroupOpen) {
        const result = await request('open', { kind: 'group', groupId: Number(target.dataset.contactGroupOpen) });
        upsertRoom(result.room);
        contactGroupView = null;
        kind = 'personal';
        listMode = 'chats';
        await openRoom(result.roomId);
        return;
      }
      if (target.dataset.chatGroup) {
        const groupId = Number(target.dataset.chatGroup);
        const result = await request('open', { kind: 'group', groupId });
        upsertRoom(result.room);
        const members = await request('members', { roomId: result.roomId });
        contactGroupView = {
          groupId,
          roomId: result.roomId,
          title: result.room?.title || data.groups.find((g) => g.id === groupId)?.title || 'Group',
          members: members.members || [],
        };
        listMode = 'contacts';
        el('msgRoomSearch').value = '';
        paintRooms();
        return;
      }
      chatListView = target.hasAttribute('data-chat-archive') ? 'archive' : target.dataset.chatFolder || '';
      listMode = 'chats';
      contactGroupView = null;
      el('msgRoomSearch').value = '';
      paintRooms();
    } catch (error) {
      status(error.message);
    }
  });
  document.addEventListener('pointerdown', (event) => {
    const node = document.getElementById('chatRoomContext');
    if (node && !node.contains(event.target)) node.hidden = true;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const node = document.getElementById('chatRoomContext');
      if (node) node.hidden = true;
    }
  });
  function forwardMessage(id) {
    const ids = Array.isArray(id) ? id : [id],
      messages = ids.map(findMessage).filter(Boolean);
    if (!messages.length || messages.some((m) => m.deleted || m.category !== 'personal')) return;
    const restricted = [...new Set(messages.map((m) => m.forwardTo).filter(Boolean))];
    if (restricted.length > 1 || restricted[0] === account) {
      status('Study references can only be forwarded to their teacher.');
      return;
    }
    const sourceRoomId = room,
      keys = messages.map(() => crypto.randomUUID());
    conversationChooser(
      'Forward message',
      async (result) => {
        const targetRoomId = result.roomId;
        const targetKey = targetRoomId + ':personal';
        const targetState = typeof historyCache !== 'undefined' ? historyCache.get(targetKey) : null;
        for (let i = 0; i < messages.length; i++) {
          const sentRes = await request('forward', {
            sourceRoomId,
            messageId: messages[i].id,
            targetRoomId,
            clientKey: keys[i],
          });
          if (sentRes?.message) {
            if (targetState?.rows && !targetState.rows.some((row) => row.id === sentRes.message.id)) {
              targetState.rows.push(sentRes.message);
            }
            const targetRoomRow = data.rooms.find((r) => r.id === targetRoomId);
            if (targetRoomRow) {
              targetRoomRow.lastMessage = sentRes.message;
            }
          }
        }
        if (targetState) {
          targetState.loaded = false;
        }
        status('');
        kind = 'personal';
        await openRoom(result.roomId);
        if (typeof history === 'function') {
          await history({ refresh: true });
        }
        paintRooms();
      },
      '<div class="chat-forward-summary"><strong>' +
        escape(messages.length === 1 ? messages[0].sender : messages.length + ' messages') +
        '</strong><p>' +
        escape(messages[0].text.slice(0, 180) || messages[0].files?.[0]?.name || 'Attachment') +
        '</p></div>',
      restricted[0] || '',
    );
  }
  function studyReference(message, quote = null) {
    if (!message || message.deleted || String(message.senderId) === String(account) || message.canStudyReply === false) return;
    const sourceRoomId = room,
      clientKey = crypto.randomUUID(),
      draft = 'english-chat-alert-reply:' + account + ':' + sourceRoomId + ':' + message.id;
    const node = dialog(
      'Reply to teacher',
      '<div class="chat-forward-summary"><strong>' +
        escape(message.sender) +
        '</strong><p>' +
        escape(quote || message.text) +
        '</p></div><p>This reply will go to ' +
        escape(message.sender) +
        ' in Personal.</p><label>Message<textarea name="text" maxlength="4000" rows="4" placeholder="Add a comment"></textarea></label>',
      async () => {
        const text = area.value.trim(),
          result = await request('study-reply', {
            sourceRoomId,
            messageId: message.id,
            text,
            quote,
            format: window.TextColors?.trim(colorFormat, area.value) || null,
            clientKey,
          });
        try {
          localStorage.removeItem(draft);
        } catch {}
        upsertRoom(result.room);
        kind = 'personal';
        await openRoom(result.roomId);
        status("Sent to the teacher's personal chat. Continue the conversation here.");
      },
    );
    const area = node.querySelector('textarea');
    let colorFormat = null;
    try {
      area.value = localStorage.getItem(draft) || '';
    } catch {}
    area.oninput = () => {
      try {
        localStorage.setItem(draft, area.value);
      } catch {}
    };
    window.TextColors?.mount(area, {
      onChange: (value) => {
        colorFormat = value;
      },
    });
    area.focus();
  }
  async function replyMessage(message) {
    if (!message || message.deleted) return;
    if (message.category === 'learning' && String(message.senderId) !== String(account) && message.canStudyReply !== false) {
      studyReference(message);
      return;
    }
    if (message.category === 'learning') {
      kind = 'personal';
      badge();
      paintRooms();
      await history();
    }
    reply = message;
    paintDraft();
    remember();
    focusComposer();
  }
  function closeContext() {
    el('msgContext').hidden = true;
    el('msgContext').classList.remove('is-expanded-reactions');
    const menu = document.getElementById('chatRoomContext');
    if (menu) menu.hidden = true;
    contextMessage = null;
    contextRoom = '';
  }
  function saveFile(file) {
    if (!file?.url?.startsWith('/api/messages/file?')) return;
    const link = document.createElement('a');
    link.href = file.url + '&download=1';
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
  }
  function isImageFile(file) {
    return !!(
      file &&
      (String(file.mime || '').startsWith('image/') || /\.(heic|heif|avif|bmp|tiff?|jpe?g|png|gif|webp)$/i.test(file.name || ''))
    );
  }
  async function copyMedia(file) {
    if (!isImageFile(file) || !file?.url?.startsWith('/api/messages/file?'))
      throw Error('Only photos can be copied.');
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
      throw Error('Copy media is unavailable in this browser.');
    const response = await fetch(file.url);
    if (!response.ok) throw Error('Unable to copy media.');
    let blob = await response.blob();
    if (
      (!blob.type.startsWith('image/') || /image\/hei[cf]/i.test(blob.type)) &&
      /\.(heic|heif)$/i.test(file.name || '')
    ) {
      const module = await import('/heic-to-1.6.6.js');
      blob = await module.heicTo({ blob, type: 'image/png', quality: 0.92 });
    }
    if (!blob.type.startsWith('image/')) throw Error('Only photos can be copied.');
    if (blob.type !== 'image/png') {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close?.();
      blob = await new Promise((resolve, reject) =>
        canvas.toBlob((value) => (value ? resolve(value) : reject(Error('Unable to copy media.'))), 'image/png'),
      );
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    status('Photo copied.');
  }
  function canEdit(message) {
    return message.canEdit ?? (isOwnMessage(message) && !message.examId);
  }
  const defaultReactions = ['😄', '👍', '❤️', '😆', '🤯', '🤝', '🤨'];
  const popularReactions = [
    '💔', '👎', '👏', '🤔', '😱', '🎉', '🙏',
    '👌', '🕊️', '🤡', '🥱', '🤨', '❤️‍🔥', '🌚',
    '🌭', '💯', '⚡', '🍌', '🔥', '👀', '😋',
    '🤮', '🤬', '😔', '😍', '🤩', '🥳', '😎',
    '😴', '😭', '🤯', '🫡', '🤗', '👻', '💩',
    '💀', '👽', '🤖', '🎃', '😺', '🦄'
  ];
  function getUserFrequentReactions() {
    try {
      const key = 'chat-reactions-usage:' + myAccountId();
      const raw = localStorage.getItem(key);
      if (raw) {
        const freq = JSON.parse(raw);
        const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([e]) => e);
        const set = new Set(sorted);
        defaultReactions.forEach((d) => set.add(d));
        return [...set].slice(0, 7);
      }
    } catch {}
    return defaultReactions;
  }
  function recordReactionUsage(emoji) {
    if (!emoji) return;
    try {
      const key = 'chat-reactions-usage:' + myAccountId();
      const freq = JSON.parse(localStorage.getItem(key) || '{}');
      freq[emoji] = (freq[emoji] || 0) + 1;
      localStorage.setItem(key, JSON.stringify(freq));
    } catch {}
  }
  function renderExpandedReactionPicker(node, message, id) {
    node.classList.add('is-expanded-reactions');
    const frequent = getUserFrequentReactions();
    const set = new Set(frequent);
    defaultReactions.forEach((d) => set.add(d));
    const topGrid = [...set].slice(0, 7);
    node.innerHTML =
      '<div class="chat-reaction-picker">' +
      '<div class="chat-reaction-grid chat-reaction-frequent">' +
      topGrid
        .map(
          (emoji) =>
            '<button type="button" data-context-reaction="' +
            escape(emoji) +
            '" aria-label="React ' +
            escape(emoji) +
            '">' +
            escape(emoji) +
            '</button>',
        )
        .join('') +
      '</div>' +
      '<div class="chat-reaction-section-title">POPULAR</div>' +
      '<div class="chat-reaction-grid chat-reaction-popular">' +
      popularReactions
        .map(
          (emoji) =>
            '<button type="button" data-context-reaction="' +
            escape(emoji) +
            '" aria-label="React ' +
            escape(emoji) +
            '">' +
            escape(emoji) +
            '</button>',
        )
        .join('') +
      '</div></div>';
    const box = node.getBoundingClientRect();
    if (box.right > innerWidth - 8) {
      node.style.left = Math.max(8, innerWidth - box.width - 8) + 'px';
    }
    if (box.bottom > innerHeight - 8) {
      node.style.top = Math.max(8, innerHeight - box.height - 8) + 'px';
    }
  }
  function messageMenu(message, x, y, fileId = '') {
    const selected = getSelection(),
      textNode = timeline.querySelector('[data-msg-id="' + message?.id + '"] .chat-message-text');
    let quote = '';
    if (selected?.rangeCount && !selected.isCollapsed && textNode) {
      const range = selected.getRangeAt(0);
      if (textNode.contains(range.startContainer) && textNode.contains(range.endContainer)) {
        const read = (n) =>
          n.nodeType === 3 ? n.textContent : n.nodeName === 'BR' ? '\n' : [...n.childNodes].map(read).join('');
        const fragment = read(range.cloneContents()).trim();
        if (fragment && fragment.length <= 4000 && message.text.includes(fragment)) quote = fragment;
      }
    }
    if (!message || message.deleted || !Number.isSafeInteger(message.id)) return;
    closeEmoji();
    contextMessage = message;
    contextRoom = room;
    const node = el('msgContext'),
      study = message.category === 'learning',
      canReply = !study || (!isOwnMessage(message) && message.canStudyReply !== false),
      items = [];
    node.classList.remove('is-expanded-reactions');
    if (canReply) items.push(['reply', 'reply', 'Reply']);
    node.dataset.quote = quote;
    if (canReply && quote) items.push(['quote', 'quote', 'Quote selection']);
    if (el('selpop')) el('selpop').hidden = true;
    const attachments = message.files || [];
    if (attachments.length) items.push(['save', 'download', 'Save as...']);
    const photo =
      (fileId && attachments.find((f) => f.id === fileId && isImageFile(f))) ||
      (attachments.length === 1 && isImageFile(attachments[0]) ? attachments[0] : null);
    if (photo) items.push(['copy-media', 'clipboard-plus', 'Copy media']);
    if (canEdit(message) && message.text) items.push(['edit', 'square-pen', 'Edit']);
    items.push([
      'pin',
      'pin',
      (data.rooms.find((r) => r.id === room)?.pins || []).some((p) => p.id === message.id) ||
      data.rooms.find((r) => r.id === room)?.pinned?.id === message.id
        ? 'Unpin'
        : 'Pin',
    ]);
    if ((!study || canReply) && String(message.forwardTo) !== myAccountId()) items.push(['forward', 'forward', 'Forward']);
    items.push(['select', 'circle-check', 'Select']);
    if (canEdit(message)) items.push(['delete', 'trash-2', 'Delete']);
    node.dataset.fileId = fileId;
    node.innerHTML =
      '<div class="chat-context-reactions">' +
      getUserFrequentReactions()
        .map(
          (emoji) =>
            '<button type="button" data-context-reaction="' +
            escape(emoji) +
            '" aria-label="React ' +
            escape(emoji) +
            '">' +
            escape(emoji) +
            '</button>',
        )
        .join('') +
      '<button type="button" class="chat-reaction-expand-btn" data-context-action="expand-reactions" title="More reactions" aria-label="More reactions">' +
      icon('chevron-down') +
      '</button>' +
      '</div>' +
      items
        .map(
          ([action, image, label]) =>
            '<button type="button" role="menuitem" data-context-action="' +
            action +
            '" class="' +
            (action === 'delete' ? 'danger' : '') +
            '">' +
            icon(image) +
            '<span>' +
            label +
            '</span></button>',
        )
        .join('');
    node.hidden = false;
    icons();
    const box = node.getBoundingClientRect();
    node.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
    node.style.top = Math.max(8, Math.min(y, innerHeight - box.height - 8)) + 'px';
    node.querySelector('[role=menuitem]')?.focus({ preventScroll: true });
  }
  function clearSelection() {
    selection.clear();
    selecting = false;
    el('msgSelection').hidden = true;
    timeline.querySelectorAll('.is-selected').forEach((n) => n.classList.remove('is-selected'));
  }
  function paintSelection() {
    const rows = (state()?.rows || []).filter((m) => selection.has(m.id));
    el('msgSelection').hidden = !selecting;
    el('msgSelection').innerHTML =
      '<span>' +
      rows.length +
      ' selected</span>' +
      (rows.length && rows.every((m) => m.category === 'personal' && !m.deleted)
        ? '<button type="button" data-selection-action="forward" title="Forward" aria-label="Forward">' +
          icon('forward') +
          '</button>'
        : '') +
      (rows.length && rows.every((m) => canEdit(m) && !m.deleted)
        ? '<button type="button" class="danger" data-selection-action="delete" title="Delete" aria-label="Delete">' +
          icon('trash-2') +
          '</button>'
        : '') +
      '<button type="button" data-selection-action="cancel" title="Cancel selection" aria-label="Cancel selection">' +
      icon('x') +
      '</button>';
    timeline
      .querySelectorAll('.msg-message')
      .forEach((n) => n.classList.toggle('is-selected', selection.has(Number(n.dataset.msgId))));
    icons();
  }
  function editMessage(message, id) {
    const roomRow = data.rooms.find((r) => r.id === id);
    const isPinned =
      (roomRow?.pins || []).some((p) => p.id === message.id) || roomRow?.pinned?.id === message.id;
    const node = dialog(
      'Edit',
      '<div class="chat-edit-composer"><textarea name="text" required maxlength="4000" rows="2" placeholder="Edit message" aria-label="Edit message"></textarea><div class="chat-edit-emoji" hidden></div><div class="chat-compose-tools"><button type="button" class="chat-icon" data-edit-emoji title="Smileys" aria-label="Smileys" aria-expanded="false">' +
        icon('smile') +
        '</button><button type="button" class="chat-icon" data-edit-stickers title="Emoji" aria-label="Emoji" aria-expanded="false">' +
        icon('grid-2x2') +
        '</button><button type="button" class="chat-icon" data-edit-pin title="' +
        (isPinned ? 'Unpin' : 'Pin') +
        '" aria-label="' +
        (isPinned ? 'Unpin' : 'Pin') +
        '" aria-pressed="' +
        String(!!isPinned) +
        '">' +
        icon('pin') +
        '</button><button type="button" class="chat-icon" data-edit-mic title="Record voice message" aria-label="Record voice message">' +
        icon('mic') +
        '</button><button type="button" class="chat-icon" data-edit-video title="Record video message" aria-label="Record video message">' +
        icon('video') +
        '</button><span class="chat-edit-spacer"></span><button type="submit" class="chat-icon chat-send" title="Save" aria-label="Save">' +
        icon('send-horizontal') +
        '</button></div></div>',
      async () => {
        const text = area.value.trim();
        if (!text) throw Error('Message cannot be empty.');
        await request('edit', {
          roomId: id,
          id: message.id,
          text,
          format: window.TextColors?.trim(format, area.value) || null,
          expectedEditedMs: message.editedMs || 0,
        });
      },
    );
    node.classList.add('chat-edit-dialog');
    node.style.maxWidth = '520px';
    node.querySelector('form > button.primary')?.remove();
    const area = node.querySelector('textarea');
    const emojiBox = node.querySelector('.chat-edit-emoji');
    let format = message.format || null;
    let pinned = !!isPinned;
    area.value = message.text;
    const fit = () => {
      const rich = area.parentElement?.querySelector('.text-color-rich:not([hidden])') || area;
      const base = 72;
      rich.style.minHeight = base + 'px';
      rich.style.maxHeight = base * 4 + 'px';
      rich.style.height = 'auto';
      rich.style.height = Math.min(base * 4, Math.max(base, rich.scrollHeight)) + 'px';
      if (rich !== area) {
        area.style.height = rich.style.height;
        area.style.minHeight = rich.style.minHeight;
        area.style.maxHeight = rich.style.maxHeight;
      }
    };
    const focusEdit = () => {
      const rich = area.parentElement?.querySelector('.text-color-rich:not([hidden])');
      (rich || area).focus();
    };
    window.TextColors?.mount(area, {
      format,
      onChange: (value) => {
        format = value;
        fit();
      },
    });
    window.TextColors?.sync(area, format);
    const colorTools = area.parentElement?.querySelector('.text-color-tools');
    if (colorTools) node.querySelector('[data-edit-stickers]')?.after(colorTools);
    const paintEditEmoji = (mode) => {
      const sets = mode === 'smileys' ? ['smileys'] : Object.keys(emojiIcons);
      const category = mode === 'smileys' ? 'smileys' : 'hands';
      emojiBox.hidden = false;
      emojiBox.innerHTML =
        (mode === 'emoji'
          ? '<div class="chat-emoji-tabs">' +
            sets
              .map(
                (c) =>
                  '<button type="button" data-edit-emoji-category="' +
                  c +
                  '" title="' +
                  c +
                  '" aria-label="' +
                  c +
                  '">' +
                  icon(emojiIcons[c]) +
                  '</button>',
              )
              .join('') +
            '</div>'
          : '') +
        '<div class="chat-emoji-grid">' +
        emojiSets[category]
          .map(
            ([code, label]) =>
              '<button type="button" data-edit-insert-emoji="' +
              emojiValue(code) +
              '" title="' +
              escape(label) +
              '" aria-label="' +
              escape(label) +
              '">' +
              emojiValue(code) +
              '</button>',
          )
          .join('') +
        '</div>';
      window.lucide?.createIcons({ nameAttr: 'data-chat-icon', root: emojiBox });
      emojiBox.querySelectorAll('svg[data-chat-icon]').forEach((n) => n.removeAttribute('data-chat-icon'));
    };
    node.querySelector('[data-edit-emoji]').onclick = () => {
      const open = !emojiBox.hidden && emojiBox.dataset.mode === 'smileys';
      if (open) {
        emojiBox.hidden = true;
        return;
      }
      emojiBox.dataset.mode = 'smileys';
      paintEditEmoji('smileys');
    };
    node.querySelector('[data-edit-stickers]').onclick = () => {
      const open = !emojiBox.hidden && emojiBox.dataset.mode === 'emoji';
      if (open) {
        emojiBox.hidden = true;
        return;
      }
      emojiBox.dataset.mode = 'emoji';
      paintEditEmoji('emoji');
    };
    emojiBox.onclick = (event) => {
      const insert = event.target.closest('[data-edit-insert-emoji]');
      if (insert) {
        const value = insert.dataset.editInsertEmoji;
        if (area.value.length + value.length > 4000) return;
        if (!window.TextColors?.insert(area, value))
          area.setRangeText(value, area.selectionStart, area.selectionEnd, 'end');
        fit();
        focusEdit();
        return;
      }
      const cat = event.target.closest('[data-edit-emoji-category]');
      if (cat) {
        const category = cat.dataset.editEmojiCategory;
        emojiBox.querySelector('.chat-emoji-grid').innerHTML = emojiSets[category]
          .map(
            ([code, label]) =>
              '<button type="button" data-edit-insert-emoji="' +
              emojiValue(code) +
              '" title="' +
              escape(label) +
              '" aria-label="' +
              escape(label) +
              '">' +
              emojiValue(code) +
              '</button>',
          )
          .join('');
      }
    };
    node.querySelector('[data-edit-pin]').onclick = async () => {
      try {
        const result = await request('pin', { roomId: id, id: message.id, pinned: !pinned });
        pinned = !pinned;
        const button = node.querySelector('[data-edit-pin]');
        button.title = pinned ? 'Unpin' : 'Pin';
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(pinned));
        if (result.room) upsertRoom(result.room);
        paintRooms();
        const cache = state();
        if (cache?.rows) for (const row of cache.rows) mergeNode(row);
      } catch (error) {
        node.querySelector('[role=status]').textContent = error.message;
      }
    };
    const startMedia = (kind) => {
      node.close();
      if (kind === 'mic') el('msgMic').click();
      else el('msgVideo').click();
    };
    node.querySelector('[data-edit-mic]').onclick = () => startMedia('mic');
    node.querySelector('[data-edit-video]').onclick = () => startMedia('video');
    area.addEventListener('input', fit);
    fit();
    window.lucide?.createIcons({ nameAttr: 'data-chat-icon', root: node });
    node.querySelectorAll('svg[data-chat-icon]').forEach((n) => n.removeAttribute('data-chat-icon'));
    focusEdit();
  }
  function deleteMessages(ids, id) {
    const node = dialog('Delete?', '', async () => {
      for (const messageId of ids) await request('delete', { roomId: id, id: messageId });
      clearSelection();
    });
    node.classList.add('chat-delete-confirm');
    node.style.maxWidth = '280px';
    node.querySelector('[data-msg-close]').remove();
    const submit = node.querySelector('[type=submit]');
    submit.textContent = 'Deleted';
    submit.classList.add('danger');
    const actions = document.createElement('div');
    actions.className = 'chat-delete-actions';
    submit.before(actions);
    actions.append(submit);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.className = 'chat-link';
    cancel.onclick = () => node.close();
    actions.append(cancel);
    cancel.focus();
    node.addEventListener('click', (event) => {
      const rect = node.getBoundingClientRect();
      if (
        event.target === node &&
        (event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom)
      )
        node.close();
    });
  }
  el('msgContext').onclick = async (event) => {
    const target = event.target.closest('[data-context-action],[data-context-reaction]');
    if (!target || !contextMessage) return;
    const message = contextMessage,
      id = contextRoom,
      fileId = el('msgContext').dataset.fileId;
    if (target.dataset.contextAction === 'expand-reactions') {
      renderExpandedReactionPicker(el('msgContext'), message, id);
      return;
    }
    closeContext();
    try {
      if (target.dataset.contextReaction) {
        const emoji = target.dataset.contextReaction;
        recordReactionUsage(emoji);
        await request('react', { roomId: id, id: message.id, emoji });
        return;
      }
      if (target.dataset.contextAction === 'quote') {
        const quote = el('msgContext').dataset.quote;
        if (!quote) return;
        if (message.category === 'learning') studyReference(message, quote);
        else await replyMessage({ ...message, text: quote, quote });
        return;
      }
      const action = target.dataset.contextAction;
      if (action === 'reply') await replyMessage(message);
      if (action === 'forward') {
        if (message.category === 'learning') studyReference(message);
        else forwardMessage(message.id);
      }
      if (action === 'edit') editMessage(message, id);
      if (action === 'delete') {
        if (selecting || selection.size) {
          selection.add(message.id);
          deleteMessages([...selection], id);
        } else deleteMessages([message.id], id);
      }
      if (action === 'pin') {
        const roomRow = data.rooms.find((r) => r.id === id);
        const pinned = (roomRow?.pins || []).some((p) => p.id === message.id) || roomRow?.pinned?.id === message.id;
        const result = await request('pin', { roomId: id, id: message.id, pinned: !pinned });
        if (result.room) upsertRoom(result.room);
        paintRooms();
        const cache = state();
        if (cache?.rows) for (const row of cache.rows) mergeNode(row);
      }
      if (action === 'select') {
        selecting = true;
        selection.add(message.id);
        paintSelection();
      }
      if (action === 'save') {
        const files = message.files || [];
        const file =
          files.find((f) => f.id === fileId) || (files.length === 1 ? files[0] : null);
        if (file) saveFile(file);
        else {
          const node = dialog(
            'Save as...',
            files
              .map(
                (f, i) =>
                  '<button class="chat-contact" type="button" data-save-index="' +
                  i +
                  '">' +
                  icon('download') +
                  escape(f.name) +
                  '</button>',
              )
              .join(''),
          );
          node.querySelectorAll('[data-save-index]').forEach(
            (b) =>
              (b.onclick = () => {
                saveFile(files[Number(b.dataset.saveIndex)]);
                node.close();
              }),
          );
        }
      }
      if (action === 'copy-media') {
        const file =
          message.files?.find((f) => f.id === fileId && isImageFile(f)) ||
          (message.files?.length === 1 && isImageFile(message.files[0]) ? message.files[0] : null);
        if (!file) throw Error('Only photos can be copied.');
        await copyMedia(file);
      }
    } catch (error) {
      status(error.message);
    }
  };
  timeline.oncontextmenu = (event) => {
    let node = event.target.closest('.msg-message');
    if (!node) {
      const x = event.clientX;
      const y = event.clientY;
      for (const dy of [-8, -16, 8, 16]) {
        const candidate = document.elementFromPoint(x, y + dy)?.closest('.msg-message');
        if (candidate) {
          node = candidate;
          break;
        }
      }
    }
    if (!node) return;
    const message = state()?.rows.find((m) => m.id === Number(node.dataset.msgId));
    if (!message || message.deleted) return;
    event.preventDefault();
    messageMenu(message, event.clientX, event.clientY, event.target.closest('[data-file-id]')?.dataset.fileId);
  };
  el('msgInfoContent').oncontextmenu = (event) => {
    const file = event.target.closest('[data-file-id]');
    if (!file) return;
    const message = [
      ...(historyCache.get(room + ':personal')?.rows || []),
      ...(historyCache.get(room + ':learning')?.rows || []),
    ].find((m) => !m.deleted && m.files?.some((f) => f.id === file.dataset.fileId));
    if (message) {
      event.preventDefault();
      messageMenu(message, event.clientX, event.clientY, file.dataset.fileId);
    }
  };
  let hold,
    holdAt,
    suppressClick = 0;
  timeline.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return;
    const node = event.target.closest('.msg-message');
    if (!node) return;
    holdAt = { x: event.clientX, y: event.clientY };
    hold = setTimeout(() => {
      suppressClick = Date.now() + 800;
      messageMenu(
        state()?.rows.find((m) => m.id === Number(node.dataset.msgId)),
        holdAt.x,
        holdAt.y,
        event.target.closest('[data-file-id]')?.dataset.fileId,
      );
    }, 550);
  });
  timeline.addEventListener('pointermove', (event) => {
    if (holdAt && Math.hypot(event.clientX - holdAt.x, event.clientY - holdAt.y) > 10) clearTimeout(hold);
  });
  for (const type of ['pointerup', 'pointercancel', 'scroll'])
    timeline.addEventListener(type, () => clearTimeout(hold));
  timeline.addEventListener(
    'click',
    (event) => {
      if (Date.now() < suppressClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!selecting) return;
      const node = event.target.closest('.msg-message');
      if (!node) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const id = Number(node.dataset.msgId);
      if (selection.has(id)) selection.delete(id);
      else selection.add(id);
      paintSelection();
    },
    true,
  );
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#msgContext,#chatRoomContext,[data-msg-menu]')) closeContext();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeContext();
      clearSelection();
    }
    if (!el('msgContext').hidden && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const buttons = [...el('msgContext').querySelectorAll('[role=menuitem]')],
        at = buttons.indexOf(document.activeElement);
      buttons[
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? buttons.length - 1
            : (at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      ]?.focus();
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      const node = event.target.closest('.msg-message');
      if (node) {
        event.preventDefault();
        const box = node.getBoundingClientRect();
        messageMenu(
          state()?.rows.find((m) => m.id === Number(node.dataset.msgId)),
          box.left + 20,
          box.top + 20,
        );
      }
    }
  });
  el('msgSelection').onclick = (event) => {
    const action = event.target.closest('[data-selection-action]')?.dataset.selectionAction;
    if (action === 'cancel') clearSelection();
    if (action === 'forward') forwardMessage([...selection]);
    if (action === 'delete') deleteMessages([...selection], room);
  };
  el('msgPinned').onclick = () => {
    const roomRow = data.rooms.find((r) => r.id === room);
    const pins = roomRow?.pins?.length
      ? roomRow.pins
      : roomRow?.pinned
        ? [roomRow.pinned]
        : [];
    if (!pins.length) return;
    if (pinCycleRoom !== room) {
      pinCycleRoom = room;
      pinCycleIndex = pins.length;
    }
    pinCycleIndex = (pinCycleIndex - 1 + pins.length) % pins.length;
    const pinned = pins[pinCycleIndex];
    el('msgPinned').innerHTML = icon('pin') + ' ' + escape(pinned.text || 'Attachment');
    icons();
    focusMessage(pinned.id, pinned.category).catch((error) => status(error.message));
  };
  function closePhotoPreview() {
    document.getElementById('chatPhotoPreview')?.remove();
    section.classList.remove('chat-photo-blur');
  }
  function openPhotoPreview(src, alt) {
    closePhotoPreview();
    section.classList.add('chat-photo-blur');
    const isVid = /\.(mp4|webm|mov|ogg)$/i.test(src || '');
    const mediaTag = isVid
      ? '<video controls autoplay playsinline src="' + escape(src) + '"></video>'
      : '<img src="' + escape(src) + '" alt="' + escape(alt || '') + '">';
    const overlay = document.createElement('div');
    overlay.id = 'chatPhotoPreview';
    overlay.className = 'chat-photo-preview';
    overlay.innerHTML =
      '<button type="button" class="chat-photo-preview-close" aria-label="Close">' +
      icon('x') +
      '</button>' +
      mediaTag;
    document.body.append(overlay);
    icons();
    overlay.querySelector('.chat-photo-preview-close').onclick = closePhotoPreview;
    overlay.onclick = (event) => {
      if (event.target === overlay) closePhotoPreview();
    };
  }
  timeline.addEventListener('click', (event) => {
    const button = event.target.closest('[data-photo-preview]');
    if (!button || !timeline.contains(button)) return;
    event.preventDefault();
    openPhotoPreview(button.dataset.photoPreview, button.querySelector('img')?.alt || '');
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.getElementById('chatPhotoPreview')) closePhotoPreview();
  });
  async function blockedUsers() {
    const result = await request('blocked'),
      node = dialog('Blocked users', '<div class="chat-blocked-list"></div>');
    const paint = (users) => {
      node.querySelector('.chat-blocked-list').innerHTML = users.length
        ? users
            .map(
              (u) =>
                '<div class="chat-blocked-user"><span>' +
                escape(u.name) +
                '</span><button type="button" class="chat-link" data-unblock-room="' +
                escape(u.roomId) +
                '">Unblock</button></div>',
            )
            .join('')
        : '<p>No blocked users.</p>';
    };
    paint(result.users);
    node.onclick = async (event) => {
      const button = event.target.closest('[data-unblock-room]');
      if (!button) return;
      button.disabled = true;
      try {
        const result = await request('relation', { roomId: button.dataset.unblockRoom, action: 'unblock' });
        upsertRoom(result.room);
        paint((await request('blocked')).users);
        paintRooms();
      } catch (error) {
        node.querySelector('[role=status]').textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
  }
  function showContacts() {
    chatListView = '';
    contactGroupView = null;
    listMode = 'contacts';
    el('msgRoomSearch').value = '';
    badge();
    paintRooms();
    panel('left', true);
  }
  let lookupTimer = null;
  let lastLookupQuery = '';
  async function performLiveLookup(rawQuery) {
    const q = (rawQuery || '').trim();
    if (listMode !== 'contacts' || q.length < 3 || q.toLocaleLowerCase() === lastLookupQuery) return;
    lastLookupQuery = q.toLocaleLowerCase();
    try {
      const result = await request('lookup', { query: q });
      if (!result?.person) return;
      const person = { ...result.person, searchQuery: q };
      const index = data.contacts.findIndex((p) => String(p.id) === String(person.id));
      if (index >= 0) {
        data.contacts[index] = { ...data.contacts[index], ...person };
      } else {
        data.contacts.push(person);
      }
      paintRooms();
    } catch (_) {}
  }
  function scheduleLiveLookup() {
    clearTimeout(lookupTimer);
    if (listMode !== 'contacts') return;
    const q = el('msgRoomSearch').value.trim();
    if (q.length < 3) {
      lastLookupQuery = '';
      return;
    }
    lookupTimer = setTimeout(() => {
      performLiveLookup(q);
    }, 150);
  }
  el('msgRoomSearch').onkeydown = (event) => {
    if (event.key === 'Enter' && listMode === 'contacts') {
      event.preventDefault();
      clearTimeout(lookupTimer);
      performLiveLookup(el('msgRoomSearch').value);
    }
  };
  async function domain(path, body) {
    const gen = generation,
      response = await fetch('/api/messages' + path, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...(body
          ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
          : {}),
      }),
      value = await response.json();
    if (gen !== generation) throw new Error('Account changed.');
    if (!response.ok) throw new Error(value.error || 'Request failed.');
    return value;
  }
  function settingsSoundEditor(root) {
    const form = root.querySelector('form');
    if (!form || form.dataset.settingsWired) return;
    form.dataset.settingsWired = 'true';
    root._settingsSoundCleanup?.();
    const file = form.elements.upload,
      trim = root.querySelector('[data-trim]');
    const original = file.onchange;
    let audio,
      url = '';
    root._settingsSoundCleanup = () => {
      audio?.pause();
      if (url) URL.revokeObjectURL(url);
      url = '';
    };
    file.onchange = async (event) => {
      root._settingsSoundCleanup();
      const save = form.querySelector('[type=submit]');
      save.disabled = true;
      try {
        await original.call(file, event);
      } finally {
        save.disabled = false;
      }
      if (!form.isConnected || trim.hidden) return;
      trim.querySelector('.settings-trim-preview')?.remove();
      const editor = document.createElement('div');
      editor.className = 'settings-trim-preview';
      editor.innerHTML =
        '<audio controls preload="metadata"></audio><label>Start<input type="range" min="0" step="0.01" data-trim-start></label><label>Length<input type="range" min="0.1" max="3" step="0.01" data-trim-length></label><button class="settings-action" type="button">' +
        icon('play') +
        'Preview fragment</button>';
      trim.prepend(editor);
      audio = editor.querySelector('audio');
      url = URL.createObjectURL(file.files[0]);
      audio.src = url;
      const start = form.elements.start,
        duration = form.elements.duration,
        startRange = editor.querySelector('[data-trim-start]'),
        lengthRange = editor.querySelector('[data-trim-length]');
      start.step = duration.step = '0.01';
      const total = Number(start.max) + 0.1,
        maxLength = Math.floor(Math.min(10, total) * 100) / 100;
      lengthRange.max = String(maxLength);
      duration.max = String(maxLength);
      const clamp = () => {
        duration.value = Math.max(0.1, Math.min(maxLength, Number(duration.value) || 0.1)).toFixed(2);
        const maximum = Math.max(0, Math.floor((total - Number(duration.value)) * 100) / 100);
        start.max = startRange.max = String(maximum);
        start.value = Math.max(0, Math.min(maximum, Number(start.value) || 0)).toFixed(2);
        startRange.value = start.value;
        lengthRange.value = duration.value;
      };
      clamp();
      startRange.oninput = () => {
        start.value = startRange.value;
        clamp();
      };
      lengthRange.oninput = () => {
        duration.value = lengthRange.value;
        clamp();
      };
      start.onchange = duration.onchange = clamp;
      let playingFragment = false;
      audio.ontimeupdate = () => {
        if (playingFragment && audio.currentTime >= Number(start.value) + Number(duration.value)) {
          audio.pause();
          playingFragment = false;
        }
      };
      editor.querySelector('button').onclick = async () => {
        try {
          audio.currentTime = Number(start.value);
          playingFragment = true;
          await audio.play();
        } catch (error) {
          root.querySelector('[role=status]').textContent = error.message;
        }
      };
      icons();
    };
  }
  function dressUserSettings(pane) {
    pane.querySelectorAll('input[type=checkbox]').forEach((input) => {
      if (input.closest('.settings-switch,section,.display-visibility')) return;
      const wrap = document.createElement('span');
      wrap.className = 'settings-switch';
      input.before(wrap);
      wrap.append(input);
      const track = document.createElement('span');
      track.setAttribute('aria-hidden', 'true');
      wrap.append(track);
    });
    const root = pane.querySelector('[data-settings-sounds]');
    if (root) {
      const label = root.querySelector('select')?.closest('label'),
        actions = root.querySelector('.sound-actions');
      if (label && actions && !label.closest('.settings-sound-choice')) {
        const row = document.createElement('div');
        row.className = 'settings-sound-choice';
        label.before(row);
        row.append(label, actions);
      }
      const file = root.querySelector('[type=file]');
      if (file && !file.nextElementSibling?.classList.contains('settings-action')) {
        file.hidden = true;
        const upload = document.createElement('button');
        upload.type = 'button';
        upload.className = 'settings-action';
        upload.innerHTML = icon('upload') + 'Upload audio';
        file.after(upload);
        upload.onclick = () => file.click();
        const name = document.createElement('span');
        name.className = 'settings-file-name';
        upload.after(name);
        file.addEventListener('change', () => {
          name.textContent = file.files[0]?.name || '';
        });
      }
    }
    if (root) settingsSoundEditor(root);
    icons();
  }
  document.addEventListener('notification-sounds-rendered', (event) => {
    const pane = event.target.closest('.user-settings .chat-settings-content');
    if (pane) dressUserSettings(pane);
  });
  async function settingsSessions(host, parent) {
    const gen = generation,
      owner = account;
    let view = 'active',
      rows = [],
      cursor = null,
      version = 0,
      busy = false,
      error = '',
      expanded = false;
    const alive = () => host.isConnected && parent.open && gen === generation && owner === account && !!current();
    const when = (value) => (value ? new Date(value).toLocaleString() : 'Not recorded');
    const reasons = {
      logout: 'Signed out',
      terminated: 'Ended remotely',
      expired: 'Expired',
      password_changed: 'Credentials changed',
      database_changed: 'Database changed',
    };
    const field = (name, value) => '<div><dt>' + name + '</dt><dd>' + escape(value || 'Not available') + '</dd></div>';
    function paint() {
      if (!alive()) return;
      const showDetails = ['ADMIN', 'DEVELOPER'].includes(current()?.role?.toUpperCase());
      const sessionContent =
        '<div class="security-session-tabs" role="tablist" aria-label="Session views">' +
        [
          ['active', 'Active sessions'],
          ['history', 'Sign-in history'],
        ]
          .map(
            ([id, title]) =>
              '<button class="btn' +
              (view === id ? ' primary' : '') +
              '" type="button" role="tab" aria-selected="' +
              (view === id) +
              '" data-session-view="' +
              id +
              '">' +
              title +
              '</button>',
          )
          .join('') +
        '</div><div class="security-session-list" role="tabpanel">' +
        rows
          .map(
            (row) =>
              '<article class="security-session"><header><strong>' +
              escape(row.browser + ' · ' + row.os) +
              '</strong>' +
              (row.current ? '<span class="security-session-current">This session</span>' : '') +
              '</header><dl>' +
              field('Device', row.device) +
              field(row.startedAt ? 'Signed in' : 'First observed', when(row.startedAt || row.firstObservedAt)) +
              field('Last activity', when(row.lastActivityAt)) +
              field('IP address', row.ip) +
              field('Approximate location', [row.city, row.region, row.country].filter(Boolean).join(', ')) +
              field('Time zone', row.timezone) +
              (row.active
                ? field('Expires', when(row.expiresAt))
                : field('Ended', row.endedAt ? when(row.endedAt) : 'Time not recorded') +
                  field('Reason', reasons[row.endReason] || row.endReason)) +
              '</dl><div class="security-session-actions">' +
              (row.mapsUrl
                ? '<a class="settings-action" target="_blank" rel="noopener noreferrer" href="' +
                  escape(row.mapsUrl) +
                  '">' +
                  icon('map-pin') +
                  'Google Maps</a>'
                : '') +
              (row.active
                ? '<button class="settings-action danger" type="button" data-end-session="' +
                  escape(row.id) +
                  '">' +
                  icon('log-out') +
                  'End session</button>'
                : '') +
              '</div>' +
              (showDetails
                ? '<details><summary>Connection details</summary><dl>' +
                  field('Network', row.network) +
                  field('ASN', row.asn ? String(row.asn) : '') +
                  field('TLS', row.tls) +
                  field('Latest IP address', row.lastIp) +
                  field('Latest location', [row.lastCity, row.lastCountry].filter(Boolean).join(', ')) +
                  field('User agent', row.userAgent) +
                  '</dl></details>'
                : '') +
              '</article>',
          )
          .join('') +
        (!rows.length && !busy
          ? '<p>' + (view === 'active' ? 'No active sessions.' : 'No previous sign-ins recorded.') + '</p>'
          : '') +
        '</div><p role="status">' +
        escape(error || (busy ? 'Loading sessions…' : '')) +
        '</p>' +
        (cursor
          ? '<button class="settings-action" type="button" data-more-sessions' +
            (busy ? ' disabled' : '') +
            '>Load more</button>'
          : '');

      host.innerHTML =
        '<button class="settings-action" type="button" data-sessions-toggle style="width:100%; justify-content:space-between;"><span style="display:flex; align-items:center; gap:10px;">' +
        icon('monitor') +
        'Show active sessions</span><span class="accordion-arrow">' +
        (expanded ? '▾' : '▸') +
        '</span></button><div data-sessions-body' +
        (expanded ? '' : ' hidden') +
        ' style="margin-top:10px;">' +
        sessionContent +
        '</div>';

      host.querySelector('[data-sessions-toggle]').onclick = () => {
        expanded = !expanded;
        paint();
      };
      host.querySelectorAll('[data-session-view]').forEach(
        (button) =>
          (button.onclick = () => {
            view = button.dataset.sessionView;
            rows = [];
            cursor = null;
            void load();
          }),
      );
      host.querySelector('[data-more-sessions]')?.addEventListener('click', () => load(true));
      host.querySelectorAll('[data-end-session]').forEach(
        (button) =>
          (button.onclick = () => {
            const row = rows.find((item) => item.id === button.dataset.endSession);
            if (!row) return;
            const confirmation = dialog(
              'End session',
              '<p>' +
                escape(row.browser) +
                (row.current ? ' · This device will be signed out.' : '') +
                '</p><button class="settings-action" type="button" data-session-cancel>Cancel</button>',
              async () => {
                const response = await fetch('/api/me/sessions', {
                    method: 'POST',
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: row.id }),
                  }),
                  result = await response.json();
                if (!response.ok) throw Error(result.error || 'Session could not be ended.');
                if (result.current) {
                  parent.close();
                  if (current()) await leaveAccount({ signedOut: true });
                } else if (alive()) await load();
              },
            );
            confirmation.querySelector('[data-session-cancel]').onclick = () => confirmation.close();
          }),
      );
      icons();
    }
    async function load(more = false) {
      const token = ++version;
      busy = true;
      error = '';
      paint();
      try {
        const response = await fetch(
            '/api/me/sessions?' + new URLSearchParams({ view, ...(more && cursor ? { cursor } : {}) }),
            { credentials: 'same-origin', cache: 'no-store' },
          ),
          value = await response.json();
        if (!alive() || token !== version) return;
        if (!response.ok) throw Error(value.error || 'Sessions unavailable.');
        if (!Array.isArray(value.sessions)) throw Error('Sessions unavailable.');
        rows = more ? [...new Map([...rows, ...value.sessions].map((row) => [row.id, row])).values()] : value.sessions;
        cursor = value.nextCursor;
      } catch (e) {
        if (alive() && token === version) error = e.message;
      } finally {
        if (alive() && token === version) {
          busy = false;
          paint();
        }
      }
    }
    await load();
  }
  let settingsProfileCache = null, settingsOpening = false;
  function settings(initial = 'profile', targetPage = null) {
    if (typeof initial !== 'string') initial = 'profile';
    if (!current() || settingsOpening) return;
    settingsOpening = true;
    try {
      document.querySelector('dialog.user-settings')?.close();
      let tabVersion = 0,
        releasePortal = () => {},
        blockedCache = null;
    const profile = data.profile || current(),
      node = document.createElement('dialog');
    const host = document.getElementById('settingsHost');
    const activeSection = document.querySelector('section.on')?.id;
    const isMessages = activeSection === 'messages' || !!document.querySelector('#messages.on') || document.body.classList.contains('chat-active');
    const inPage = !isMessages && !!host && (activeSection === 'settings' || targetPage === 'settings');
    node.className = 'chat-dialog user-settings' + (inPage ? ' in-page' : '');
    node.innerHTML =
      '<div class="chat-dialog-body"><aside class="chat-settings-menu"><h2>Settings</h2><div class="chat-settings-profile">' +
      avatar(profile.name, false, profile.id) +
      '<span><strong>' +
      escape(profile.name || profile.login) +
      '</strong></span></div><h3>Common</h3>' +
      [
        ['profile', icon('user-round'), 'Profile'],
        ['notifications', icon('bell'), 'Notifications'],
        ['theme', icon('palette'), 'Theme'],
        ['statistics', icon('chart-no-axes-combined'), 'Statistics'],
        ['messages', icon('messages-square'), 'Messages'],
        ['blocked', icon('user-round-x'), 'Blocked users'],
        ['security', icon('shield'), 'Security'],
        ['display', '', 'Display'],
        ['help', icon('circle-help'), 'Help'],
      ]
        .map(
          ([id, image, title]) =>
            '<button type="button" data-settings-tab="' +
            id +
            '">' +
            (id === 'display' ? '<span class="settings-display-symbol" aria-hidden="true">Aa</span>' : image) +
            escape(title) +
            '</button>',
        )
        .join('') +
      '</aside><div class="chat-settings-content"></div></div>';
    let previousScreen = document.querySelector('section.on')?.id || 'home';
    let cleanupKeydown = () => {};
    if (inPage) {
      if (document.querySelector('section.on')?.id !== 'settings' && typeof window.enquizVisit === 'function') {
        window.enquizVisit('settings');
      }
      host.replaceChildren(node);
      node.setAttribute('open', '');
      node.open = true;
      const onEsc = (event) => {
        if (event.key === 'Escape') {
          node.close();
        }
      };
      window.addEventListener('keydown', onEsc);
      cleanupKeydown = () => window.removeEventListener('keydown', onEsc);
    } else {
      document.body.append(node);
      node.showModal();
    }
    node.onclose = () => {
      cleanupKeydown();
      releasePortal();
      window.NotificationSounds?.stop();
      node.remove();
      if (inPage && document.querySelector('section.on')?.id === 'settings' && previousScreen && previousScreen !== 'settings') {
        window.enquizVisit?.(previousScreen);
      }
    };
    icons();
    node.addEventListener('close', () => {
      node.querySelector('[data-settings-sounds]')?._settingsSoundCleanup?.();
      window.NotificationSounds?.load(current()?.id || '');
    });
    const outside = (event) => {
      const box = node.getBoundingClientRect();
      return (
        event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
      );
    };
    let outsideDown = false;
    node.addEventListener('pointerdown', (event) => {
      outsideDown = (event.target === node || inPage) && outside(event);
    });
    node.addEventListener('click', (event) => {
      if (outsideDown && outside(event)) node.close();
      outsideDown = false;
    });
    const logout = document.createElement('button');
    logout.type = 'button';
    logout.dataset.settingsLogout = '';
    logout.innerHTML = icon('log-out') + 'Log out';
    node.querySelector('.chat-settings-menu').append(logout);
    logout.onclick = () => {
      node.close();
      performLogout();
    };
    function mountSection(id, pane) {
      const section = document.getElementById(id);
      if (!section) return;
      const marker = document.createComment('settings-section'),
        style = section.getAttribute('style');
      section.before(marker);
      pane.append(section);
      section.style.display = 'block';
      releasePortal = () => {
        marker.replaceWith(section);
        if (style === null) section.removeAttribute('style');
        else section.setAttribute('style', style);
        releasePortal = () => {};
      };
    }
    const toggle = (key, label, description, checked) =>
      '<label class="settings-row"><span class="settings-text"><strong>' +
      label +
      '</strong><small>' +
      description +
      '</small></span><span class="settings-switch"><input type="checkbox" data-pref="' +
      key +
      '" aria-label="' +
      label +
      '"' +
      (checked ? ' checked' : '') +
      '><span aria-hidden="true"></span></span></label>';
    async function tab(id, refreshed = false) {
      if (id === 'interface') id = 'messages';
      node
        .querySelectorAll('[data-settings-tab]')
        .forEach((b) => b.classList.toggle('on', b.dataset.settingsTab === id));
      const pane = node.querySelector('.chat-settings-content');
      node._selectTab = tab;
      let html = '';
      const version = ++tabVersion,
        gen = generation;
      pane.querySelector('[data-settings-sounds]')?._settingsSoundCleanup?.();
      releasePortal();
      window.NotificationSounds?.stop();
      let details,
        initialUsername = '',
        privateDetails;
      if (id === 'profile') {
        const key = profile.id + ':' + gen,
          cached = settingsProfileCache?.key === key ? settingsProfileCache.value : null;
        const load = () =>
          Promise.all([
            fetch('/api/me/account', { credentials: 'same-origin', cache: 'no-store' }).then(async (response) => {
              const value = await response.json();
              if (!response.ok) throw new Error(value.error || 'Profile unavailable.');
              return value;
            }),
            domain('/profile'),
          ]).then(([account, own]) => {
            if (gen !== generation) throw new Error('Account changed.');
            if (own.profile) profileViews[own.profile.id] = { ...profileViews[own.profile.id], ...own.profile };
            const value = {
              details: account,
              privateDetails: own.details,
              username: own.profile?.username || profileViews[profile.id]?.username || '',
            };
            settingsProfileCache = { key, value };
            return value;
          });
        const shown = cached || (await load());
        if (!node.open || version !== tabVersion || gen !== generation) return;
        if (cached && !refreshed)
          load()
            .then((value) => {
              if (
                node.open &&
                version === tabVersion &&
                gen === generation &&
                JSON.stringify(value) !== JSON.stringify(cached) &&
                !pane.querySelector('.chat-edit-profile:focus-within')
              )
                tab('profile', true);
            })
            .catch(() => {});
        details = shown.details;
        privateDetails = shown.privateDetails;
        const saved = details.change || details.user,
          name = String(saved.name ?? profile.name ?? ''),
          names = name.split(/\s+/),
          username = shown.username || profileViews[profile.id]?.username || '';
        initialUsername = username;
        html =
          '<form class="chat-edit-profile"><div class="chat-edit-identity"><button type="button" class="chat-photo-select" data-avatar-upload="' +
          escape(profile.id) +
          '" title="Change photo" aria-label="Change photo">' +
          avatar(profile.name, false, profile.id) +
          '<span id="settingsProfileStatusDot" class="settings-profile-status-dot"></span>' +
          '<span class="chat-photo-camera">' +
          icon('camera') +
          '</span></button><div><label>First name<input name="firstName" maxlength="80" value="' +
          escape(names[0] || '') +
          '"' +
          (details.locked ? ' readonly' : '') +
          '></label><label>Last name<input name="lastName" maxlength="80" value="' +
          escape(names.slice(1).join(' ')) +
          '"' +
          (details.locked ? ' readonly' : '') +
          '></label></div></div><label>Email<input name="email" type="email" required maxlength="120" autocomplete="email" value="' +
          escape(saved.email || profile.email || '') +
          '"' +
          (details.locked ? ' readonly' : '') +
          '></label><label>Username<input name="username" maxlength="33" autocomplete="off" placeholder="@username" pattern="@[A-Za-z0-9_]{3,32}" value="' +
          escape(username) +
          '"></label><p role="status">' +
          (details.change
            ? 'Changes awaiting approval.'
            : details.locked
              ? 'Name and email changes are currently locked.'
              : '') +
          '</p><button type="submit" class="primary" data-profile-save>Done</button></form><button class="chat-link" type="button" data-chat-blocked>Blocked users</button>';
      }
      if (id === 'notifications')
        html =
          toggle(
            'notifications',
            'Desktop notifications',
            'New messages outside the active window',
            prefs.notifications,
          ) + '<div data-settings-sounds></div>';
      if (id === 'messages')
        html =
          [
            ['left', 'Conversation list', 'Show conversations in the sidebar'],
            ['right', 'Info', 'Show details about the selected conversation'],
            ['enter', 'Enter sends messages', 'Shift+Enter starts a new line'],
          ]
            .map(([p, label, description]) => toggle(p, label, description, prefs[p] !== false))
            .join('') +
          '<button class="btn" type="button" data-settings-chat>Open messages</button>';
      if (id === 'security')
        html =
          '<div data-security-passkeys></div><hr><div data-security-sessions></div><hr><button type="button" class="settings-action" data-settings-password style="width:100%; justify-content:space-between;"><span style="display:flex; align-items:center; gap:10px;">' +
          icon('key-round') +
          'Change password</span><span class="accordion-arrow">▸</span></button><div data-settings-password-slot></div><hr><button type="button" class="settings-action danger" data-account="revoke">' +
          icon('trash-2') +
          'Delete my data</button>';
      if (id === 'blocked') {
        const result = blockedCache || (blockedCache = await request('blocked'));
        if (!node.open || version !== tabVersion || gen !== generation) return;
        html = result.users.length
          ? result.users
              .map(
                (user) =>
                  '<div class="settings-row"><span>' +
                  escape(user.name) +
                  '</span><button type="button" class="btn" data-settings-unblock="' +
                  escape(user.roomId) +
                  '">Unblock</button></div>',
              )
              .join('')
          : '<p>No blocked users.</p>';
      }
      if (id === 'help')
        html =
          '<p>Personal contains conversations. Study alerts contains important teacher announcements and exam notices.</p><p>Shift+Enter adds a new line. Search finds messages in the selected category. Your draft is saved on this device.</p><p>Grey checks show delivery; blue checks mean everyone in the conversation has read the message.</p>';
      if (!node.open || version !== tabVersion || gen !== generation) return;
      pane.innerHTML =
        '<header class="chat-dialog-head"><h2>' +
        id[0].toUpperCase() +
        id.slice(1) +
        '</h2><button type="button" class="chat-icon" data-msg-close title="Close" aria-label="Close">' +
        icon('x') +
        '</button></header>' +
        html;
      pane.querySelector('[data-msg-close]').onclick = () => node.close();
      pane.querySelector('[data-logout]')?.addEventListener('click', () => {
        node.close();
        performLogout();
      });
      pane.querySelector('[data-chat-blocked]')?.remove();
      if (id === 'profile') {
        scheduleProfiles();
        if (typeof window.syncStatusDots === 'function') window.syncStatusDots();
      }
      if (id === 'theme') {
        mountSection('themes', pane);
        paintThemeSegs();
      }
      if (id === 'display') {
        const controls = [
            ...document.querySelectorAll('#displayDialog .display-sizes,#displayDialog .display-visibility'),
          ],
          markers = controls.map((control) => {
            const marker = document.createComment('settings-display');
            control.before(marker);
            pane.append(control);
            return marker;
          });
        releasePortal = () => {
          controls.forEach((control, index) => markers[index].replaceWith(control));
          releasePortal = () => {};
        };
        paintDisplaySettings();
      }
      if (id === 'statistics') {
        mountSection('stats', pane);
        paintStats();
      }
      if (id === 'help') {
        pane.querySelectorAll('p').forEach((p) => p.remove());
        mountSection('guide', pane);
        paintGuide();
      }
      if (id === 'notifications') await window.NotificationSounds?.mount(pane.querySelector('[data-settings-sounds]'));
      if (id === 'security') {
        void settingsSessions(pane.querySelector('[data-security-sessions]'), node);
        void window.LumisciaPasskeys?.mount(pane.querySelector('[data-security-passkeys]'));
      }
      if (!node.open || version !== tabVersion || gen !== generation) return;
      if (id === 'profile') {
        const form = pane.querySelector('.chat-edit-profile'),
          saved = details.change || details.user;
        form
          .querySelector('[name=email]')
          .closest('label')
          .insertAdjacentHTML(
            'beforebegin',
            '<label>Login<input name="login" minlength="3" maxlength="32" pattern="[A-Za-z0-9_]{3,32}" required value="' +
              escape(saved.login || details.user.login) +
              '"' +
              (details.locked ? ' readonly' : '') +
              '></label>',
          );
      }
      pane.querySelector('[data-settings-chat]')?.classList.add('primary');
      pane.querySelector('[data-settings-chat]')?.addEventListener('click', () => {
        node.close();
        window.enquizVisit('messages');
      });
      pane.querySelectorAll('[data-settings-unblock]').forEach(
        (button) =>
          (button.onclick = async () => {
            button.disabled = true;
            try {
              const result = await request('relation', { roomId: button.dataset.settingsUnblock, action: 'unblock' });
              upsertRoom(result.room);
              blockedCache = null;
              await tab('blocked');
              paintRooms();
            } catch (error) {
              button.disabled = false;
              status(error.message);
            }
          }),
      );
      pane.querySelector('[data-settings-password]')?.addEventListener('click', (e) => {
        const btn = e.currentTarget;
        const arrow = btn.querySelector('.accordion-arrow');
        const slot = pane.querySelector('[data-settings-password-slot]');
        if (slot.innerHTML.trim()) {
          slot.innerHTML = '';
          if (arrow) arrow.textContent = '▸';
          return;
        }
        if (arrow) arrow.textContent = '▾';
        slot.innerHTML =
          '<form id="ownPasswordForm" class="password-form-compact"><label>Current password<input name="current" type="password" autocomplete="current-password" required placeholder="••••••••"></label><label>New password<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required placeholder="At least 8 characters"></label><label>Repeat password<input name="repeat" type="password" minlength="8" maxlength="128" autocomplete="new-password" required placeholder="Repeat new password"></label><p data-form-status role="status"></p><button class="btn primary" type="submit">Save password</button></form>';
      });
      pane.querySelectorAll('[data-pref]').forEach(
        (input) =>
          (input.onchange = async () => {
            const p = input.dataset.pref;
            if (p === 'notifications' && input.checked) {
              if (!window.Notification) {
                input.checked = false;
                return;
              }
              const permission = await Notification.requestPermission();
              input.checked = permission === 'granted';
            }
            prefs[p] = input.checked;
            if (p === 'left') panel('left', input.checked);
            if (p === 'right') {
              if (input.checked) showInfo().catch((error) => status(error.message));
              else panel('right', false);
            }
            savePrefs();
          }),
      );
      icons();
      const form = pane.querySelector('.chat-edit-profile');
      if (form) {
        form
          .querySelector('[role=status]')
          .insertAdjacentHTML(
            'beforebegin',
            '<label>Phone<input name="phone" type="tel" autocomplete="tel" maxlength="32" value="' +
              escape(privateDetails.phone) +
              '"></label><label class="chat-profile-visibility"><span>Show phone on profile</span><input type="checkbox" name="phoneVisible" ' +
              (privateDetails.phoneVisible ? 'checked' : '') +
              '></label><label>Birthday<input name="birthday" type="date" max="' +
              new Date().toISOString().slice(0, 10) +
              '" value="' +
              escape(privateDetails.birthday) +
              '"></label><label class="chat-profile-visibility"><span>Show birthday on profile</span><input type="checkbox" name="birthdayVisible" ' +
              (privateDetails.birthdayVisible ? 'checked' : '') +
              '></label>',
          );
        form.querySelectorAll('.chat-profile-visibility>span').forEach((label) => {
          label.textContent = label.textContent.replace(' on profile', '');
        });
        const header = pane.querySelector('.chat-dialog-head'),
          done = form.querySelector('[data-profile-save]');
        header.querySelector('h2').textContent = 'Profile';
        form.id = 'chat-edit-' + crypto.randomUUID();
        done.setAttribute('form', form.id);
        done.textContent = 'Save';
        const birthday = form.elements.birthday,
          wrap = document.createElement('span');
        wrap.className = 'chat-birthday-field';
        birthday.before(wrap);
        wrap.append(birthday);
        birthday.type = 'text';
        birthday.removeAttribute('max');
        birthday.inputMode = 'numeric';
        birthday.placeholder = 'DD.MM.YYYY';
        birthday.pattern = '\\d{2}\\.\\d{2}\\.\\d{4}';
        birthday.maxLength = 10;
        birthday.value = privateDetails.birthday ? dateLabel(privateDetails.birthday) : '';
        wrap.insertAdjacentHTML(
          'beforeend',
          '<button type="button" class="chat-icon" data-birthday-calendar title="Choose date" aria-label="Choose date">' +
            icon('calendar-days') +
            '</button><input type="date" class="chat-birthday-picker" tabindex="-1" aria-hidden="true" max="' +
            new Date().toISOString().slice(0, 10) +
            '">',
        );
        const picker = wrap.querySelector('[type=date]');
        wrap.querySelector('button').onclick = () => {
          picker.value = birthdayIso(birthday.value);
          picker.showPicker?.();
        };
        picker.onchange = () => {
          birthday.value = picker.value ? dateLabel(picker.value) : '';
        };
        icons();
        const input = form.elements.username;
        input.addEventListener('blur', () => {
          if (input.value.trim() && !input.value.trim().startsWith('@')) input.value = '@' + input.value.trim();
        });
        form.onsubmit = async (event) => {
          event.preventDefault();
          settingsProfileCache = null;
          const button = done,
            notice = form.querySelector('[role=status]'),
            saved = details.change || details.user,
            name = [form.elements.firstName.value.trim(), form.elements.lastName.value.trim()]
              .filter(Boolean)
              .join(' '),
            email = form.elements.email.value.trim().toLowerCase(),
            username = input.value.trim().toLowerCase(),
            extras = {
              phone: form.elements.phone.value.trim(),
              phoneVisible: form.elements.phoneVisible.checked,
              birthday: form.elements.birthday.value,
              birthdayVisible: form.elements.birthdayVisible.checked,
            };
          if (name.length > 80) {
            notice.textContent = 'Name must be 80 characters or fewer.';
            return;
          }
          if (!form.reportValidity()) return;
          button.disabled = true;
          let profileSaved = false;
          try {
            extras.birthday = birthdayIso(extras.birthday);
            if (gen !== generation || signedIn()?.id !== profile.id) throw new Error('Account changed.');
            if (username !== initialUsername) {
              const result = await domain('/username', { username, expectedUsername: initialUsername });
              profileViews[result.profile.id] = result.profile;
              initialUsername = result.profile.username;
              profileSaved = true;
              settingsProfileCache = null;
              scheduleProfiles();
            }
            if (Object.keys(extras).some((key) => extras[key] !== privateDetails[key])) {
              const result = await domain('/profile', extras);
              privateDetails = result.details;
              profileViews[result.profile.id] = result.profile;
              profileSaved = true;
              settingsProfileCache = null;
              scheduleProfiles();
            }
            const login = form.elements.login.value,
              changed =
                name !== (saved.name || '') || email !== saved.email || login !== (saved.login || details.user.login);
            if (changed) {
              if (gen !== generation || signedIn()?.id !== profile.id) throw new Error('Account changed.');
              const response = await fetch('/api/me/account', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ login, email, name }),
                }),
                result = await response.json();
              if (!response.ok) throw new Error(result.error || 'Profile changes could not be submitted.');
              if (typeof ownAccountData !== 'undefined') ownAccountData = null;
              settingsProfileCache = null;
            }
            if (gen !== generation) return;
            notice.textContent = changed ? 'Account changes sent for approval.' : 'Saved';
          } catch (error) {
            notice.textContent =
              (profileSaved ? 'Some profile changes were saved; remaining changes were not saved: ' : '') +
              error.message;
          } finally {
            button.disabled = false;
          }
        };
      }
      dressUserSettings(pane);
      scheduleProfiles();
    }
    node.querySelectorAll('[data-settings-tab]').forEach(
      (button) =>
        (button.onclick = () =>
          tab(button.dataset.settingsTab)
            .then(scheduleProfiles)
            .catch((error) => {
              if (node.open)
                node
                  .querySelector('.chat-settings-content')
                  .insertAdjacentHTML('beforeend', '<p role="alert">' + escape(error.message) + '</p>');
            })),
    );
    tab(initial).catch((error) => {
      node.querySelector('.chat-settings-content').innerHTML =
        '<p role="alert">' +
        escape(error.message) +
        '</p><button class="btn" type="button" data-close-settings>Close</button>';
      node.querySelector('[data-close-settings]').onclick = () => node.close();
    });
    scheduleProfiles();
  } finally {
    settingsOpening = false;
  }
}
  document.addEventListener(
    'click',
    (event) => {
      if (!current()) return;
      const target = event.target.closest(
        '.brand-account,[data-user-settings],[data-chat-blocked],[data-notification-sounds],[data-jump="account"],[data-jump="profile"],[data-jump="stats"],[data-jump="guide"],[data-jump="themes"],[data-jump="settings"]',
      );
      if (!target || target.closest('.user-settings')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const page = target.dataset.jump;
      const targetSettings = page === 'settings' || target.matches('.shell-settings-open,[data-shell-settings-open]');
      settings(
        target.hasAttribute('data-chat-blocked')
          ? 'blocked'
          : target.hasAttribute('data-notification-sounds')
            ? 'notifications'
            : target.hasAttribute('data-theme-cycle') || page === 'themes'
              ? 'theme'
              : page === 'stats'
                ? 'statistics'
                : page === 'guide'
                  ? 'help'
                  : 'profile',
        targetSettings ? 'settings' : page,
      );
    },
    true,
  );
  window.openChatSettings = settings;
  const calendarReportKeys = new Map();
  function chatCalendarReportKey(store, groupId, category, text) {
    const id = String(groupId) + '\n' + String(category) + '\n' + String(text);
    let key = store.get(id);
    if (typeof key !== 'string' || !key) {
      key = 'gcw-report-' + crypto.randomUUID();
      store.set(id, key);
    }
    return key;
  }
  function chatCalendarReportDone(store, groupId, category, text) {
    store.delete(String(groupId) + '\n' + String(category) + '\n' + String(text));
  }
  function chatGroupReportCategory(user, options, teacher) {
    if (options && options.category) return options.category;
    return user && (user.role === 'ADMIN' || user.role === 'DEVELOPER' || teacher) ? 'learning' : 'personal';
  }
  window.sendGroupChatMessage = async function(groupId, text, options) {
    if (!signedIn() && typeof checkAuth === 'function') {
      try { await checkAuth(); } catch {}
    }
    if (!signedIn()) return;
    if (!ready) {
      connect();
      await new Promise((resolve) => {
        let attempts = 0;
        const check = () => {
          if (ready || attempts > 20) return resolve();
          attempts++;
          setTimeout(check, 100);
        };
        check();
      });
    }
    const numId = Number(groupId);
    const openRes = await request('open', { kind: 'group', groupId: numId });
    if (openRes && openRes.roomId) {
      const category = chatGroupReportCategory(signedIn(), options, typeof isTeacher === 'function' && isTeacher());
      const clientKey = chatCalendarReportKey(calendarReportKeys, numId, category, text);
      const result = await request('send', {
        roomId: openRes.roomId,
        category,
        clientKey,
        text
      });
      chatCalendarReportDone(calendarReportKeys, numId, category, text);
      return result;
    }
  };
  window.sendDirectChatMessage = async function(accountId, text, options) {
    if (!signedIn() && typeof checkAuth === 'function') {
      try { await checkAuth(); } catch {}
    }
    if (!signedIn()) return;
    if (!ready) {
      connect();
      await new Promise((resolve) => {
        let attempts = 0;
        const check = () => {
          if (ready || attempts > 20) return resolve();
          attempts++;
          setTimeout(check, 100);
        };
        check();
      });
    }
    const accId = /^[0-9]+$/.test(String(accountId)) ? Number(accountId) : accountId;
    const openRes = await request('open', { kind: 'direct', accountId: accId });
    if (openRes && openRes.roomId) {
      const category = (options && options.category) || 'learning';
      const clientKey = 'direct-' + String(accId) + '-' + Date.now();
      const result = await request('send', {
        roomId: openRes.roomId,
        category,
        clientKey,
        text
      });
      return result;
    }
  };
  const msgProf = el('msgProfile');
  if (msgProf) {
    msgProf.onclick = (e) => {
      e.stopPropagation();
      const popover = document.getElementById('chatRailProfilePopover') || document.getElementById('userProfilePopover');
      if (popover) {
        if (!popover.innerHTML.trim() && typeof window.paintUserProfilePill === 'function') {
          window.paintUserProfilePill();
        }
        const willOpen = popover.hidden;
        document.querySelectorAll('.user-profile-popover').forEach((p) => {
          if (p !== popover) {
            p.hidden = true;
            const otherBtn = p.closest('.user-profile-pill-wrap')?.querySelector('.user-profile-pill, #msgProfile');
            if (otherBtn) {
              otherBtn.classList.remove('is-open');
              otherBtn.setAttribute('aria-expanded', 'false');
            }
          }
        });
        popover.hidden = !willOpen;
        msgProf.classList.toggle('is-open', willOpen);
        msgProf.setAttribute('aria-expanded', String(willOpen));
      } else {
        settings();
      }
    };
  }
  el('msgSettings').onclick = settings;
  el('msgNew').onclick = newChat;
  el('msgContacts').onclick = showContacts;
  el('msgContactsTab').onclick = showContacts;
  el('msgChats').onclick = () => {
    if (!ready) connect(true);
    listMode = 'chats';
    el('msgRoomSearch').value = '';
    badge();
    paintRooms();
    panel('left', true);
  };
  const statusEl = el('msgStatus');
  if (statusEl) {
    statusEl.onclick = () => {
      if (!ready) connect(true);
    };
  }
  el('msgHideList').onclick = () => {
    panel('left', false);
    scheduleRead();
  };
  el('msgListBack').onclick = () => panel('left', true);
  el('msgHideInfo').onclick = () => {
    rightMode = '';
    panel('right', false);
    scheduleRead();
  };
  el('msgSearch').onclick = showSearch;
  el('msgInfo').onclick = () => {
    if (prefs.right && rightMode === 'info' && !el('msgRight').hidden) {
      rightMode = '';
      panel('right', false);
      scheduleRead();
      return;
    }
    showInfo(infoTab).catch((error) => status(error.message));
  };
  el('msgRoomInfo').onclick = el('msgInfo').onclick;
  el('msgRoomSearch').oninput = () => {
    paintRooms();
    scheduleLiveLookup();
  };
  el('msgUnread').onclick = () => {
    unreadOnly = !unreadOnly;
    el('msgUnread').setAttribute('aria-pressed', String(unreadOnly));
    paintRooms();
  };
  el('msgLatest').onclick = () => {
    timeline.scrollTop = timeline.scrollHeight;
    el('msgLatest').hidden = true;
    scheduleRead();
  };
  let dockPos = { x: 24, y: null };
  let dockDragging = false;
  let dockDragMoved = false;
  let dockDragStart = { x: 0, y: 0 };
  let dockDragOrigin = { x: 0, y: 0 };

  function checkDockCollision() {
    const dock = el('chatDockWidget');
    if (!dock || dock.hidden) return;
    const dockRect = dock.getBoundingClientRect();
    if (dockRect.width === 0 || dockRect.height === 0) return;
    const testRight = dock.classList.contains('is-compact-oval') ? dockRect.left + 240 : dockRect.right;
    const testBottom = dockRect.bottom;
    const testTop = dockRect.top;
    const testLeft = dockRect.left;
    const candidates = document.querySelectorAll('input:not([type="hidden"]),textarea,select,[contenteditable="true"]');
    let collided = false;
    for (const item of candidates) {
      if (dock.contains(item) || item.closest('#messages') || item.closest('#chatMiniWindow')) continue;
      const s = window.getComputedStyle(item);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') continue;
      const r = item.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (testLeft < r.right && testRight > r.left && testTop < r.bottom && testBottom > r.top) {
        collided = true;
        break;
      }
    }
    dock.classList.toggle('is-compact-oval', collided);
  }

  function cleanInitials(name) {
    const raw = String(name || '').split(/[·•]/)[0].trim();
    return initials(raw);
  }

  function syncPeerToWidgets() {
    const r = data.rooms.find((item) => item.id === room);
    if (!r && room) return;
    const title = r ? roomTitle(r) : 'Messages';
    const initialsText = cleanInitials(title);
    const dock = el('chatDockWidget');
    if (dock) {
      const avatarEl = el('chatDockAvatar');
      const titleEl = el('chatDockTitle');
      if (avatarEl) avatarEl.textContent = initialsText;
      if (titleEl) titleEl.textContent = title;
    }
    const mini = el('chatMiniWindow');
    if (mini) {
      const miniAvatar = el('miniRoomAvatar');
      const miniTitle = el('miniRoomTitle');
      if (miniAvatar) miniAvatar.textContent = initialsText;
      if (miniTitle) miniTitle.textContent = title;
      syncMiniTimeline();
    }
  }

  function syncMiniIcons(root) {
    const target = root || el('chatMiniWindow');
    if (!target) return;
    window.lucide?.createIcons({ nameAttr: 'data-chat-icon', root: target });
    window.lucide?.createIcons({ nameAttr: 'data-lucide', root: target });
    target.querySelectorAll('svg[data-chat-icon], svg[data-lucide]').forEach((node) => {
      node.removeAttribute('data-chat-icon');
      node.removeAttribute('data-lucide');
    });
  }

  const miniAudioSet = new WeakSet();
  function watchMiniAudio(root) {
    if (!root) return;
    root.querySelectorAll('[data-mini-audio-card]').forEach((card) => {
      const audio = card.querySelector('audio');
      if (!audio || miniAudioSet.has(audio)) return;
      miniAudioSet.add(audio);
      const btn = card.querySelector('[data-mini-audio-play]');
      const wave = card.querySelector('.chat-mini-audio-wave');
      const dur = card.querySelector('.chat-mini-audio-duration');
      const formatTime = (v) => {
        const s = Math.floor(Number.isFinite(v) ? v : 0);
        return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
      };
      const sync = () => {
        const isPaused = audio.paused;
        if (btn) {
          btn.innerHTML = icon(isPaused ? 'play' : 'pause');
          btn.setAttribute('aria-label', isPaused ? 'Play audio' : 'Pause audio');
          btn.title = isPaused ? 'Play audio' : 'Pause audio';
          syncMiniIcons(btn);
          icons();
        }
        if (dur) {
          const cur = formatTime(audio.currentTime);
          const total = Number.isFinite(audio.duration) && audio.duration > 0 ? formatTime(audio.duration) : '';
          dur.textContent = total ? (isPaused && audio.currentTime === 0 ? total + ' · Voice recording' : cur + ' / ' + total) : (isPaused ? 'Voice recording' : cur);
        }
        if (wave) {
          const pct = Number.isFinite(audio.duration) && audio.duration > 0 ? (audio.currentTime / audio.duration) * 100 : 0;
          const spans = wave.querySelectorAll('span');
          spans.forEach((bar, i) => {
            bar.classList.toggle('played', (i / spans.length) * 100 <= pct);
          });
        }
      };
      for (const ev of ['loadedmetadata', 'durationchange', 'timeupdate', 'play', 'pause', 'ended']) {
        audio.addEventListener(ev, sync);
      }
      sync();
    });
  }

  const miniVideosSet = new WeakSet();
  function watchMiniRoundVideos(root) {
    if (!root) return;
    root.querySelectorAll('.chat-mini-round-video-bubble video').forEach((video) => {
      if (miniVideosSet.has(video)) return;
      miniVideosSet.add(video);
      video.loop = false;
      video.removeAttribute('loop');
      video.preload = 'auto';
      const bubble = video.parentElement;
      const id = bubble?.dataset.fileId || '';
      const cover = document.createElement('canvas');
      cover.className = 'chat-mini-video-cover';
      cover.width = 240;
      cover.height = 240;
      cover.setAttribute('aria-hidden', 'true');
      video.after(cover);
      const context = cover.getContext('2d');
      if (!context) return;
      let painted = false;
      const poster = (typeof videoPosters !== 'undefined' && id) ? videoPosters.get(id) : null;
      if (poster) {
        video.poster = poster;
        const img = new Image();
        img.onload = () => {
          if (!painted) {
            context.drawImage(img, 0, 0, 240, 240);
            painted = true;
            bubble.classList.add('has-video-frame');
          }
        };
        img.src = poster;
      }
      const staging = document.createElement('canvas');
      staging.width = 240;
      staging.height = 240;
      const stage = staging.getContext('2d');
      const probe = document.createElement('canvas');
      probe.width = 8;
      probe.height = 8;
      const pixels = probe.getContext('2d', { willReadFrequently: true });
      let callback = 0;
      let restarting = false;
      const duration = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0);
      const restart = () => {
        if (video.seeking || restarting || !video.isConnected) return;
        restarting = true;
        video.currentTime = 0;
        video.play().catch(() => {});
      };
      const checkEnd = () => {
        const end = duration();
        if (end > 0 && !video.paused && !video.seeking && !restarting && video.currentTime >= end - Math.min(end / 4, 0.08)) {
          restart();
        }
      };
      const draw = () => {
        if (video.readyState < 2 || video.seeking || restarting || !video.videoWidth) return;
        try {
          const side = Math.min(video.videoWidth, video.videoHeight);
          stage.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, 240, 240);
          const end = duration();
          if (!end || video.currentTime < 0.15 || video.currentTime > end - 0.15) {
            pixels.drawImage(staging, 0, 0, 8, 8);
            const data = pixels.getImageData(0, 0, 8, 8).data;
            let black = true;
            for (let i = 0; i < data.length; i += 4) {
              if (data[i] > 6 || data[i + 1] > 6 || data[i + 2] > 6) {
                black = false;
                break;
              }
            }
            if (black) return;
          }
          context.drawImage(staging, 0, 0);
          painted = true;
          bubble.classList.add('has-video-frame');
        } catch {}
      };
      const loop = () => {
        if (!video.isConnected) return;
        draw();
        checkEnd();
        if ('requestVideoFrameCallback' in video) {
          callback = video.requestVideoFrameCallback(() => loop());
        } else {
          callback = requestAnimationFrame(loop);
        }
      };
      const syncPlayState = () => {
        const isPaused = video.paused;
        bubble.classList.toggle('is-playing', !isPaused);
        const playBtn = bubble.querySelector('[data-mini-round-play]');
        if (playBtn) {
          playBtn.innerHTML = icon(isPaused ? 'play' : 'pause');
          playBtn.setAttribute('aria-label', isPaused ? 'Play video' : 'Pause video');
          playBtn.title = isPaused ? 'Play video' : 'Pause video';
          syncMiniIcons(playBtn);
        }
      };
      video.addEventListener('play', () => {
        restarting = false;
        syncPlayState();
        loop();
      });
      video.addEventListener('pause', () => {
        if (!restarting) {
          if ('cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(callback);
          else cancelAnimationFrame(callback);
        }
        syncPlayState();
      });
      video.addEventListener('loadeddata', () => {
        draw();
        syncPlayState();
      });
      video.addEventListener('canplay', () => {
        draw();
        syncPlayState();
      });
      video.addEventListener('seeked', () => {
        restarting = false;
        draw();
      });
      video.addEventListener('ended', restart);
      syncPlayState();
      draw();
      video.play().catch(() => {});
    });
  }

  function syncMiniTimeline() {
    const miniTl = el('miniTimeline');
    if (!miniTl || el('chatMiniWindow')?.hidden) return;
    const r = data.rooms.find((item) => item.id === room);
    const peerInitials = cleanInitials(r ? roomTitle(r) : (el('miniRoomTitle')?.textContent || ''));
    const msgs = timeline.querySelectorAll('.msg-message');
    if (!msgs.length) {
      miniTl.innerHTML = '<p style="color:var(--mute);font-size:12px;text-align:center;margin:auto;">No messages yet</p>';
      return;
    }
    const miniFormatSize = (s) => (s > 1048576 ? (s / 1048576).toFixed(1) + ' MB' : Math.ceil((s || 0) / 1024) + ' KB');
    const miniAudioMarkup = (src, label) => {
      const bars = [4, 7, 12, 16, 9, 14, 18, 11, 7, 13, 16, 9, 12, 17, 14, 9, 7, 12, 8, 5, 10, 14, 8, 4]
        .map((h) => '<span style="height:' + h + 'px"></span>')
        .join('');
      return '<div class="chat-mini-audio-card" data-mini-audio-card>' +
        '<audio src="' + src + '" preload="metadata"></audio>' +
        '<button type="button" class="chat-mini-audio-play" data-mini-audio-play aria-label="Play audio" title="Play audio">' +
        icon('play') +
        '</button>' +
        '<div class="chat-mini-audio-track">' +
        '<div class="chat-mini-audio-wave">' + bars + '</div>' +
        '<span class="chat-mini-audio-duration">0:00 · ' + escape(label || 'Voice recording') + '</span>' +
        '</div>' +
        '</div>';
    };
    const miniVideoMarkup = (src, fileId) => {
      return '<div class="chat-mini-round-video-bubble" data-mini-round-video data-file-id="' + escape(fileId || '') + '">' +
        '<video src="' + src + '" autoplay muted loop playsinline preload="auto"></video>' +
        '<button type="button" class="chat-round-sound" data-mini-round-sound aria-label="Enable sound" title="Enable sound" aria-pressed="false">' +
        icon('volume-x') +
        '</button>' +
        '<button type="button" class="chat-round-play" data-mini-round-play aria-label="Play video" title="Play video">' +
        icon('play') +
        '</button>' +
        '</div>';
    };
    let html = '';
    msgs.forEach((m) => {
      const sId = m.dataset.senderId != null && String(m.dataset.senderId).trim() !== '' ? String(m.dataset.senderId) : '';
      const user = typeof signedIn === 'function' ? signedIn() : null;
      const prof = typeof data !== 'undefined' ? data?.profile : null;
      const myAcc = typeof account !== 'undefined' ? account : '';
      const myId = typeof myAccountId === 'function' ? myAccountId() : '';
      const canonical = (val) => {
        const s = String(val ?? '').trim();
        const n = Number(s);
        return Number.isFinite(n) && s !== '' ? String(n) : s;
      };
      const rawOwn = [myId, myAcc, prof?.id, prof?.login, user?.id, user?.login].filter(Boolean);
      const ownIds = new Set([
        ...rawOwn.map(String),
        ...rawOwn.map(canonical),
      ].filter(Boolean));
      const ownNames = new Set([
        String(prof?.name || ''),
        String(user?.name || ''),
        String(user?.login || ''),
      ].filter(Boolean));
      const cSId = canonical(sId);
      const own = (sId ? (ownIds.has(sId) || (cSId && ownIds.has(cSId))) : (m.classList.contains('is-own') || Boolean(m.dataset.senderName && ownNames.has(m.dataset.senderName)))) ||
        Boolean(m.dataset.clientKey && typeof pending !== 'undefined' && pending?.clientKey === m.dataset.clientKey);
      const initials = cleanInitials(m.dataset.senderName || peerInitials);
      const textEl = m.querySelector('.chat-message-text');
      const text = textEl ? (textEl.innerText || textEl.textContent || '').trim() : '';
      const timeEl = m.querySelector('.chat-message-foot time') || m.querySelector('time');
      const time = timeEl ? (timeEl.innerText || timeEl.textContent || '').trim() : '';

      let textHtml = '';
      let formatObj = null;
      let rawText = '';
      let filesHtml = '';
      let msgFiles = [];
      try {
        if (m.dataset.content) {
          const parsed = JSON.parse(m.dataset.content);
          if (parsed[1]) rawText = parsed[1];
          if (parsed[2]) formatObj = parsed[2];
          if (Array.isArray(parsed[3])) msgFiles = parsed[3];
        }
      } catch {}

      if (formatObj && window.TextColors && (rawText || text)) {
        textHtml = window.TextColors.html(rawText || text, formatObj);
      } else if (textEl && textEl.innerHTML && textEl.innerHTML.includes('style=')) {
        textHtml = textEl.innerHTML;
      } else {
        textHtml = escape(text);
      }

      if (msgFiles.length) {
        filesHtml = msgFiles.map((f) => {
          const fname = escape(f.name || 'File');
          const fsize = f.size ? miniFormatSize(f.size) : '';
          const furl = f.url ? escape(f.url) : '#';
          const isImg = f.mime?.startsWith('image/') || /\.(heic|heif|jpe?g|png|gif|webp)$/i.test(f.name || '');
          if (isImg && f.url) {
            return '<button type="button" class="chat-mini-image-preview" data-photo-preview="' + furl + '" aria-label="' + fname + '"><img src="' + furl + '" alt="' + fname + '" loading="lazy"></button>';
          }
          if (f.mime?.startsWith('video/') && /^video-\d+\.(webm|mp4)$/i.test(f.name || '')) {
            return miniVideoMarkup(furl, f.id);
          }
          if (f.mime?.startsWith('audio/')) {
            return miniAudioMarkup(furl, f.name);
          }
          return '<a href="' + furl + '" target="_blank" rel="noopener" class="chat-mini-file-card">' +
            '<span class="chat-mini-file-icon">' +
            '<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>' +
            '</span>' +
            '<div class="chat-mini-file-info">' +
            '<span class="chat-mini-file-name">' + fname + '</span>' +
            (fsize ? '<span class="chat-mini-file-size">' + escape(fsize) + '</span>' : '') +
            '</div>' +
            '</a>';
        }).join('');
      } else {
        const fileEls = m.querySelectorAll('.chat-file');
        if (fileEls.length) {
          filesHtml = Array.from(fileEls).map((el) => {
            if (el.classList.contains('chat-round-video')) {
              const vid = el.querySelector('video');
              const vsrc = vid ? escape(vid.src) : '#';
              const fid = el.dataset.fileId || '';
              return miniVideoMarkup(vsrc, fid);
            }
            if (el.classList.contains('chat-audio')) {
              const aud = el.querySelector('audio');
              const asrc = aud ? escape(aud.src) : '#';
              const label = aud?.getAttribute('aria-label') || 'Voice recording';
              return miniAudioMarkup(asrc, label);
            }
            const img = el.querySelector('img');
            if (img) {
              const src = escape(img.src);
              return '<button type="button" class="chat-mini-image-preview" data-photo-preview="' + src + '" aria-label="' + escape(img.alt || 'image') + '"><img src="' + src + '" alt="' + escape(img.alt || 'image') + '"></button>';
            }
            const label = el.getAttribute('aria-label') || el.innerText || 'File';
            return '<div class="chat-mini-file-card">' +
              '<span class="chat-mini-file-icon">' +
              '<svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>' +
              '</span>' +
              '<div class="chat-mini-file-info"><span class="chat-mini-file-name">' + escape(label) + '</span></div>' +
              '</div>';
          }).join('');
        }
      }

      if (text || filesHtml) {
        const fwdBtn = m.querySelector('.chat-forwarded');
        const fwdText = fwdBtn ? (fwdBtn.innerText || fwdBtn.textContent || '').trim() : '';
        const fwdHtml = fwdText ? '<div class="chat-mini-forwarded-badge">' + escape(fwdText) + '</div>' : '';
        const bubbleInner = fwdHtml + filesHtml + (textHtml ? '<div class="chat-mini-msg-text">' + textHtml + '</div>' : '');
        if (own) {
          let receiptHtml = '';
          const origReceipt = m.querySelector('.msg-receipt');
          const isRead = origReceipt ? (origReceipt.classList.contains('is-read') || origReceipt.classList.contains('is-read-some')) : false;
          const isDelivered = origReceipt ? (origReceipt.classList.contains('is-delivered') && !isRead) : false;
          const cls = isRead ? 'is-read' : (isDelivered ? 'is-delivered' : 'is-sent');
          const ariaLabel = origReceipt?.getAttribute('aria-label') || (isRead ? 'Read' : (isDelivered ? 'Delivered' : 'Sent'));
          const title = origReceipt?.getAttribute('title') || ariaLabel;
          const checkSvg = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 6L9 17l-5-5"/></svg>';
          const doubleCheckSvg = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 6L7 17l-5-5"/><path d="M22 10l-7.5 7.5L13 16"/></svg>';
          const svgIcon = (isRead || isDelivered) ? doubleCheckSvg : checkSvg;
          receiptHtml = '<span class="chat-mini-receipt ' + cls + '" aria-label="' + escape(ariaLabel) + '" title="' + escape(title) + '">' + svgIcon + '</span>';
          html += '<div class="chat-mini-msg-row own">' +
            '<div class="chat-mini-msg-bubble">' + bubbleInner + '</div>' +
            '<span class="chat-mini-msg-time">' + (time ? escape(time) : '') + (receiptHtml ? ' ' + receiptHtml : '') + '</span>' +
            '</div>';
        } else {
          html += '<div class="chat-mini-msg-row other">' +
            '<span class="chat-mini-msg-avatar">' + escape(initials) + '</span>' +
            '<div class="chat-mini-msg-body">' +
            '<div class="chat-mini-msg-bubble">' + bubbleInner + '</div>' +
            (time ? '<span class="chat-mini-msg-time">' + escape(time) + '</span>' : '') +
            '</div>' +
            '</div>';
        }
      }
    });
    miniTl.innerHTML = html;
    miniTl.scrollTop = miniTl.scrollHeight;
    watchMiniAudio(miniTl);
    watchMiniRoundVideos(miniTl);
    syncMiniIcons(miniTl);
  }

  function syncMiniAttachments() {
    const container = el('miniAttachments');
    if (!container) return;
    if (!files || !files.length) {
      container.innerHTML = '';
      container.hidden = true;
      return;
    }
    container.hidden = false;
    let html = '';
    for (const f of files) {
      html += '<span class="chat-mini-file-chip">' +
        '<svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>' +
        '<span>' + escape(f.name || 'file') + '</span>' +
        '<button type="button" data-mini-remove-file="' + escape(f.id) + '" title="Remove file" aria-label="Remove file">✕</button>' +
        '</span>';
    }
    container.innerHTML = html;
  }

  function openMiniWindowFromDock() {
    const dock = el('chatDockWidget');
    const mini = el('chatMiniWindow');
    if (!mini) return;
    let anchorLeft = 24;
    if (dock) {
      const rect = dock.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const desiredH = 460;
      const desiredW = 340;
      anchorLeft = Math.max(12, Math.min(window.innerWidth - desiredW - 12, rect.left));
      if (spaceBelow >= desiredH || spaceBelow >= spaceAbove) {
        const topPos = Math.min(window.innerHeight - desiredH - 12, rect.bottom + 8);
        mini.style.top = topPos + 'px';
        mini.style.bottom = 'auto';
      } else {
        const topPos = Math.max(12, rect.top - desiredH - 8);
        mini.style.top = topPos + 'px';
        mini.style.bottom = 'auto';
      }
      mini.style.left = anchorLeft + 'px';
      mini.style.right = 'auto';
      dock.hidden = true;
    }
    mini.hidden = false;
    syncPeerToWidgets();
    syncMiniAttachments();
    autoFitMiniInput();
    if (typeof scheduleRead === 'function') scheduleRead();
  }

  function restoreDockFromMini() {
    const mini = el('chatMiniWindow');
    const dock = el('chatDockWidget');
    if (mini) mini.hidden = true;
    if (dock) {
      dock.hidden = false;
      if (dockPos.y !== null) {
        dock.style.left = dockPos.x + 'px';
        dock.style.top = dockPos.y + 'px';
        dock.style.bottom = 'auto';
        dock.style.right = 'auto';
      }
      checkDockCollision();
    }
  }

  function renderPeerDropdown() {
    const list = el('miniPeerList');
    if (!list) return;
    const availableRooms = data.rooms.filter((r) => !r.archived);
    if (!availableRooms.length && !data.contacts.length) {
      list.innerHTML = '<div style="font-size:12px;color:var(--mute);padding:6px 8px;">No conversations</div>';
      return;
    }
    let html = '';
    for (const r of availableRooms) {
      const isSel = r.id === room;
      const title = roomTitle(r);
      const initialsText = cleanInitials(title);
      const snippet = r.lastMessage?.text ? escape(r.lastMessage.text.slice(0, 30)) : 'Active';
      html += '<button type="button" class="chat-mini-peer-item ' + (isSel ? 'selected' : '') + '" data-mini-room-id="' + escape(r.id) + '">' +
        '<span class="chat-mini-avatar">' + escape(initialsText) + '</span>' +
        '<div class="chat-mini-peer-meta">' +
        '<strong>' + escape(title) + '</strong>' +
        '<small>' + snippet + '</small>' +
        '</div>' +
        (isSel ? '<span class="chat-mini-peer-check">✓</span>' : '') +
        '</button>';
    }
    list.innerHTML = html;
  }

  const dockElem = el('chatDockWidget');
  if (dockElem) {
    dockElem.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      dockDragging = true;
      dockDragMoved = false;
      dockDragStart = { x: e.clientX, y: e.clientY };
      const r = dockElem.getBoundingClientRect();
      dockDragOrigin = { x: r.left, y: r.top };
      dockElem.setPointerCapture(e.pointerId);
    });

    dockElem.addEventListener('pointermove', (e) => {
      if (!dockDragging) return;
      const dx = e.clientX - dockDragStart.x;
      const dy = e.clientY - dockDragStart.y;
      if (!dockDragMoved && Math.hypot(dx, dy) > 4) {
        dockDragMoved = true;
        dockElem.classList.add('is-dragging');
      }
      if (dockDragMoved) {
        const r = dockElem.getBoundingClientRect();
        const minX = 12, maxX = window.innerWidth - r.width - 12;
        const minY = 12, maxY = window.innerHeight - r.height - 12;
        const nextX = Math.max(minX, Math.min(maxX, dockDragOrigin.x + dx));
        const nextY = Math.max(minY, Math.min(maxY, dockDragOrigin.y + dy));
        dockElem.style.left = nextX + 'px';
        dockElem.style.top = nextY + 'px';
        dockElem.style.bottom = 'auto';
        dockElem.style.right = 'auto';
        dockPos = { x: nextX, y: nextY };
        checkDockCollision();
      }
    });

    const finishDrag = (e) => {
      if (!dockDragging) return;
      dockDragging = false;
      dockElem.classList.remove('is-dragging');
      try { dockElem.releasePointerCapture(e.pointerId); } catch {}
    };
    dockElem.addEventListener('pointerup', finishDrag);
    dockElem.addEventListener('pointercancel', finishDrag);
  }

  window.addEventListener('scroll', checkDockCollision, { passive: true });
  window.addEventListener('resize', checkDockCollision, { passive: true });

  const winClose = el('msgWinClose');
  if (winClose) {
    winClose.onclick = () => {
      const mini = el('chatMiniWindow');
      const dock = el('chatDockWidget');
      if (mini) mini.hidden = true;
      if (dock) dock.hidden = true;
      window.enquizVisit('home');
    };
  }

  const winMin = el('msgWinMin');
  if (winMin) {
    winMin.onclick = () => {
      syncPeerToWidgets();
      const mini = el('chatMiniWindow');
      const dock = el('chatDockWidget');
      if (mini) mini.hidden = true;
      if (dock) {
        dock.hidden = false;
        checkDockCollision();
      }
      window.enquizVisit('home');
    };
  }

  const winExpand = el('msgWinExpand');
  if (winExpand) {
    winExpand.onclick = () => {
      openMiniWindowFromDock();
      window.enquizVisit('home');
    };
  }

  const miniClose = el('miniWinClose');
  if (miniClose) {
    miniClose.onclick = () => {
      const mini = el('chatMiniWindow');
      const dock = el('chatDockWidget');
      if (mini) mini.hidden = true;
      if (dock) dock.hidden = true;
    };
  }

  const miniMin = el('miniWinMin');
  if (miniMin) {
    miniMin.onclick = () => {
      restoreDockFromMini();
    };
  }

  const miniMax = el('miniWinMax');
  if (miniMax) {
    miniMax.onclick = () => {
      const mini = el('chatMiniWindow');
      const dock = el('chatDockWidget');
      if (mini) mini.hidden = true;
      if (dock) dock.hidden = true;
      window.enquizVisit('messages');
    };
  }

  const dockClose = el('chatDockClose');
  if (dockClose) {
    dockClose.onclick = (e) => {
      e.stopPropagation();
      const dock = el('chatDockWidget');
      if (dock) dock.hidden = true;
    };
  }

  const dockExpand = el('chatDockExpand');
  if (dockExpand) {
    dockExpand.onclick = (e) => {
      e.stopPropagation();
      openMiniWindowFromDock();
    };
  }

  if (dockElem) {
    dockElem.onclick = (e) => {
      if (dockDragMoved) {
        dockDragMoved = false;
        return;
      }
      if (e.target.closest('button')) return;
      openMiniWindowFromDock();
    };
  }

  const peerTrigger = el('miniPeerSelector');
  const peerDropdown = el('miniPeerDropdown');
  if (peerTrigger && peerDropdown) {
    peerTrigger.onclick = (e) => {
      e.stopPropagation();
      const isHidden = peerDropdown.hidden;
      peerDropdown.hidden = !isHidden;
      peerTrigger.setAttribute('aria-expanded', String(isHidden));
      if (isHidden) renderPeerDropdown();
    };

    peerDropdown.onclick = async (e) => {
      const item = e.target.closest('[data-mini-room-id]');
      if (!item) return;
      const targetRoom = item.dataset.miniRoomId;
      if (targetRoom) {
        await openRoom(targetRoom);
        peerDropdown.hidden = true;
        peerTrigger.setAttribute('aria-expanded', 'false');
        syncPeerToWidgets();
      }
    };

    document.addEventListener('click', (e) => {
      if (!peerDropdown.hidden && !peerDropdown.contains(e.target) && !peerTrigger.contains(e.target)) {
        peerDropdown.hidden = true;
        peerTrigger.setAttribute('aria-expanded', 'false');
      }
    });
  }

  const miniWindow = el('chatMiniWindow');
  const miniHead = miniWindow?.querySelector('.chat-mini-head');
  let miniDragging = false;
  let miniDragMoved = false;
  let miniDragStart = { x: 0, y: 0 };
  let miniDragOrigin = { x: 0, y: 0 };

  if (miniHead && miniWindow) {
    miniHead.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      miniDragging = true;
      miniDragMoved = false;
      miniDragStart = { x: e.clientX, y: e.clientY };
      const r = miniWindow.getBoundingClientRect();
      miniDragOrigin = { x: r.left, y: r.top };
      miniHead.setPointerCapture(e.pointerId);
    });

    miniHead.addEventListener('pointermove', (e) => {
      if (!miniDragging) return;
      const dx = e.clientX - miniDragStart.x;
      const dy = e.clientY - miniDragStart.y;
      if (!miniDragMoved && Math.hypot(dx, dy) > 4) {
        miniDragMoved = true;
        miniWindow.classList.add('is-dragging');
      }
      if (miniDragMoved) {
        const r = miniWindow.getBoundingClientRect();
        const minX = 12, maxX = window.innerWidth - r.width - 12;
        const minY = 12, maxY = window.innerHeight - r.height - 12;
        const nextX = Math.max(minX, Math.min(maxX, miniDragOrigin.x + dx));
        const nextY = Math.max(minY, Math.min(maxY, miniDragOrigin.y + dy));
        miniWindow.style.left = nextX + 'px';
        miniWindow.style.top = nextY + 'px';
        miniWindow.style.bottom = 'auto';
        miniWindow.style.right = 'auto';
      }
    });

    const finishMiniDrag = (e) => {
      if (!miniDragging) return;
      miniDragging = false;
      miniWindow.classList.remove('is-dragging');
      try { miniHead.releasePointerCapture(e.pointerId); } catch {}
    };
    miniHead.addEventListener('pointerup', finishMiniDrag);
    miniHead.addEventListener('pointercancel', finishMiniDrag);

    let miniResizeTimer = null;
    const miniResizeObs = new ResizeObserver(() => {
      if (!miniWindow.classList.contains('is-resizing')) {
        miniWindow.classList.add('is-resizing');
      }
      clearTimeout(miniResizeTimer);
      miniResizeTimer = setTimeout(() => {
        miniWindow.classList.remove('is-resizing');
      }, 120);
    });
    miniResizeObs.observe(miniWindow);

    miniWindow.addEventListener('pointerdown', (e) => {
      const rect = miniWindow.getBoundingClientRect();
      if (e.clientX >= rect.right - 24 && e.clientY >= rect.bottom - 24) {
        miniWindow.classList.add('is-resizing');
      }
    });
    window.addEventListener('pointerup', () => {
      miniWindow.classList.remove('is-resizing');
    });
  }

  const miniInput = el('miniInput');
  const baseMiniHeight = 460;
  let miniActiveColor = '';
  let miniFormat = null;
  let miniRich = null;
  let miniStart = 0;
  let miniEnd = 0;
  let miniRange = null;

  function syncMiniFromRich() {
    if (!miniRich) return;
    const formatObj = window.TextColors ? window.TextColors.read(miniRich) : null;
    const plain = formatObj?.runs ? formatObj.runs.map((r) => r.text).join('') : (miniRich.textContent || '');
    if (miniInput) miniInput.value = plain;
    miniFormat = formatObj;
    autoFitMiniInput();
  }

  function activateMiniRich() {
    if (!miniRich || !miniRich.hidden) return;
    miniRich.innerHTML = window.TextColors?.html ? window.TextColors.html(miniInput?.value || '', miniFormat) : escape(miniInput?.value || '');
    if (miniInput) miniInput.hidden = true;
    miniRich.hidden = false;
  }

  if (miniInput) {
    miniRich = document.createElement('div');
    miniRich.className = 'text-color-rich chat-mini-textarea';
    miniRich.contentEditable = 'true';
    miniRich.setAttribute('role', 'textbox');
    miniRich.setAttribute('aria-multiline', 'true');
    miniRich.setAttribute('aria-label', miniInput.getAttribute('aria-label') || 'Message text');
    miniRich.dataset.placeholder = miniInput.getAttribute('placeholder') || 'Enter message';
    miniRich.hidden = true;
    miniInput.before(miniRich);

    function captureMiniColorSelection() {
      if (miniRich.hidden) {
        miniStart = miniInput.selectionStart || 0;
        miniEnd = miniInput.selectionEnd || 0;
        return;
      }
      const sel = window.getSelection();
      if (sel && sel.rangeCount && miniRich.contains(sel.anchorNode)) {
        const next = sel.getRangeAt(0).cloneRange();
        const prefix = document.createRange();
        prefix.selectNodeContents(miniRich);
        prefix.setEnd(next.startContainer, next.startOffset);
        miniStart = prefix.toString().length;
        prefix.setEnd(next.endContainer, next.endOffset);
        miniEnd = prefix.toString().length;
        miniRange = next.cloneRange();
      }
    }

    miniRich.addEventListener('pointerup', captureMiniColorSelection);
    miniRich.addEventListener('keyup', captureMiniColorSelection);
    miniRich.addEventListener('blur', () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && miniRich.contains(sel.anchorNode)) {
        miniRange = sel.getRangeAt(0).cloneRange();
      }
    });

    miniRich.addEventListener('input', syncMiniFromRich);
    miniRich.addEventListener('paste', (event) => {
      event.preventDefault();
      const text = event.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
      syncMiniFromRich();
    });

    miniRich.addEventListener('focus', () => {
      if (typeof scheduleRead === 'function') scheduleRead();
    });

    miniRich.addEventListener('keydown', async (event) => {
      if (event.key !== 'Enter') return;
      if (prefs.enter === false || event.shiftKey || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      await submitMiniMessage();
    });
  }

  function autoFitMiniInput() {
    const activeField = (!miniRich?.hidden && miniRich) || miniInput;
    if (!activeField || !miniWindow) return;
    const hasContent = miniRich && !miniRich.hidden ? !!miniRich.textContent : !!miniInput?.value;
    if (!hasContent) {
      activeField.style.height = '';
      activeField.style.overflowY = 'hidden';
      miniWindow.style.height = baseMiniHeight + 'px';
      return;
    }
    activeField.style.height = 'auto';
    const targetHeight = Math.min(120, Math.max(44, activeField.scrollHeight));
    activeField.style.height = targetHeight + 'px';
    const delta = targetHeight - 44;
    const currentTop = miniWindow.getBoundingClientRect().top;
    const maxH = window.innerHeight - currentTop - 12;
    const nextH = Math.min(maxH, baseMiniHeight + delta);
    miniWindow.style.height = nextH + 'px';
    if (targetHeight >= 120) {
      activeField.style.overflowY = 'auto';
    } else {
      activeField.style.overflowY = 'hidden';
    }
  }

  if (miniInput) {
    miniInput.addEventListener('input', autoFitMiniInput);
  }

  const miniAttachBox = el('miniAttachments');
  if (miniAttachBox) {
    miniAttachBox.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mini-remove-file]');
      if (!btn) return;
      const fid = btn.dataset.miniRemoveFile;
      files = files.filter((f) => f.id !== fid);
      syncMiniAttachments();
      paintDraft();
      remember();
    });
  }

  const miniAttachBtn = el('miniAttach');
  if (miniAttachBtn) {
    miniAttachBtn.onclick = () => {
      el('msgFile')?.click();
    };
  }

  const miniEmojiList = [
    '😀','😃','😄','😁','😆','😅','😂','🤣','😊','😇','🙂','🙃','😉','😌','😍','🥰',
    '😘','😗','😙','😚','😋','😛','😜','🤪','😝','🤗','🤭','🤫','🤔','🤐','🤨','😐',
    '😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢',
    '🤮','🤧','🥵','🥶','🥴','😵','🤯','🤠','🥳','😎','🤓','🧐','😕','😟','🙁','😮',
    '😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😖','😣','😞','😓',
    '👍','👎','👌','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','✋','🤚','🖐️',
    '🖖','👋','🤙','💪','🦾','🖕','✍️','🙏','🦶','🦵','👏','🙌','👐','🤲','🤝','🙏',
    '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖',
    '🔥','⭐','✨','⚡','💥','🎉','🎊','🎈','🎁','🏆','🥇','🥈','🥉','🎯','💡','📌'
  ];

  function toggleMiniEmoji(category) {
    const picker = el('miniEmojiPicker');
    const grid = el('miniEmojiGrid');
    const head = el('miniEmojiHead');
    if (!picker || !grid) return;
    if (!picker.hidden && picker.dataset.mode === category) {
      picker.hidden = true;
      el('miniEmoji')?.classList.remove('active');
      el('miniStickers')?.classList.remove('active');
      return;
    }
    picker.dataset.mode = category;
    if (head) head.textContent = category === 'smileys' ? 'Smileys' : 'Emoji';
    if (category === 'smileys') {
      el('miniEmoji')?.classList.add('active');
      el('miniStickers')?.classList.remove('active');
      grid.innerHTML = miniEmojiList.slice(0, 80).map((em) => '<button type="button" data-mini-em="' + em + '">' + em + '</button>').join('');
    } else {
      el('miniStickers')?.classList.add('active');
      el('miniEmoji')?.classList.remove('active');
      grid.innerHTML = miniEmojiList.slice(80).map((em) => '<button type="button" data-mini-em="' + em + '">' + em + '</button>').join('');
    }
    picker.hidden = false;
  }

  const miniEmojiBtn = el('miniEmoji');
  if (miniEmojiBtn) {
    miniEmojiBtn.onclick = () => toggleMiniEmoji('smileys');
  }

  const miniStickersBtn = el('miniStickers');
  if (miniStickersBtn) {
    miniStickersBtn.onclick = () => toggleMiniEmoji('emoji');
  }

  const miniEmojiPicker = el('miniEmojiPicker');
  if (miniEmojiPicker) {
    miniEmojiPicker.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mini-em]');
      if (!btn) return;
      const em = btn.dataset.miniEm;
      if (miniRich && !miniRich.hidden) {
        miniRich.focus();
        if (miniRange && miniRich.contains(miniRange.commonAncestorContainer)) {
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(miniRange);
        }
        document.execCommand('insertText', false, em);
        syncMiniFromRich();
      } else {
        const input = el('miniInput');
        if (input) {
          const start = input.selectionStart != null ? input.selectionStart : input.value.length;
          const end = input.selectionEnd != null ? input.selectionEnd : input.value.length;
          input.setRangeText(em, start, end, 'end');
          input.focus();
          autoFitMiniInput();
        }
      }
      miniEmojiPicker.hidden = true;
      el('miniEmoji')?.classList.remove('active');
      el('miniStickers')?.classList.remove('active');
    });
  }

  document.addEventListener('pointerdown', (e) => {
    const picker = el('miniEmojiPicker');
    if (picker && !picker.hidden && !e.target.closest('#miniEmojiPicker,#miniEmoji,#miniStickers')) {
      picker.hidden = true;
      el('miniEmoji')?.classList.remove('active');
      el('miniStickers')?.classList.remove('active');
    }
  });

  const miniColorInput = el('miniColorInput');
  const miniColor = el('miniColorIndicator');
  if (miniColor && miniColorInput) {
    miniColor.onclick = () => {
      if (miniInput && miniRich) {
        if (!miniRich.hidden) {
          const sel = window.getSelection();
          if (sel && sel.rangeCount && miniRich.contains(sel.anchorNode)) {
            const next = sel.getRangeAt(0).cloneRange();
            const prefix = document.createRange();
            prefix.selectNodeContents(miniRich);
            prefix.setEnd(next.startContainer, next.startOffset);
            miniStart = prefix.toString().length;
            prefix.setEnd(next.endContainer, next.endOffset);
            miniEnd = prefix.toString().length;
            miniRange = next.cloneRange();
          }
        } else {
          miniStart = miniInput.selectionStart || 0;
          miniEnd = miniInput.selectionEnd || 0;
        }
      }
      try {
        if (typeof miniColorInput.showPicker === 'function') miniColorInput.showPicker();
        else miniColorInput.click();
      } catch {
        miniColorInput.click();
      }
    };
    miniColorInput.oninput = () => {
      const color = miniColorInput.value;
      if (!color) return;
      miniActiveColor = color;
      miniColor.style.background = color;

      if (!miniRich) {
        if (miniInput) miniInput.style.color = color;
        return;
      }

      activateMiniRich();
      miniRich.focus();

      const sel = window.getSelection();
      if (sel) {
        const walker = document.createTreeWalker(miniRich, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let node;
        while ((node = walker.nextNode())) nodes.push(node);
        let offset = 0;
        const next = document.createRange();
        next.selectNodeContents(miniRich);
        next.collapse(false);
        for (const text of nodes) {
          if (miniStart >= offset && miniStart <= offset + text.length) {
            next.setStart(text, miniStart - offset);
            break;
          }
          offset += text.length;
        }
        offset = 0;
        for (const text of nodes) {
          if (miniEnd >= offset && miniEnd <= offset + text.length) {
            next.setEnd(text, miniEnd - offset);
            break;
          }
          offset += text.length;
        }
        sel.removeAllRanges();
        sel.addRange(next);
        miniRange = next.cloneRange();
      }

      const previous = document.queryCommandState('styleWithCSS');
      try {
        document.execCommand('styleWithCSS', false, true);
        document.execCommand('foreColor', false, color);
      } finally {
        document.execCommand('styleWithCSS', false, previous);
      }
      if (sel && sel.rangeCount) {
        miniRange = sel.getRangeAt(0).cloneRange();
      }
      if (miniInput) miniInput.style.color = color;
      syncMiniFromRich();
    };
  }

  const miniTlEl = el('miniTimeline');
  if (miniTlEl) {
    miniTlEl.addEventListener('scroll', () => {
      if (typeof scheduleRead === 'function') scheduleRead();
    });
    miniTlEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-photo-preview]');
      if (button && miniTlEl.contains(button)) {
        event.preventDefault();
        openPhotoPreview(button.dataset.photoPreview, button.querySelector('img')?.alt || '');
        return;
      }
      const playBtn = event.target.closest('[data-mini-audio-play]');
      if (playBtn && miniTlEl.contains(playBtn)) {
        event.preventDefault();
        const card = playBtn.closest('[data-mini-audio-card]');
        const audio = card?.querySelector('audio');
        if (!audio) return;
        if (audio.paused) {
          document.querySelectorAll('audio').forEach((a) => {
            if (a !== audio) a.pause();
          });
          audio.play().catch(() => {});
        } else {
          audio.pause();
        }
        return;
      }
      const roundSoundBtn = event.target.closest('[data-mini-round-sound]');
      if (roundSoundBtn && miniTlEl.contains(roundSoundBtn)) {
        event.preventDefault();
        event.stopPropagation();
        const bubble = roundSoundBtn.closest('[data-mini-round-video]');
        const video = bubble?.querySelector('video');
        if (!video) return;
        video.muted = !video.muted;
        roundSoundBtn.innerHTML = icon(video.muted ? 'volume-x' : 'volume-2');
        roundSoundBtn.title = video.muted ? 'Enable sound' : 'Mute';
        roundSoundBtn.setAttribute('aria-label', roundSoundBtn.title);
        roundSoundBtn.setAttribute('aria-pressed', String(!video.muted));
        syncMiniIcons(roundSoundBtn);
        icons();
        video.play().catch(() => {});
        return;
      }
      const roundPlayBtn = event.target.closest('[data-mini-round-play]') || event.target.closest('[data-mini-round-video]');
      if (roundPlayBtn && miniTlEl.contains(roundPlayBtn)) {
        event.preventDefault();
        const bubble = roundPlayBtn.closest('[data-mini-round-video]') || roundPlayBtn;
        const video = bubble?.querySelector('video');
        if (!video) return;
        if (video.paused) {
          document.querySelectorAll('audio, video').forEach((m) => {
            if (m !== video && m.closest('#chatMiniWindow')) m.pause();
          });
          video.play().catch(() => {});
        } else {
          video.pause();
        }
        return;
      }
    });
  }

  const miniTimelineObserver = new MutationObserver(() => {
    if (!el('chatMiniWindow')?.hidden) {
      syncMiniTimeline();
    }
  });
  if (timeline) {
    miniTimelineObserver.observe(timeline, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-label'] });
  }

  async function submitMiniMessage() {
    const activeField = (!miniRich?.hidden && miniRich) || miniInput;
    if (!activeField) return;
    const val = (activeField.textContent || miniInput?.value || '').trim();
    if (val.length > 4000) {
      status('Maximum message length is 4000 characters.');
      return;
    }
    if (!val && (!files || !files.length)) return;

    let messageFormat = null;
    if (miniRich && !miniRich.hidden && miniFormat?.runs?.length) {
      messageFormat = window.TextColors?.trim ? window.TextColors.trim(miniFormat, val) : miniFormat;
    } else if (miniActiveColor && val) {
      messageFormat = { runs: [{ text: val, marks: { color: miniActiveColor } }] };
    }

    if (miniInput) miniInput.value = '';
    if (miniRich) {
      miniRich.innerHTML = '';
      miniRich.hidden = true;
      if (miniInput) miniInput.hidden = false;
    }
    miniFormat = null;

    if (composer) composer.value = val;
    format = messageFormat;

    autoFitMiniInput();
    await send();
    syncMiniTimeline();
    syncMiniAttachments();
  }

  const miniForm = el('miniComposer');
  if (miniForm) {
    miniForm.onsubmit = async (e) => {
      e.preventDefault();
      await submitMiniMessage();
    };
  }

  if (miniInput) {
    let miniComposing = false;
    let miniShifted = false;
    miniInput.addEventListener('focus', () => {
      if (typeof scheduleRead === 'function') scheduleRead();
    });
    miniInput.addEventListener('compositionstart', () => { miniComposing = true; });
    miniInput.addEventListener('compositionend', () => { miniComposing = false; });
    miniInput.addEventListener('keydown', async (event) => {
      if (event.key !== 'Enter') return;
      miniShifted = event.shiftKey;
      if (prefs.enter === false || miniShifted || event.isComposing || miniComposing || event.keyCode === 229) return;
      event.preventDefault();
      await submitMiniMessage();
    });
    miniInput.addEventListener('keyup', () => {
      miniShifted = false;
    });
  }
  document.addEventListener('click', async (event) => {
    const target = event.target.closest(
      '[data-msg-open],[data-msg-original],[data-msg-room],[data-msg-category],[data-msg-reply],[data-msg-forward],[data-contact-id],[data-msg-quote],[data-msg-exam],[data-msg-cancel-reply],[data-remove-file],[data-emoji],[data-emoji-category],[data-info-tab],[data-search-id],[data-msg-menu],[data-reaction],[data-relation],[data-chat-blocked],[data-cancel-upload],[data-msg-unpin]',
    );
    if (!target) return;
    try {
      if (target.hasAttribute('data-msg-open')) {
        if (!current()) return;
        window.enquizVisit('messages');
        checkAuth();
        if (!ready) connect(true);
      } else if (target.dataset.msgRoom) await openRoom(target.dataset.msgRoom);
      else if (target.dataset.msgOriginal) {
        const gen = generation,
          source = room,
          result = await request('original', { roomId: source, id: Number(target.dataset.msgOriginal) });
        if (gen !== generation || room !== source) return;
        kind = result.category;
        await openRoom(result.roomId);
        await focusMessage(result.messageId, result.category);
      } else if (target.dataset.msgCategory) {
        closeEmoji();
        closeContext();
        clearSelection();
        chatListView = '';
        contactGroupView = null;
        listMode = 'chats';
        kind = target.dataset.msgCategory;
        badge();
        paintRooms();
        await history();
      } else if (target.dataset.contactId) {
        const rawId = target.dataset.contactId;
        const result = await request('open', { kind: 'direct', accountId: /^[0-9]+$/.test(rawId) ? Number(rawId) : rawId });
        upsertRoom(result.room);
        kind = 'personal';
        await openRoom(result.roomId);
      } else if (target.dataset.msgReply)
        await replyMessage(state()?.rows.find((m) => m.id === Number(target.dataset.msgReply)));
      else if (target.dataset.msgForward) forwardMessage(Number(target.dataset.msgForward));
      else if (target.dataset.msgMenu) {
        const box = target.getBoundingClientRect();
        messageMenu(
          state()?.rows.find((m) => m.id === Number(target.dataset.msgMenu)),
          box.right,
          box.bottom,
        );
      } else if (target.dataset.reaction) {
        if (typeof recordReactionUsage === 'function') recordReactionUsage(target.dataset.reaction);
        await request('react', { roomId: room, id: Number(target.dataset.reactionId), emoji: target.dataset.reaction });
      }
      else if (target.dataset.relation) {
        const result = await request('relation', { roomId: room, action: target.dataset.relation });
        upsertRoom(result.room);
        paintRooms();
      } else if (target.hasAttribute('data-chat-blocked')) await blockedUsers();
      else if (target.hasAttribute('data-msg-cancel-reply')) {
        reply = null;
        paintDraft();
        remember();
      } else if (target.dataset.msgQuote) {
        const parent = findMessage(Number(target.closest('[data-msg-id]')?.dataset.msgId));
        await focusMessage(Number(target.dataset.msgQuote), parent?.replyCategory || kind, parent?.replyText || '');
      } else if (target.dataset.msgExam) {
        const result = await domain('/exam?id=' + target.dataset.msgExam);
        if (result.studentId) {
          await openStudentPages({ id: result.studentId, role: 'USER' });
          if (String(viewAccount?.id) !== String(result.studentId)) throw new Error('Exit the current student pages first.');
        }
        await examPull(true);
        examCurrentId = result.examId;
        window.enquizVisit('examblocks');
      } else if (target.dataset.removeFile) {
        files = files.filter((f) => f.id !== target.dataset.removeFile);
        paintDraft();
        remember();
      } else if (target.dataset.cancelUpload) {
        const id = target.dataset.cancelUpload;
        if (id.startsWith('file:')) {
          if (busy) return;
          files = files.filter((file) => file.id !== id.slice(5));
          paintDraft();
          remember();
        } else cancelUploads(id);
      } else if (target.dataset.emoji) {
        const value = target.dataset.emoji;
        if (composer.value.length + value.length > 4000) return;
        if (!window.TextColors?.insert(composer, value))
          composer.setRangeText(value, composer.selectionStart, composer.selectionEnd, 'end');
        closeEmoji();
        remember();
        focusComposer();
      } else if (target.dataset.emojiCategory) paintEmoji(target.dataset.emojiCategory);
      else if (target.dataset.infoTab) await showInfo(target.dataset.infoTab);
      else if (target.dataset.searchId) await focusMessage(Number(target.dataset.searchId), kind, '', true);
      else if (target.dataset.msgUnpin) {
        const result = await request('pin', {
          roomId: room,
          id: Number(target.dataset.msgUnpin),
          pinned: false,
        });
        if (result.room) upsertRoom(result.room);
        paintRooms();
        const cache = state();
        if (cache?.rows) for (const message of cache.rows) mergeNode(message);
      }
    } catch (error) {
      status(error.message);
    }
  });
  // Keep account navigation owned by the application; chat adds only its entry points.
  for (const button of document.querySelectorAll('[data-jump="stats"]')) {
    if (document.body.dataset.roleNavigation && !button.closest('#account,#profile')) continue;
    if (button.parentElement?.querySelector('[data-msg-open]')) continue;
    const next = document.createElement('button');
    next.type = 'button';
    next.className = button.className;
    next.dataset.msgOpen = '';
    next.textContent = 'Messages';
    button.after(next);
  }
  for (const root of document.querySelectorAll('.side-foot,.mobile-tools'))
    if (!document.body.dataset.roleNavigation && !root.querySelector('[data-msg-open]') && !document.querySelector('.side nav [data-msg-open], .tabbar [data-msg-open]')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn ghost';
      button.dataset.msgOpen = '';
      button.textContent = 'Messages';
      const anchor = root.querySelector('[data-jump="account"]');
      if (anchor) anchor.after(button);
      else root.prepend(button);
    }
  for (const root of document.querySelectorAll('#account,#profile')) {
    const row = root.querySelector('[data-jump="stats"]')?.parentElement;
    if (row && !row.querySelector('[data-chat-blocked]')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.dataset.chatBlocked = '';
      button.textContent = 'Blocked users';
      row.append(button);
    }
  }
  if (typeof dayScreens !== 'undefined') dayScreens.messages = 'account';
  function checkAuth() {
    if (databaseResetting) return;
    const user = signedIn(),
      next = user ? user.id + ':' + user.role : '';
    if (signature !== next) window.NotificationSounds?.load(user?.id || '');
    if (signature !== next) {
      chatListView = '';
      contactGroupView = null;
      section.classList.remove('chat-detached');
    }
    if (signature !== next) {
      remember();
      cancelUploads();
      closeContext();
      clearSelection();
      cancelRecording();
      disconnect();
      document.querySelectorAll('dialog.chat-dialog').forEach((d) => d.close());
      generation++;
      signature = next;
      account = user?.id || '';
      seq = 0;
      data = { rooms: [], contacts: [], groups: [], total: 0 };
      room = '';
      reply = null;
      pending = null;
      files = [];
      historyCache.clear();
      membersCache.clear();
      cursors.clear();
      timeline.replaceChildren();
      composer.value = '';
      prefs = { left: true, right: false, enter: true, notifications: false };
      try {
        Object.assign(prefs, JSON.parse(localStorage.getItem('english-chat-settings:' + account) || '{}'));
      } catch {}
      if (innerWidth <= 700) prefs.right = false;
      el('msgRight').hidden = !prefs.right;
      el('msgRooms').closest('.chat-list').hidden = !prefs.left;
      el('msgListBack').hidden = !!prefs.left;
      el('msgProfile').textContent = initials(user?.name || user?.login);
      badge();
      paintRooms();
      if (user) {
        const gen = generation;
        void readChatCache().then((cached) => {
          if (gen !== generation || String(account) !== String(user.id)) return;
          if (applyChatCache(cached)) {
            paintRooms();
            badge();
          }
        });
        reconnectCount = 0;
        connect();
      }
    }
    if (String(profileViews._account || '') !== String(account || '')) {
      profileViews = Object.create(null);
      profileViews._account = String(account);
      profileRequested.clear();
    }
    const face = el('msgProfile');
    face.dataset.avatarSubject = user?.id || '';
    face.dataset.avatarName = user?.name || user?.login || '';
    const interactive = current()?.id || '';
    if (interactiveAccount !== interactive) {
      interactiveAccount = interactive;
      badge();
    }
    if (typeof window.paintUserProfilePill === 'function') {
      window.paintUserProfilePill();
    }
    document
      .querySelectorAll('[data-msg-open],#account [data-chat-blocked],#profile [data-chat-blocked]')
      .forEach((b) => (b.hidden = !current()));
    if (!current() && active() && typeof accountChecked !== 'undefined' && accountChecked)
      window.enquizVisit('account');
    document.body.classList.toggle('chat-active', active() && !!current());
    if (active()) fitPanels();
  }
  window.addEventListener('database-context-reset', () => {
    databaseResetting = true;
    generation++;
    disconnect();
    cancelUploads();
    cancelRecording();
    account = '';
    room = '';
    pending = null;
    reply = null;
    files = [];
    historyCache.clear();
    membersCache.clear();
    cursors.clear();
    timeline.replaceChildren();
    composer.value = '';
  });
  const observer = new MutationObserver(checkAuth);
  for (const id of ['account', 'profile']) if (el(id)) observer.observe(el(id), { childList: true, subtree: true });
  const profileObserver = new MutationObserver((rows) => {
    if (
      rows.some(
        (row) =>
          !row.target.closest?.('[data-avatar-subject],.account-avatar-row') &&
          [...row.addedNodes].some((n) => n.nodeType === 1 && !n.matches('svg')),
      )
    )
      scheduleProfiles();
  });
  for (const id of ['account', 'profile', 'admin', 'adminuser'])
    if (el(id)) profileObserver.observe(el(id), { childList: true, subtree: true });
  new MutationObserver(() => {
    checkAuth();
    if (active()) {
      if (ready && room) history().catch((error) => status(error.message));
      if (!ready) connect();
    } else if (recordGesture) cancelRecording();
  }).observe(section, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkAuth();
      if (!socket && current()) connect();
      scheduleRead();
    }
  });
  window.addEventListener('focus', scheduleRead);
  let wasNarrow = innerWidth <= 700,
    desktopLeft = null;
  window.addEventListener('resize', () => {
    closeContext();
    const narrow = innerWidth <= 700;
    if (narrow && !wasNarrow && room) {
      desktopLeft = prefs.left;
      panel('right', false);
      panel('left', false);
    } else if (!narrow && wasNarrow && desktopLeft !== null) {
      panel('left', desktopLeft);
      desktopLeft = null;
    }
    if (narrow && prefs.left && prefs.right) panel('right', false);
    wasNarrow = narrow;
    fitPanels();
  });
  function fitKeyboard() {
    if (window.visualViewport) {
      section.style.height = visualViewport.height + 'px';
      section.style.top = visualViewport.offsetTop + 'px';
    }
    scheduleInputFit();
  }
  window.visualViewport?.addEventListener('resize', fitKeyboard);
  window.visualViewport?.addEventListener('scroll', fitKeyboard);
  fitKeyboard();
  checkAuth();
  icons();
  scheduleProfiles();
})();
