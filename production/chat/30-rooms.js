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
