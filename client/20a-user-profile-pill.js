(function initUserProfilePill() {
  // User Profile Pill Badge & Settings Popover (Variant 1)
  const STATUS_MAP = {
    online: { label: 'Online', dotClass: 'is-online', dotColor: '#10b981' },
    in_class: { label: 'In Class', dotClass: 'is-in_class', dotColor: '#f59e0b' },
    away: { label: 'Away', dotClass: 'is-away', dotColor: '#94a3b8' },
    offline: { label: 'Offline', dotClass: 'is-offline', dotColor: '#cbd5e1' }
  };

  function isLessonActive() {
    const activeSection = document.querySelector('section.on');
    if (activeSection) {
      const lessonScreens = [
        'lesson', 'lesson07', 'lesson09', 'lesson14', 'lesson16', 'lesson23',
        'material', 'daystudy', 'speaklesson', 'daywords', 'daywork', 'daysetup',
        'dayq', 'daychoice', 'dayflip', 'dayjudge', 'quiz'
      ];
      if (lessonScreens.includes(activeSection.id)) return true;
    }
    if (typeof window.isCurrentTimeInScheduledLesson === 'function' && window.isCurrentTimeInScheduledLesson()) {
      return true;
    }
    try {
      const today = (typeof lmToday === 'function') ? lmToday() : new Date().toISOString().slice(0, 10);
      if (typeof lmLibrary !== 'undefined' && Array.isArray(lmLibrary?.materials)) {
        if (lmLibrary.materials.some(m => m && m.date === today && !m.hidden)) return true;
      }
      if (typeof classGroups !== 'undefined' && Array.isArray(classGroups)) {
        if (classGroups.some(g => g && g.date === today && !g.hidden)) return true;
      }
    } catch {}
    return false;
  }

  function getUserStatus() {
    const user = (typeof viewAccount !== 'undefined' && viewAccount) || (typeof authUser !== 'undefined' && authUser) || null;
    if (!user) return 'offline';
    try {
      if (user.id) {
        const userSaved = localStorage.getItem('lumiscia-user-status:' + user.id);
        if (userSaved && Object.prototype.hasOwnProperty.call(STATUS_MAP, userSaved)) return userSaved;
      }
      const saved = localStorage.getItem('lumiscia-user-status');
      if (saved && Object.prototype.hasOwnProperty.call(STATUS_MAP, saved)) return saved;
    } catch {}
    if (isLessonActive()) return 'in_class';
    return 'online';
  }

  window.getUserStatus = getUserStatus;

  function setUserStatus(newStatus) {
    if (!Object.prototype.hasOwnProperty.call(STATUS_MAP, newStatus)) return;
    const user = (typeof viewAccount !== 'undefined' && viewAccount) || (typeof authUser !== 'undefined' && authUser) || null;
    try {
      localStorage.setItem('lumiscia-user-status', newStatus);
      if (user && user.id) {
        localStorage.setItem('lumiscia-user-status:' + user.id, newStatus);
        const cid = Number.isFinite(Number(user.id)) && String(user.id).trim() !== '' ? String(Number(user.id)) : user.id;
        if (cid !== user.id) localStorage.setItem('lumiscia-user-status:' + cid, newStatus);
      }
    } catch {}
    syncStatusDots();
    try {
      window.dispatchEvent(new CustomEvent('lumiscia:user-status-changed', { detail: { userId: user?.id, status: newStatus } }));
    } catch {}
    if (typeof paintProfiles === 'function') paintProfiles();
    if (typeof paintRooms === 'function') paintRooms();
  }

  window.setUserStatus = setUserStatus;

  let lastReportedStatus = null;
  function syncStatusDots() {
    const status = getUserStatus();
    if (status !== lastReportedStatus) {
      lastReportedStatus = status;
      try {
        const user = (typeof viewAccount !== 'undefined' && viewAccount) || (typeof authUser !== 'undefined' && authUser) || null;
        window.dispatchEvent(new CustomEvent('lumiscia:user-status-changed', { detail: { userId: user?.id, status } }));
      } catch {}
    }
    const statusInfo = STATUS_MAP[status] || STATUS_MAP.online;
    document.querySelectorAll('.pill-status-dot').forEach(pillDot => {
      pillDot.className = 'pill-status-dot ' + (statusInfo.dotClass || '');
    });
    document.querySelectorAll('.popover-status-dot').forEach(popoverDot => {
      popoverDot.className = 'popover-status-dot ' + (statusInfo.dotClass || '');
    });
    const tabbarDot = document.getElementById('tabbarStatusDot');
    if (tabbarDot) {
      tabbarDot.className = 'tabbar-status-dot ' + (statusInfo.dotClass || '');
    }
    const settingsDot = document.getElementById('settingsProfileStatusDot');
    if (settingsDot) {
      settingsDot.className = 'settings-profile-status-dot ' + (statusInfo.dotClass || '');
    }
    document.querySelectorAll('.user-profile-pill-wrap').forEach(wrap => {
      wrap.querySelectorAll('[data-status-val]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.statusVal === status);
      });
    });
  }

  function profileAssignedTeacher(user, rows) {
    const id = String(user?.id ?? '');
    if (!id) return false;
    return (rows || []).some(row => Array.isArray(row?.teacherIds) && row.teacherIds.map(String).includes(id));
  }
  function profileTeacherRows() {
    const rows = [];
    if (typeof groupDirectory !== 'undefined' && Array.isArray(groupDirectory?.assignments)) rows.push(...groupDirectory.assignments);
    if (typeof adminTeacherAssignments !== 'undefined' && Array.isArray(adminTeacherAssignments)) rows.push(...adminTeacherAssignments);
    if (typeof classGroups !== 'undefined' && Array.isArray(classGroups)) rows.push(...classGroups);
    return rows;
  }
  function getUserRoleInfo(user) {
    if (!user) return { label: 'Guest', roleName: 'Guest', emoji: '👤', class: 'role-guest' };
    if (user.role === 'USER') {
      return { label: 'Student', roleName: 'Student', emoji: '🎒', class: 'role-student' };
    }
    const isTeacherUser = user.role === 'ADMIN' ||
      user.role === 'TEACHER' ||
      user.role === 'LEAD_INSTRUCTOR' ||
      Boolean(user.leadInstructor) ||
      profileAssignedTeacher(user, profileTeacherRows()) ||
      (typeof user.isTeacher === 'function' && user.isTeacher()) ||
      (typeof isTeacher === 'function' && isTeacher());
    if (isTeacherUser) {
      return { label: 'Teacher', roleName: 'Teacher', emoji: '📚', class: 'role-teacher' };
    }
    if ((typeof isDeveloper === 'function' && isDeveloper()) || user.role === 'DEVELOPER') {
      return { label: 'Support', roleName: 'Support', emoji: '⚙️', class: 'role-admin' };
    }
    return { label: 'Student', roleName: 'Student', emoji: '🎒', class: 'role-student' };
  }

  function getUserInitials(name) {
    if (!name) return 'U';
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  let avatarFetchedUserId = null;

  function safeEsc(s) {
    if (typeof esc === 'function') return esc(s);
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function updateAvatarElements(userId, avatarUrl, name, initials) {
    const avatarContent = avatarUrl
      ? '<img src="' + safeEsc(avatarUrl) + '" alt="' + safeEsc(name) + '">'
      : '<span>' + safeEsc(initials) + '</span>';
    document.querySelectorAll('.pill-avatar-img, .popover-avatar-img, .tabbar-avatar-circle').forEach(el => {
      if (String(el.dataset.avatarSubject || '') === String(userId)) {
        el.innerHTML = avatarContent;
        el.classList.toggle('has-avatar-photo', !!avatarUrl);
      }
    });
  }

  function ensureUserAvatar(user) {
    if (!user || !user.id) return Promise.resolve(null);
    const isView = typeof viewAccount !== 'undefined' && !!viewAccount;
    if (isView) return Promise.resolve(null);
    const userId = String(user.id);
    if (avatarFetchedUserId === userId) return Promise.resolve(null);
    avatarFetchedUserId = userId;

    if (typeof fetch !== 'function') return Promise.resolve(null);
    return fetch('/api/messages/profile', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json();
      })
      .then((data) => {
        if (!data || !data.profile) return null;
        const freshUrl = data.profile.avatarUrl || '';
        const name = user.name || user.login || 'User';
        const initials = getUserInitials(name);

        if (freshUrl) {
          try { localStorage.setItem('enquiz-user-avatar:' + userId, freshUrl); } catch {}
        } else {
          try { localStorage.removeItem('enquiz-user-avatar:' + userId); } catch {}
        }

        user.avatarUrl = freshUrl;
        if (typeof authUser !== 'undefined' && authUser && String(authUser.id) === userId) {
          authUser.avatarUrl = freshUrl;
        }
        if (typeof profileViews !== 'undefined' && profileViews) {
          profileViews[userId] = { ...profileViews[userId], ...data.profile };
        }

        updateAvatarElements(userId, freshUrl, name, initials);
        return freshUrl;
      })
      .catch(() => null);
  }

  function paintUserProfilePill() {
    const hosts = [
      document.getElementById('userProfilePillHost'),
      document.getElementById('lmProfilePillHost'),
      document.getElementById('seProfilePillHost')
    ].filter(Boolean);
    const header = document.getElementById('shellHeader');
    if (!hosts.length) return;

    const user = (typeof viewAccount !== 'undefined' && viewAccount) || (typeof authUser !== 'undefined' && authUser) || null;
    const isGuest = !user;
    if (isGuest) {
      if (header) header.hidden = true;
      hosts.forEach(h => { h.innerHTML = ''; });
      return;
    }

    const activeSection = document.querySelector('section.on');
    const hideOnScreens = ['material', 'speaklesson', 'speakouteditor'];
    if (activeSection && hideOnScreens.includes(activeSection.id)) {
      if (header) header.hidden = true;
    } else {
      if (header) header.hidden = false;
    }

    const name = user.name || user.login || 'User';
    const email = user.email || (user.login ? (user.login + '@lumiscia.edu') : '');
    const initials = getUserInitials(name);
    const role = getUserRoleInfo(user);
    const status = getUserStatus();
    const statusInfo = STATUS_MAP[status] || STATUS_MAP.online;
    let cachedAvatar = '';
    try {
      cachedAvatar = (typeof profileViews !== 'undefined' && profileViews && profileViews[user.id]?.avatarUrl) ||
                     localStorage.getItem('enquiz-user-avatar:' + user.id) || '';
    } catch {}
    const effectiveAvatar = user.avatarUrl || cachedAvatar;
    if (effectiveAvatar) {
      try { localStorage.setItem('enquiz-user-avatar:' + user.id, effectiveAvatar); } catch {}
    }
    const avatarContent = effectiveAvatar
      ? '<img src="' + esc(effectiveAvatar) + '" alt="' + esc(name) + '">'
      : '<span>' + esc(initials) + '</span>';

    function buildPopoverHtml(popoverId, popoverDotId) {
      return (
        '<div class="popover-header">' +
          '<div class="popover-user-row" data-profile-action="settings" style="cursor:pointer;" title="Open profile settings">' +
            '<div class="popover-avatar-wrap">' +
              '<div class="popover-avatar-img chat-avatar' + (effectiveAvatar ? ' has-avatar-photo' : '') + '" data-avatar-subject="' + esc(user.id) + '" data-avatar-name="' + esc(name) + '">' + avatarContent + '</div>' +
              '<span class="popover-status-dot ' + statusInfo.dotClass + '" id="' + popoverDotId + '"></span>' +
            '</div>' +
            '<div class="popover-user-details">' +
              '<div class="popover-name">' + esc(name) + '</div>' +
              '<div class="popover-email">' + esc(email) + '</div>' +
              '<div class="popover-role-chip ' + role.class + '">' +
                '<span>' + role.emoji + '</span>' +
                '<span>' + esc(role.roleName) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="popover-status-bar">' +
            '<span class="popover-status-label">Status:</span>' +
            '<div class="popover-status-buttons">' +
              '<button type="button" class="popover-status-btn' + (status === 'online' ? ' is-active' : '') + '" data-status-val="online">Online</button>' +
              '<button type="button" class="popover-status-btn' + (status === 'in_class' ? ' is-active' : '') + '" data-status-val="in_class">In Class</button>' +
              '<button type="button" class="popover-status-btn' + (status === 'away' ? ' is-active' : '') + '" data-status-val="away">Away</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="popover-menu-items">' +
          '<button type="button" class="popover-item is-highlight" data-profile-action="settings">' +
            '<div class="popover-item-main">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>' +
              '<span>Settings</span>' +
            '</div>' +
            '<span class="popover-kbd">⌘,</span>' +
          '</button>' +
          '<button type="button" class="popover-item" data-profile-action="notifications">' +
            '<div class="popover-item-main">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>' +
              '<span>Lesson notifications</span>' +
            '</div>' +
            '<span class="popover-notify-dot"></span>' +
          '</button>' +
        '</div>' +
        '<div class="popover-footer">' +
          (isGuest
            ? '<button type="button" class="popover-logout-btn" data-profile-action="login">' +
                '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>' +
                '<span>Log in</span>' +
              '</button>'
            : '<button type="button" class="popover-logout-btn" data-profile-action="logout">' +
                '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>' +
                '<span>Log out</span>' +
              '</button>') +
          '<span class="popover-version">v2.4.0 Lumiscia</span>' +
        '</div>'
      );
    }

    function wirePopoverEvents(popover, pillBtn) {
      if (!popover) return;
      if (pillBtn) {
        pillBtn.onclick = (e) => {
          e.stopPropagation();
          const willOpen = popover.hidden;
          document.querySelectorAll('.user-profile-popover').forEach(p => {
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
          pillBtn.classList.toggle('is-open', willOpen);
          pillBtn.setAttribute('aria-expanded', String(willOpen));
        };
      }

      popover.onclick = (e) => {
        if (!e.target.closest('[data-profile-action]')) {
          e.stopPropagation();
        }
      };

      popover.querySelectorAll('[data-status-val]').forEach(btn => {
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          popover.hidden = false;
          if (pillBtn) {
            pillBtn.classList.add('is-open');
            pillBtn.setAttribute('aria-expanded', 'true');
          }
          setUserStatus(btn.dataset.statusVal);
        };
      });

      popover.querySelectorAll('[data-profile-action]').forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          popover.hidden = true;
          if (pillBtn) {
            pillBtn.classList.remove('is-open');
            pillBtn.setAttribute('aria-expanded', 'false');
          }
          const act = btn.dataset.profileAction;
          if (act === 'settings') {
            const openSettings = () => {
              if (typeof window.openChatSettings === 'function') {
                window.openChatSettings('profile', 'settings');
              } else if (typeof window.enquizVisit === 'function') {
                window.enquizVisit('settings');
              } else if (typeof show === 'function') {
                show('settings');
              }
            };
            if (typeof window.ensureMessages === 'function' && !window.MessagesReady) {
              window.ensureMessages().then(openSettings).catch(openSettings);
            } else {
              openSettings();
            }
          } else if (act === 'notifications') {
            if (typeof window.openLessonNotifications === 'function') {
              window.openLessonNotifications();
            } else if (typeof show === 'function') {
              show('settings');
            }
          } else if (act === 'logout') {
            setUserStatus('offline');
            avatarFetchedUserId = null;
            if (typeof performLogout === 'function') {
              performLogout();
            } else {
              const logoutTrigger = document.querySelector('[data-account="logout"]');
              if (logoutTrigger) logoutTrigger.click();
              else if (typeof leaveAccount === 'function') leaveAccount({ signedOut: true });
            }
          } else if (act === 'login') {
            if (typeof show === 'function') {
              show('account');
            }
            const loginTrigger = document.querySelector('[data-account="show-login"]');
            if (loginTrigger) loginTrigger.click();
          }
        };
      });
    }

    const userSignature = String(user.id) + ':' + role.roleName + ':' + name;

    hosts.forEach(host => {
      const isMain = host.id === 'userProfilePillHost';
      const wrapId = isMain ? 'userProfilePillWrap' : 'lmUserProfilePillWrap';
      const pillId = isMain ? 'userProfilePill' : 'lmUserProfilePill';
      const popoverId = isMain ? 'userProfilePopover' : 'lmUserProfilePopover';
      const dotId = isMain ? 'pillStatusDot' : 'lmPillStatusDot';
      const popoverDotId = isMain ? 'popoverStatusDot' : 'lmPopoverStatusDot';

      const existingWrap = host.querySelector('#' + wrapId);
      const existingPopover = host.querySelector('#' + popoverId);
      const isUnread = document.documentElement.getAttribute('data-notify-unread') === '1';

      if (existingWrap && existingPopover && host.dataset.renderedUser === userSignature) {
        const bellBtn = host.querySelector('.shell-header-bell-btn');
        if (bellBtn) bellBtn.hidden = !isUnread;
        existingWrap.hidden = isUnread;
        return;
      }

      const wasOpen = Boolean(existingPopover && !existingPopover.hidden);

      const bellHtml =
        '<button type="button" class="shell-header-bell-btn" id="' + (isMain ? 'shellHeaderNotifyBell' : ('lmNotifyBell_' + host.id)) + '" aria-label="Reminders and notifications" title="Reminders & Notifications"' + (isUnread ? '' : ' hidden') + '>' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
            '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>' +
            '<path d="M13.73 21a2 2 0 0 1-3.46 0"/>' +
          '</svg>' +
          '<span class="shell-header-bell-dot"></span>' +
        '</button>';

      host.innerHTML =
        bellHtml +
        '<div class="user-profile-pill-wrap" id="' + wrapId + '"' + (isUnread ? ' hidden' : '') + '>' +
          '<button type="button" class="user-profile-pill is-circle' + (wasOpen ? ' is-open' : '') + '" id="' + pillId + '" aria-expanded="' + (wasOpen ? 'true' : 'false') + '" aria-haspopup="true" aria-label="User profile and settings" title="' + esc(name) + '">' +
            '<div class="pill-avatar-wrap">' +
              '<div class="pill-avatar-img chat-avatar' + (effectiveAvatar ? ' has-avatar-photo' : '') + '" data-avatar-subject="' + esc(user.id) + '" data-avatar-name="' + esc(name) + '">' + avatarContent + '</div>' +
              '<span class="pill-status-dot ' + statusInfo.dotClass + '" id="' + dotId + '"></span>' +
            '</div>' +
            '<span class="pill-user-name" hidden>' + esc(name) + '</span>' +
            '<span class="pill-role-badge ' + role.class + '" hidden>' + esc(role.label) + '</span>' +
            '<svg class="pill-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" hidden><path d="M6 9l6 6 6-6"/></svg>' +
          '</button>' +
          '<div class="user-profile-popover" id="' + popoverId + '" role="menu"' + (wasOpen ? '' : ' hidden') + (wasOpen ? ' style="animation:none;"' : '') + '>' +
            buildPopoverHtml(popoverId, popoverDotId) +
          '</div>' +
        '</div>';

      host.dataset.renderedUser = userSignature;

      const pillBtn = host.querySelector('.user-profile-pill');
      const popover = host.querySelector('.user-profile-popover');
      wirePopoverEvents(popover, pillBtn);

      host.querySelectorAll('.shell-header-bell-btn').forEach(bellBtn => {
        bellBtn.onclick = (e) => {
          e.stopPropagation();
          if (typeof window.stopBellAlertCycle === 'function') {
            window.stopBellAlertCycle();
          }
          if (typeof window.openLessonNotifications === 'function') {
            window.openLessonNotifications();
          }
        };
      });
    });

    const chatPopover = document.getElementById('chatRailProfilePopover');
    if (chatPopover) {
      const chatWasOpen = Boolean(chatPopover && !chatPopover.hidden);
      if (!chatPopover.dataset.renderedUser || chatPopover.dataset.renderedUser !== userSignature) {
        chatPopover.innerHTML = buildPopoverHtml('chatRailProfilePopover', 'chatRailPopoverDot');
        chatPopover.dataset.renderedUser = userSignature;
        const chatPillBtn = document.getElementById('msgProfile');
        wirePopoverEvents(chatPopover, chatPillBtn);
      }
      chatPopover.hidden = !chatWasOpen;
      const chatPillBtn = document.getElementById('msgProfile');
      if (chatPillBtn && chatWasOpen) {
        chatPillBtn.classList.add('is-open');
        chatPillBtn.setAttribute('aria-expanded', 'true');
      }
    }

    // Enhance mobile tabbar Profile / Settings button
    const tabbarSettingsBtn = document.querySelector('.tabbar [data-shell-settings-open], .tabbar [data-jump="settings"]');
    if (tabbarSettingsBtn) {
      tabbarSettingsBtn.hidden = false;
      tabbarSettingsBtn.setAttribute('data-mobile-profile-tab', '');
      tabbarSettingsBtn.setAttribute('data-chrome', 'settings,account,stats,themes');
      tabbarSettingsBtn.innerHTML =
        '<span class="tabbar-profile-icon" id="tabbarProfileIcon" aria-hidden="true">' +
          '<span class="tabbar-avatar-circle chat-avatar" id="tabbarAvatarCircle" data-avatar-subject="' + esc(user.id) + '" data-avatar-name="' + esc(name) + '">' + avatarContent + '</span>' +
          '<span class="tabbar-status-dot ' + (statusInfo.dotClass || '') + '" id="tabbarStatusDot"></span>' +
        '</span>' +
        '<span>Profile</span>';
    }
    if (typeof scheduleProfiles === 'function') scheduleProfiles();
    else if (typeof window.scheduleProfiles === 'function') window.scheduleProfiles();
    ensureUserAvatar(user);
  }

  // Global listener for closing popover on outside click and Escape, plus Cmd+, / Ctrl+, shortcut
  (function initUserProfilePillEvents() {
    document.addEventListener('click', (e) => {
      if (e.target.closest('.user-profile-pill-wrap, .user-profile-popover')) return;
      document.querySelectorAll('.user-profile-popover').forEach(popover => {
        if (!popover.hidden) {
          popover.hidden = true;
          const pillBtn = popover.closest('.user-profile-pill-wrap')?.querySelector('.user-profile-pill, #msgProfile') ||
                          document.getElementById('userProfilePill') ||
                          document.getElementById('msgProfile');
          if (pillBtn) {
            pillBtn.classList.remove('is-open');
            pillBtn.setAttribute('aria-expanded', 'false');
          }
        }
      });
    });

    // Automatically synchronize status dots on navigation or screen clicks
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-jump], [data-speak-lesson], [data-lesson-words], [data-lesson-rules], [data-view]')) {
        setTimeout(syncStatusDots, 50);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.user-profile-popover').forEach(popover => {
          if (!popover.hidden) {
            popover.hidden = true;
            const pillBtn = popover.closest('.user-profile-pill-wrap')?.querySelector('.user-profile-pill, #msgProfile');
            if (pillBtn) {
              pillBtn.classList.remove('is-open');
              pillBtn.setAttribute('aria-expanded', 'false');
            }
          }
        });
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        document.querySelectorAll('.user-profile-popover').forEach(popover => {
          if (!popover.hidden) {
            popover.hidden = true;
            const pillBtn = popover.closest('.user-profile-pill-wrap')?.querySelector('.user-profile-pill, #msgProfile');
            if (pillBtn) {
              pillBtn.classList.remove('is-open');
              pillBtn.setAttribute('aria-expanded', 'false');
            }
          }
        });
        if (typeof authUser !== 'undefined' && authUser) {
          const openSettings = () => {
            if (typeof window.openChatSettings === 'function') {
              window.openChatSettings('profile', 'settings');
            } else if (typeof window.enquizVisit === 'function') {
              window.enquizVisit('settings');
            } else if (typeof show === 'function') {
              show('settings');
            }
          };
          if (typeof window.ensureMessages === 'function' && !window.MessagesReady) {
            window.ensureMessages().then(openSettings).catch(openSettings);
          } else {
            openSettings();
          }
        }
      }
    });
  })();

  try {
    window.addEventListener('storage', (e) => {
      if (!e || !e.key || e.key.startsWith('lumiscia-user-status')) {
        syncStatusDots();
      }
    });
  } catch {}

  window.paintUserProfilePill = paintUserProfilePill;
  window.ensureUserAvatar = ensureUserAvatar;
  window.updateAvatarElements = updateAvatarElements;
  window.setUserStatus = setUserStatus;
  window.getUserStatus = getUserStatus;
  window.syncStatusDots = syncStatusDots;
  window.isLessonActive = isLessonActive;
})();
