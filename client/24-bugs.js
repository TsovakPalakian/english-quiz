    function bugWhen(ms, zone) {
      const time = Number(ms);
      if (!time) return "";
      const timeZone = zone || "UTC";
      try {
        const shown = new Intl.DateTimeFormat("en-GB", {
          timeZone: timeZone, day: "2-digit", month: "short", year: "numeric",
          hour: "2-digit", minute: "2-digit", second: "2-digit",
          hourCycle: "h23", timeZoneName: "shortOffset"
        }).format(new Date(time));
        return timeZone === "UTC" ? shown : shown + " " + timeZone;
      } catch (e) {
        return new Date(time).toISOString() + " UTC";
      }
    }
    async function copyBugBody(button) {
      const item = button && button.closest(".bug-item");
      const detail = item && item.querySelector(".bug-detail");
      const text = detail ? detail.textContent : "";
      if (!text) return;
      try {
        if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
        else {
          const area = document.createElement("textarea");
          area.value = text;
          area.setAttribute("readonly", "");
          area.style.position = "fixed";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.select();
          if (!document.execCommand("copy")) throw new Error("Copy failed");
          area.remove();
        }
        button.textContent = "✓";
        setTimeout(() => { if (button.isConnected) button.textContent = "⧉"; }, 1200);
      } catch (e) {
        button.title = "Copy failed";
      }
    }
    function bugDayKey(ms) {
      if(!Number(ms))return '';
      const parts=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(Number(ms)));
      const part=type=>parts.find(value=>value.type===type).value;
      return part('year')+'-'+part('month')+'-'+part('day');
    }
    function bugDayLabel(key) {
      return key?new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'long',year:'numeric'}).format(new Date(key+'T12:00:00')):'Date not recorded';
    }
    function bugHistoryHtml(row) {
      const days=new Map();
      for(const event of row.occurrences||[]){
        const key=bugDayKey(event.at);if(!key)continue;
        const day=days.get(key)||{count:0,inferred:false};day.count++;day.inferred ||= !!event.inferred;days.set(key,day);
      }
      const missing=Math.max(0,Number(row.undatedOccurrences)||0);
      const events=[...days].map(([key,day])=>({at:key,label:bugDayLabel(key)+' — '+(missing&&day.inferred?'at least ':'')+day.count+' occurrence'+(day.count===1?'':'s')}));
      for(const event of row.resolutions||[])events.push({at:bugDayKey(event.at),label:'Resolved: '+bugWhen(event.at,row.timeZone)});
      events.sort((a,b)=>b.at.localeCompare(a.at));
      const entries=events.map(event=>'<li>'+esc(event.label)+'</li>').join('');
      return '<details class="bug-history" data-bug-history="'+esc(row.id)+'"><summary>Occurrence history · '+Math.max(1,Number(row.hits)||1)+'</summary><ul>'+entries+(missing?'<li>'+missing+' earlier occurrence'+(missing===1?'':'s')+' without recorded dates</li>':'')+(!entries&&!missing?'<li>Date not recorded</li>':'')+'</ul></details>';
    }
    function bugRowsHtml(rows, canResolve) {
      if (!rows.length) return '<p class="sub">No bugs yet.</p>';
      const ordered = rows.slice().sort((a, b) => {
        const fixed = Number(!!a.resolved) - Number(!!b.resolved);
        if (fixed) return fixed;
        const date = (Number(b.resolved?b.resolvedAt:b.lastAt) || 0) - (Number(a.resolved?a.resolvedAt:a.lastAt) || 0);
        if (date) return date;
        return (Number(b.hits) || 0) - (Number(a.hits) || 0);
      });
      return ordered.map((row, index) => {
        const hits = Math.max(1, Number(row.hits) || 1);
        const who = (row.accounts || []).filter(Boolean).join(", ") || "Unknown account";
        const zone = row.timeZone || "UTC";
        const when = row.when || bugWhen(row.lastAt, zone);
        const first = row.firstWhen || bugWhen(row.firstAt, zone);
        const place = (() => {
          const raw = row.request && row.request.url ? String(row.request.url) : (row.path || "");
          const [path, query] = raw.split("#")[0].split("?");
          return ((row.method || "") + " " + path + (query ? "?" + query : "")).trim();
        })();
        const happened = ((row.status || row.status === 0 ? String(row.status) + " " : "") + (row.error || "")).trim();
        const ctx = row.request && row.request.context && typeof row.request.context === "object" ? row.request.context : {};
        const app = ctx.application && typeof ctx.application === "object" ? ctx.application : {};
        const headers = row.request && row.request.headers && typeof row.request.headers === "object" ? row.request.headers : {};
        const history = Array.isArray(row.request && row.request.history) ? row.request.history : [];
        const earlier = history.map((item) => [bugWhen(item && item.at, zone), item && item.url, item && item.body].filter(Boolean).join(" ")).join("\n");
        const detail = [
          "Bug ID: " + (row.id || ""), "Where: " + place, "What happened: " + happened, "Account: " + who, ctx.role ? "Role: " + ctx.role : "",
          app.name ? "Application: " + app.name : "", app.service ? "Service: " + app.service : "",
          app.deploymentId ? "Deployment ID: " + app.deploymentId : "", app.deploymentTag ? "Deployment tag: " + app.deploymentTag : "",
          app.deployedAt ? "Deployed: " + app.deployedAt : "", app.host ? "Host: " + app.host : "",
          "Count: " + hits, "Last: " + when, "First: " + first, row.resolved ? 'Resolved: '+(row.resolvedAt?bugWhen(row.resolvedAt,zone):'Date not recorded'):'', ctx.screen ? "Screen: " + ctx.screen : "",
          ctx.href ? "Page: " + ctx.href : "", (ctx.userAgent || headers["user-agent"]) ? "Browser: " + (ctx.userAgent || headers["user-agent"]) : "",
          ctx.language ? "Language: " + ctx.language : "", ctx.viewport ? "Viewport: " + ctx.viewport : "",
          typeof ctx.online === "boolean" ? "Online: " + (ctx.online ? "yes" : "no") : "",
          ctx.stack ? "Stack:\n" + ctx.stack : "", earlier ? "Earlier:\n" + earlier : "",
          "", "Request", JSON.stringify(row.request || {}, null, 2), "", "Response", JSON.stringify(row.response || {}, null, 2)
        ].filter(Boolean).join("\n");
        const stamp = '<small class="bug-stamp">'+esc(row.resolved?'Resolved: '+(row.resolvedAt?bugWhen(row.resolvedAt,zone):'Date not recorded'):when)+'</small>';
        const caption = esc(happened) + " · " + esc(who) + stamp;
        const route = ((row.method || "") + " " + (row.path || "")).trim();
        const resolve = canResolve ? '<button class="day-hide bug-resolve saas-btn" type="button" data-bug-resolve="' + esc(row.id) + '" aria-label="Resolve bug" title="Resolve bug">✓</button>' : "";
        const copy = '<button class="day-edit bug-copy saas-btn" type="button" data-bug-copy="' + esc(row.id) + '" aria-label="Copy bug body" title="Copy bug body">⧉</button>';
        return '<div class="bug-item' + (row.resolved ? " is-fixed" : "") + '"><div class="day-row saas-card"><button class="day" type="button" data-bug="' + esc(row.id) + '" aria-expanded="false"><span class="date saas-badge saas-badge-muted"><b>' + (index + 1) + '</b><small>×' + hits + '</small></span><b>' + esc(route || place) + '</b><span class="label about saas-badge saas-badge-info">' + caption + '</span></button><div class="day-tools">' + resolve + copy + '</div></div><div class="bug-body" hidden>'+bugHistoryHtml(row)+'<pre class="bug-detail">' + esc(detail) + "</pre></div></div>";
      }).join("");
    }
    function bugListHtml(rows,canResolve){
      if(!rows.length)return '<p class="sub">No bugs yet.</p>';
      const days=new Map();
      for(const row of rows){const key=bugDayKey(row.resolved?row.resolvedAt:row.lastAt);if(!days.has(key))days.set(key,[]);days.get(key).push(row);}
      return [...days.keys()].sort((a,b)=>b.localeCompare(a)).map((key,index)=>'<details class="bug-day" data-bug-day="'+esc(key||'unknown')+'"'+(index===0?' open':'')+'><summary><span>'+esc(bugDayLabel(key))+'</span><small>'+days.get(key).length+'</small></summary><div class="bug-day-list">'+bugRowsHtml(days.get(key),canResolve)+'</div></details>').join('');
    }
    let bugTab = "open";
    let bugCache = null;
    const bugExpansion=new Map();
    let feedbackStatusTab = "active"; // "active" or "resolved"
    let feedbackFilterCategory = "all";
    let feedbackSearchQuery = "";
    let feedbackLoadedItems = [];
    let feedbackTotal = 0;
    let feedbackUserLimits = {};
    let feedbackBreadcrumbsLimit = 10;
    const FEEDBACK_PAGE_LIMIT = 20;

    function feedbackNotice(message, bad = false) {
      if (window.LearningMain && typeof window.LearningMain.notice === 'function') {
        window.LearningMain.notice(message, bad);
      } else if (typeof alert === 'function') {
        alert(message);
      }
    }

    function formatFileSize(bytes) {
      const num = Number(bytes) || 0;
      if (num < 1024) return num + ' B';
      if (num < 1024 * 1024) return (num / 1024).toFixed(1) + ' KB';
      return (num / (1024 * 1024)).toFixed(1) + ' MB';
    }

    function fileTypeIcon(mime) {
      const m = String(mime || '').toLowerCase();
      if (m.startsWith('image/')) return '🖼️';
      if (m.startsWith('audio/')) return '🎵';
      if (m.startsWith('video/')) return '🎥';
      if (m.includes('pdf')) return '📕';
      if (m.includes('text') || m.includes('json') || m.includes('log') || m.includes('csv')) return '📄';
      if (m.includes('zip') || m.includes('tar') || m.includes('gzip') || m.includes('compressed')) return '📦';
      return '📎';
    }

    function sortFeedbackAttachments(list) {
      if (!Array.isArray(list)) return [];
      const typePriority = mime => {
        const m = String(mime || '').toLowerCase();
        if (m.startsWith('image/')) return 1;
        if (m.startsWith('video/')) return 2;
        if (m.startsWith('audio/')) return 3;
        if (m.includes('pdf')) return 4;
        if (m.includes('text') || m.includes('json') || m.includes('log') || m.includes('csv')) return 5;
        if (m.includes('zip') || m.includes('tar') || m.includes('gzip') || m.includes('compressed')) return 6;
        return 7;
      };
      return list.slice().sort((a, b) => {
        const pA = typePriority(a.mime || a.type);
        const pB = typePriority(b.mime || b.type);
        if (pA !== pB) return pA - pB;
        const tA = String(a.mime || a.type || '');
        const tB = String(b.mime || b.type || '');
        const mimeComp = tA.localeCompare(tB);
        if (mimeComp !== 0) return mimeComp;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
    }

    function updateFeedbackTabBadge(openCount) {
      const tabBtn = document.querySelector('button[data-bug-tab="feedback"]');
      if (!tabBtn) return;
      const count = Number(openCount) || 0;
      let badge = tabBtn.querySelector('.feedback-tab-badge');
      if (count > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'feedback-tab-badge';
          badge.style.cssText = 'margin-left:6px;padding:1px 6px;border-radius:10px;font-size:11px;font-weight:600;background:var(--acc, #0284c7);color:var(--on-acc, #fff);display:inline-block;line-height:1.2;';
          tabBtn.appendChild(badge);
        }
        badge.textContent = count > 99 ? '99+' : String(count);
      } else if (badge) {
        badge.remove();
      }
    }

    function filterFeedbackItems(items) {
      const q = feedbackSearchQuery.toLowerCase().trim();
      return items.filter(fb => {
        if (feedbackFilterCategory !== "all" && fb.category !== feedbackFilterCategory) return false;
        if (q) {
          const matchMsg = String(fb.message || "").toLowerCase().includes(q);
          const matchUser = String(fb.userLogin || fb.userEmail || "").toLowerCase().includes(q);
          const matchUrl = String(fb.url || "").toLowerCase().includes(q);
          if (!matchMsg && !matchUser && !matchUrl) return false;
        }
        return true;
      });
    }

    function exportFeedbackCsv(items) {
      const header = ['ID', 'Category', 'User', 'Email/Contact', 'Message', 'URL', 'Created (UTC)', 'Resolved', 'ResolvedAt (UTC)'];
      const rows = items.map(fb => [
        fb.id,
        fb.category,
        fb.userLogin ? '@' + fb.userLogin : '',
        fb.userEmail || '',
        `"${String(fb.message || '').replace(/"/g, '""')}"`,
        `"${String(fb.url || '').replace(/"/g, '""')}"`,
        fb.createdAt ? new Date(fb.createdAt * 1000).toISOString() : '',
        fb.resolved ? 'Yes' : 'No',
        fb.resolvedAt ? new Date(fb.resolvedAt * 1000).toISOString() : ''
      ]);
      const csv = '\uFEFF' + [header.join(','), ...rows.map(r => r.join(','))].join('\r\n');
      const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `feedback-${feedbackStatusTab}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function renderCustomOverridesList() {
      const container = document.getElementById('feedbackCustomOverridesList');
      const countEl = document.getElementById('feedbackOverridesCount');
      if (!container) return;
      const entries = Object.entries(feedbackUserLimits || {}).filter(([_, lim]) => lim != null && Number.isSafeInteger(Number(lim)));
      if (countEl) countEl.textContent = entries.length;
      if (!entries.length) {
        container.innerHTML = '<span style="font-size:12px;color:var(--ink-sub);font-style:italic;">No custom user overrides configured. All users use role defaults.</span>';
        return;
      }
      container.innerHTML = entries.map(([uKey, lim]) => `
        <div style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;background:var(--bg-sub, #f1f5f9);border:1px solid var(--line, #cbd5e1);border-radius:6px;font-size:12px;" data-override-user="${esc(uKey)}">
          <b style="color:var(--ink);">${esc(uKey)}</b>
          <span class="chip" style="font-size:11px;font-weight:600;background:rgba(234,179,8,0.15);color:#ca8a04;">${Number(lim)} / hr</span>
          <button type="button" class="btn tiny ghost" data-fb-remove-override="${esc(uKey)}" style="padding:0 4px;font-size:11px;line-height:16px;" title="Reset ${esc(uKey)} to role default">✕</button>
        </div>
      `).join('');

      container.querySelectorAll('[data-fb-remove-override]').forEach(btn => {
        btn.addEventListener('click', () => {
          const uKey = btn.dataset.fbRemoveOverride;
          accountFetch('/api/feedback/limit', {
            method: 'POST',
            body: JSON.stringify({ userId: uKey, limit: null })
          }).then(() => {
            delete feedbackUserLimits[uKey];
            renderCustomOverridesList();
            const listContainer = document.getElementById('feedbackCardsList');
            if (listContainer) renderFeedbackCards(feedbackLoadedItems, listContainer);
            feedbackNotice(`Feedback limit for ${uKey} reset to role default`);
          }).catch(err => {
            feedbackNotice(err.message, true);
          });
        });
      });
    }

    function renderFeedbackCards(items, container) {
      if (!container) return;
      const filtered = filterFeedbackItems(items);

      if (!filtered.length) {
        container.innerHTML = `<p class="sub" style="padding:16px 0;">No ${feedbackStatusTab} feedback reports match current filter.</p>`;
        return;
      }

      const cardsHtml = filtered.map(fb => {
        const userKey = fb.userId || fb.userLogin;
        const customLimit = userKey && feedbackUserLimits && feedbackUserLimits[userKey] != null ? feedbackUserLimits[userKey] : null;
        const limitTag = userKey ? `
          <span style="display:inline-flex;align-items:center;gap:4px;margin-left:4px;">
            <span class="chip" style="font-size:11px;${customLimit != null ? 'background:rgba(234,179,8,0.15);color:#ca8a04;font-weight:600;' : 'opacity:0.7;'}">${customLimit != null ? customLimit + '/hr (custom)' : 'role default'}</span>
            <button type="button" class="btn tiny ghost" data-fb-set-limit="${esc(userKey)}" data-current-limit="${customLimit ?? ''}" style="padding:1px 5px;font-size:11px;" title="Configure feedback limit for ${esc(userKey)}">⚙ Limit</button>
          </span>
        ` : '';

        const attachments = sortFeedbackAttachments(Array.isArray(fb.attachments) && fb.attachments.length
          ? fb.attachments
          : (fb.screenshot ? [{ id: 'screenshot', name: 'screenshot.png', mime: 'image/png', dataUrl: fb.screenshot }] : []));

        const attachmentsHtml = (() => {
          if (!attachments.length) return '';
          const images = attachments.filter(a => a.mime && a.mime.startsWith('image/'));
          const others = attachments.filter(a => !a.mime || !a.mime.startsWith('image/'));

          const imgHtml = images.map(img => {
            const src = img.dataUrl || (img.storageKey ? `/api/feedback/attachment?key=${encodeURIComponent(img.storageKey)}` : '');
            if (!src) return '';
            return `<div style="display:inline-block;margin:4px 6px 4px 0;"><img src="${src}" alt="${esc(img.name)}" class="feedback-screenshot-thumb" style="max-width:180px;max-height:140px;border-radius:6px;border:1px solid var(--line);cursor:zoom-in;" title="${esc(img.name)} (${formatFileSize(img.size)})"></div>`;
          }).join('');

          const otherHtml = others.map(f => {
            const href = f.dataUrl || (f.storageKey ? `/api/feedback/attachment?key=${encodeURIComponent(f.storageKey)}` : '');
            return `
              <div style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;background:var(--bg-sub,#f1f5f9);border:1px solid var(--line,#cbd5e1);border-radius:6px;font-size:12px;margin:2px 4px 2px 0;">
                <span>${fileTypeIcon(f.mime)}</span>
                <span style="font-weight:500;">${esc(f.name)}</span>
                <small style="opacity:0.7;">(${formatFileSize(f.size)})</small>
                ${href ? `<a href="${href}" target="_blank" rel="noopener noreferrer" download="${esc(f.name)}" style="color:var(--accent,#0284c7);text-decoration:none;font-weight:600;margin-left:4px;" title="Download file">⬇</a>` : ''}
              </div>
            `;
          }).join('');

          return `
            <div class="feedback-card-attachments" style="margin-top:8px;">
              <small style="display:block;font-weight:600;color:var(--ink-sub);margin-bottom:4px;">Attachments (${attachments.length}):</small>
              ${imgHtml ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px;">${imgHtml}</div>` : ''}
              ${otherHtml ? `<div style="display:flex;flex-wrap:wrap;gap:4px;">${otherHtml}</div>` : ''}
            </div>
          `;
        })();

        return `
          <article class="bug-item card">
            <div class="bug-row" style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:12px 14px;">
              <div style="flex:1;">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
                  <span class="chip" style="font-size:12px;font-weight:600;">${fb.category === 'bug' ? '🐞 Bug' : fb.category === 'idea' ? '💡 Idea' : '❓ Question'}</span>
                  <b style="font-size:13px;">${esc(fb.userLogin ? '@' + fb.userLogin : (fb.userEmail || 'Guest'))}</b>
                  ${limitTag}
                  <small style="color:var(--ink-sub);">${esc(bugWhen(fb.createdAt * 1000))}</small>
                  ${fb.resolved && fb.resolvedAt ? `<span class="chip" style="font-size:11px;color:var(--ok, #10b981);">✓ Resolved ${esc(bugWhen(fb.resolvedAt * 1000))}</span>` : ''}
                </div>
                <p style="margin:0 0 8px 0;font-size:14px;white-space:pre-wrap;">${esc(fb.message)}</p>
                ${(() => {
                  if (!fb.url) return '';
                  const isSafe = /^https?:\/\//i.test(fb.url);
                  return `<small style="display:block;color:var(--ink-sub);margin-bottom:8px;">Page: ${isSafe ? `<a href="${esc(fb.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);">${esc(fb.url)}</a>` : `<span>${esc(fb.url)}</span>`}</small>`;
                })()}
                ${(fb.deviceInfo?.breadcrumbs && fb.deviceInfo.breadcrumbs.length) ? `
                  <details style="margin-top:8px;font-size:12px;color:var(--ink-sub);">
                    <summary style="cursor:pointer;user-select:none;font-weight:500;">User actions (${fb.deviceInfo.breadcrumbs.length})</summary>
                    <ul style="margin:4px 0 0 16px;padding:0;line-height:1.5;">
                      ${fb.deviceInfo.breadcrumbs.map(c => `<li><span style="opacity:0.7;">${esc(c.ago || '')}</span>: <b>${esc(c.action || '')}</b> ${esc(c.details || '')}</li>`).join('')}
                    </ul>
                  </details>
                ` : ''}
                ${attachmentsHtml}
              </div>
              <div>
                ${fb.resolved ? `
                  <button class="btn tiny ghost" type="button" data-feedback-unresolve="${esc(fb.id)}" title="Reopen this report">Reopen</button>
                ` : `
                  <button class="btn tiny" type="button" data-feedback-resolve="${esc(fb.id)}">Resolve</button>
                `}
              </div>
            </div>
          </article>
        `;
      }).join('');

      const canLoadMore = items.length < feedbackTotal && feedbackFilterCategory === 'all' && !feedbackSearchQuery;
      const loadMoreHtml = canLoadMore ? `
        <div style="text-align:center;padding:16px 0;" id="feedbackLoadMoreBox">
          <button type="button" class="btn small" id="feedbackLoadMoreBtn">Load more (${items.length} of ${feedbackTotal})</button>
        </div>
      ` : '';

      container.innerHTML = cardsHtml + loadMoreHtml;

      container.querySelectorAll('.feedback-screenshot-thumb').forEach(img => {
        img.addEventListener('click', () => {
          const src = img.getAttribute('src');
          if (src) {
            const win = window.open('', '_blank');
            if (win) {
              try { win.opener = null; } catch (_) {}
              win.document.write('<!DOCTYPE html><title>Screenshot</title><body style="margin:0;background:#0f172a;display:flex;align-items:center;justify-content:center;min-height:100vh;"><img style="max-width:100%;max-height:100vh;object-fit:contain;" src="' + src + '"></body>');
              win.document.close();
            }
          }
        });
      });

      container.querySelectorAll('[data-fb-set-limit]').forEach(btn => {
        btn.addEventListener('click', () => {
          const userKey = btn.dataset.fbSetLimit;
          const current = btn.dataset.currentLimit || '';
          const input = prompt(`Set custom feedback limit per hour for ${userKey} (number, or empty for role default):`, current);
          if (input === null) return;
          const trimmed = input.trim();
          const limit = trimmed === '' ? null : Number(trimmed);
          if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0)) {
            feedbackNotice('Please enter a valid positive number.', true);
            return;
          }
          accountFetch('/api/feedback/limit', {
            method: 'POST',
            body: JSON.stringify({ userId: userKey, limit })
          }).then(() => {
            if (limit !== null) feedbackUserLimits[userKey] = limit;
            else delete feedbackUserLimits[userKey];
            renderCustomOverridesList();
            renderFeedbackCards(feedbackLoadedItems, container);
            feedbackNotice(`Feedback limit updated for ${userKey}: ${limit !== null ? limit + '/hr' : 'role default'}`);
          }).catch(err => {
            feedbackNotice(err.message, true);
          });
        });
      });

      const loadMoreBtn = container.querySelector('#feedbackLoadMoreBtn');
      if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
          loadMoreBtn.disabled = true;
          loadMoreBtn.textContent = 'Loading...';
          const isResolvedQuery = feedbackStatusTab === "resolved" ? "1" : "0";
          accountFetch(`/api/feedback?resolved=${isResolvedQuery}&limit=${FEEDBACK_PAGE_LIMIT}&offset=${items.length}`).then(res => {
            const more = (res && res.feedback) || [];
            items.push(...more);
            feedbackTotal = Number(res?.total) || items.length;
            renderFeedbackCards(items, container);
          }).catch(() => {
            loadMoreBtn.disabled = false;
            loadMoreBtn.textContent = 'Failed to load. Retry?';
          });
        });
      }
    }

    function paintTelegramRecipientsView(box, initialRecipients, fallbackChatId) {
      let recipients = Array.isArray(initialRecipients) ? [...initialRecipients] : [];
      let editingId = null;

      function render() {
        const fallbackDisplay = fallbackChatId ? `<code>${esc(fallbackChatId)}</code> (from env)` : 'Not configured';
        const isEditing = Boolean(editingId);
        const editingItem = isEditing ? recipients.find(r => r.id === editingId) : null;

        box.innerHTML = `
          <div class="card" style="padding:18px; display:flex; flex-direction:column; gap:16px; border:1px solid var(--line);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
              <div>
                <b style="font-size:16px; display:flex; align-items:center; gap:8px;">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="#26a5e4"><path d="M12 0a12 12 0 1 0 0 24 12 12 0 0 0 0-24Z" fill="#26a5e4"/><path d="m5.5 11.7 11.6-4.5c.5-.2.9.1.7.9l-2 9.2c-.1.7-.5.8-1 .5l-3-2.2-1.4 1.4c-.2.2-.3.3-.6.3l.2-3.1 5.6-5.1c.2-.2 0-.3-.3-.1l-6.9 4.3-3-.9c-.7-.2-.7-.5.1-.7Z" fill="#ffffff"/></svg>
                  Telegram Notification Recipients
                </b>
                <small style="color:var(--ink-sub); display:block; margin-top:3px; font-size:12.5px;">
                  Unified recipient directory controlling automated alerts for User Feedback, Bug Reports, and CI/CD Deployments.
                </small>
              </div>
              <div style="display:flex; gap:6px; align-items:center;">
                <span style="padding:3px 10px; border-radius:6px; background:#dbeafe; font-size:11px; font-weight:600; color:#1e40af;">Unified Bot Dispatcher</span>
                <span style="padding:3px 10px; border-radius:6px; background:var(--bg-sub, #f1f5f9); font-size:11px; font-weight:600; color:var(--ink-sub, #64748b);">Developer Console</span>
              </div>
            </div>

            <div class="info-callout" style="padding:10px 14px; border-radius:6px; background:#eff6ff; border-left:3px solid #3b82f6; font-size:12px; color:#1e40af; display:flex; align-items:center; gap:8px;">
              <span>💡</span>
              <span><strong>Single Source of Truth:</strong> Disabling a recipient here halts both Website Feedback alerts and GitHub Actions CI/CD deployment notifications. Private recipients must launch the bot first via <code>/start</code> in Telegram.</span>
            </div>

            <form id="telegramRecipientForm" style="display:flex; flex-wrap:wrap; align-items:flex-end; gap:10px; padding:12px; background:var(--bg-sub, #f8fafc); border-radius:8px; border:1px solid var(--line);">
              <div style="width:200px;">
                <label for="telegramChatIdInput" style="display:block; font-size:11.5px; font-weight:500; color:var(--ink-sub); margin-bottom:4px;">Telegram Chat ID</label>
                <input type="text" id="telegramChatIdInput" placeholder="1308341417 or -100..." style="width:100%; height:32px; padding:0 10px; border-radius:6px; border:1px solid var(--line); font:inherit; font-size:12.5px; background:var(--bg); color:var(--ink); box-sizing:border-box;" value="${esc(editingItem ? editingItem.chatId : '')}" required>
              </div>
              <div style="flex:1; min-width:180px;">
                <label for="telegramLabelInput" style="display:block; font-size:11.5px; font-weight:500; color:var(--ink-sub); margin-bottom:4px;">Recipient Name / Label</label>
                <input type="text" id="telegramLabelInput" placeholder="Alex (Lead), QA Channel" style="width:100%; height:32px; padding:0 10px; border-radius:6px; border:1px solid var(--line); font:inherit; font-size:12.5px; background:var(--bg); color:var(--ink); box-sizing:border-box;" value="${esc(editingItem ? editingItem.label : '')}">
              </div>
              <div style="width:120px;">
                <label for="telegramStatusSelect" style="display:block; font-size:11.5px; font-weight:500; color:var(--ink-sub); margin-bottom:4px;">Status</label>
                <select id="telegramStatusSelect" style="width:100%; height:32px; padding:0 10px; border-radius:6px; border:1px solid var(--line); font:inherit; font-size:12.5px; background:var(--bg); color:var(--ink); box-sizing:border-box;">
                  <option value="active" ${(!editingItem || editingItem.status === 'active') ? 'selected' : ''}>Active</option>
                  <option value="disabled" ${(editingItem && editingItem.status === 'disabled') ? 'selected' : ''}>Disabled</option>
                </select>
              </div>
              <button type="submit" class="btn primary" id="telegramSubmitBtn" style="white-space:nowrap; height:32px; padding:0 12px; font-size:12.5px; font-weight:500;">
                ${isEditing ? '✓ Save Recipient' : '+ Add Recipient'}
              </button>
              ${isEditing ? '<button type="button" class="btn ghost" id="telegramCancelEditBtn" style="height:32px; padding:0 12px; font-size:12.5px;">Cancel</button>' : ''}
            </form>

            <div style="display:flex; flex-direction:column; gap:8px;">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <small style="font-weight:600; color:var(--ink-sub); text-transform:uppercase; letter-spacing:0.5px; font-size:11px;">
                  Configured Recipients (<span id="telegramRecipientsCount">${recipients.length}</span>)
                </small>
                <small style="color:var(--ink-sub); font-size:12px;">Fallback ID: ${fallbackDisplay}</small>
              </div>

              <div style="border:1px solid var(--line); border-radius:8px; overflow:hidden;">
                <table style="width:100%; border-collapse:collapse; font-size:12.5px;">
                  <thead>
                    <tr style="background:var(--bg-sub, #f8fafc);">
                      <th style="text-align:left; padding:9px 12px; color:var(--ink-sub); font-size:11px; text-transform:uppercase; border-bottom:1px solid var(--line);">Label</th>
                      <th style="text-align:left; padding:9px 12px; color:var(--ink-sub); font-size:11px; text-transform:uppercase; border-bottom:1px solid var(--line);">Chat ID</th>
                      <th style="text-align:left; padding:9px 12px; color:var(--ink-sub); font-size:11px; text-transform:uppercase; border-bottom:1px solid var(--line);">Type</th>
                      <th style="text-align:left; padding:9px 12px; color:var(--ink-sub); font-size:11px; text-transform:uppercase; border-bottom:1px solid var(--line);">Status</th>
                      <th style="text-align:right; padding:9px 12px; color:var(--ink-sub); font-size:11px; text-transform:uppercase; border-bottom:1px solid var(--line);">Actions</th>
                    </tr>
                  </thead>
                  <tbody id="telegramRecipientsTableBody">
                    ${recipients.length === 0 ? `
                      <tr>
                        <td colspan="5" style="text-align:center; padding:20px; color:var(--ink-sub);">
                          No Telegram recipients configured yet. The fallback ID from environment is used.
                        </td>
                      </tr>
                    ` : recipients.map(r => {
                      const isGroup = String(r.chatId || '').startsWith('-');
                      const isActive = r.status === 'active';
                      return `
                        <tr data-recipient-row="${esc(r.id)}">
                          <td style="padding:11px 12px; border-bottom:1px solid var(--line); vertical-align:middle;">
                            <strong>${esc(r.label || 'Unnamed Recipient')}</strong>
                          </td>
                          <td style="padding:11px 12px; border-bottom:1px solid var(--line); vertical-align:middle;">
                            <code>${esc(r.chatId)}</code>
                          </td>
                          <td style="padding:11px 12px; border-bottom:1px solid var(--line); vertical-align:middle;">
                            <span class="badge ${isGroup ? 'group' : 'user'}" style="padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600; background:${isGroup ? '#f3e8ff' : '#e0f2fe'}; color:${isGroup ? '#7e22ce' : '#0369a1'};">
                              ${isGroup ? 'Group' : 'Private Chat'}
                            </span>
                          </td>
                          <td style="padding:11px 12px; border-bottom:1px solid var(--line); vertical-align:middle;">
                            <span class="badge ${isActive ? 'active' : 'inactive'}" style="padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600; background:${isActive ? 'var(--success-bg, #dcfce7)' : 'var(--bg-sub, #f1f5f9)'}; color:${isActive ? '#065f46' : 'var(--ink-sub, #64748b)'};">
                              ${isActive ? '● Active' : '○ Disabled'}
                            </span>
                          </td>
                          <td style="text-align:right; padding:11px 12px; border-bottom:1px solid var(--line); vertical-align:middle; white-space:nowrap;">
                            ${isActive ? `
                              <button type="button" class="btn small ghost" data-tg-action="test" data-chat-id="${esc(r.chatId)}" style="height:26px; padding:0 8px; font-size:11.5px; border:1px solid var(--line); border-radius:4px; cursor:pointer;" title="Send test ping">🔔 Test</button>
                            ` : `
                              <button type="button" class="btn small ghost" data-tg-action="test" data-chat-id="${esc(r.chatId)}" disabled style="height:26px; padding:0 8px; font-size:11.5px; border:1px solid var(--line); border-radius:4px; opacity:0.45; cursor:not-allowed; background:var(--bg-sub, #f1f5f9); color:var(--ink-sub, #94a3b8);" title="Recipient is disabled. Change status to Active to test.">🔔 Test</button>
                            `}
                            <button type="button" class="btn small ghost" data-tg-action="edit" data-id="${esc(r.id)}" style="height:26px; padding:0 8px; font-size:11.5px; border:1px solid var(--line); border-radius:4px; cursor:pointer; margin-left:4px;">✏ Edit</button>
                            <button type="button" class="btn small danger" data-tg-action="remove" data-id="${esc(r.id)}" style="height:26px; padding:0 8px; font-size:11.5px; background:var(--danger-bg, #fee2e2); color:var(--danger, #dc2626); border:1px solid #fecaca; border-radius:4px; cursor:pointer; margin-left:4px;">✕ Remove</button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;

        bindEvents();
      }

      function bindEvents() {
        const form = box.querySelector('#telegramRecipientForm');
        if (form) {
          form.addEventListener('submit', (e) => {
            e.preventDefault();
            const chatIdInput = box.querySelector('#telegramChatIdInput');
            const labelInput = box.querySelector('#telegramLabelInput');
            const statusSelect = box.querySelector('#telegramStatusSelect');

            const chatId = (chatIdInput?.value || '').trim();
            const label = (labelInput?.value || '').trim();
            const status = statusSelect?.value === 'disabled' ? 'disabled' : 'active';

            if (!/^-?\d+$/.test(chatId)) {
              feedbackNotice('Please enter a valid numeric Telegram Chat ID (e.g. 1308341417 or -100...).', true);
              return;
            }

            let updatedList;
            if (editingId) {
              updatedList = recipients.map(r => r.id === editingId ? { ...r, chatId, label, status, updatedAt: Date.now() } : r);
            } else {
              if (recipients.some(r => r.chatId === chatId)) {
                feedbackNotice('Recipient with this Chat ID already exists.', true);
                return;
              }
              const newRecipient = {
                id: 'tg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                chatId,
                label,
                status,
                createdAt: Date.now(),
                updatedAt: Date.now()
              };
              updatedList = [...recipients, newRecipient];
            }

            const submitBtn = box.querySelector('#telegramSubmitBtn');
            if (submitBtn) submitBtn.disabled = true;

            accountFetch('/api/feedback/telegram-recipients', {
              method: 'POST',
              body: JSON.stringify({ recipients: updatedList })
            }).then(res => {
              recipients = res.recipients || updatedList;
              const wasEditing = Boolean(editingId);
              editingId = null;
              feedbackNotice(wasEditing ? 'Telegram recipient updated.' : 'Telegram recipient added.');
              render();
            }).catch(err => {
              feedbackNotice(err.message, true);
              if (submitBtn) submitBtn.disabled = false;
            });
          });
        }

        const cancelBtn = box.querySelector('#telegramCancelEditBtn');
        if (cancelBtn) {
          cancelBtn.addEventListener('click', () => {
            editingId = null;
            render();
          });
        }

        box.querySelectorAll('[data-tg-action="edit"]').forEach(btn => {
          btn.addEventListener('click', () => {
            editingId = btn.dataset.id;
            render();
            box.querySelector('#telegramChatIdInput')?.focus();
          });
        });

        box.querySelectorAll('[data-tg-action="remove"]').forEach(btn => {
          btn.addEventListener('click', () => {
            const idToRemove = btn.dataset.id;
            const target = recipients.find(r => r.id === idToRemove);
            const label = target?.label || target?.chatId || 'this recipient';
            if (!confirm('Remove ' + label + ' from Telegram recipients?')) return;

            btn.disabled = true;
            const updatedList = recipients.filter(r => r.id !== idToRemove);

            accountFetch('/api/feedback/telegram-recipients', {
              method: 'POST',
              body: JSON.stringify({ recipients: updatedList })
            }).then(res => {
              recipients = res.recipients || updatedList;
              if (editingId === idToRemove) editingId = null;
              feedbackNotice('Telegram recipient removed.');
              render();
            }).catch(err => {
              feedbackNotice(err.message, true);
              btn.disabled = false;
            });
          });
        });

        box.querySelectorAll('[data-tg-action="test"]').forEach(btn => {
          btn.addEventListener('click', () => {
            if (btn.disabled) return;
            const chatId = btn.dataset.chatId;
            const origText = btn.innerHTML;
            btn.disabled = true;
            btn.textContent = '⏳ Testing...';

            accountFetch('/api/feedback/telegram-test', {
              method: 'POST',
              body: JSON.stringify({ chatId })
            }).then(() => {
              btn.textContent = '✓ Sent!';
              feedbackNotice('Test message delivered to Chat ID ' + chatId);
              setTimeout(() => {
                btn.innerHTML = origText;
                btn.disabled = false;
              }, 3000);
            }).catch(err => {
              feedbackNotice(err.message, true);
              btn.innerHTML = origText;
              btn.disabled = false;
            });
          });
        });
      }

      render();
    }

    function paintBugs(preset) {
      const box = document.getElementById("bugList");
      if (!box) return;
      paintBugKpis();
      const draw = (rows) => {
        paintBugKpis();
        if(box.dataset.bugListTab)bugExpansion.set(box.dataset.bugListTab,{
          days:new Set([...box.querySelectorAll('[data-bug-day][open]')].map(node=>node.dataset.bugDay)),
          history:new Set([...box.querySelectorAll('[data-bug-history][open]')].map(node=>node.dataset.bugHistory)),
          bugs:new Set([...box.querySelectorAll('[data-bug][aria-expanded="true"]')].map(node=>node.dataset.bug)),
        });
        const shown = rows.filter((row) => bugTab === "done" ? row.resolved : !row.resolved);
        box.innerHTML = bugListHtml(shown, bugTab !== "done");
        box.dataset.bugListTab=bugTab;
        const expanded=bugExpansion.get(bugTab);if(!expanded)return;
        box.querySelectorAll('[data-bug-day]').forEach(node=>{node.open=expanded.days.has(node.dataset.bugDay);});
        box.querySelectorAll('[data-bug-history]').forEach(node=>{node.open=expanded.history.has(node.dataset.bugHistory);});
        box.querySelectorAll('[data-bug]').forEach(node=>{if(expanded.bugs.has(node.dataset.bug)){node.setAttribute('aria-expanded','true');node.classList.add('active');node.closest('.bug-item').querySelector('.bug-body').hidden=false;}});
      };
      const onBugs = () => (document.querySelector("section.on") || {}).id === "bugs";
      if (Array.isArray(preset)) { draw(preset); return; }
      if (!isDeveloper()) return;
      if (bugTab === "security") {
        if (securityEventsCache) {
          paintSecurityEventsView(box, securityEventsCache);
          return;
        }
        box.innerHTML = '<p class="sub">Loading…</p>';
        accountFetch('/api/security-events').then(data => {
          if (!onBugs() || bugTab !== "security") return;
          securityEventsCache = (data && data.events) || [];
          updateSecurityTabBadge(securityEventsCache);
          paintSecurityEventsView(box, securityEventsCache);
        }).catch(() => {
          if (onBugs() && bugTab === "security") box.innerHTML = '<p class="sub">Security events could not be loaded.</p>';
        });
        return;
      }
      if (bugTab === "telegram") {
        box.innerHTML = '<p class="sub">Loading Telegram recipients...</p>';
        accountFetch('/api/feedback/telegram-recipients').then(data => {
          if (!onBugs() || bugTab !== "telegram") return;
          paintTelegramRecipientsView(box, data && data.recipients, data && data.fallbackChatId);
        }).catch(err => {
          if (onBugs() && bugTab === "telegram") box.innerHTML = '<p class="sub">Failed to load Telegram recipients: ' + esc(err.message) + '</p>';
        });
        return;
      }
      if (bugTab === "feedback") {
        box.innerHTML = '<p class="sub">Loading user feedback...</p>';
        const isResolvedQuery = feedbackStatusTab === "resolved" ? "1" : "0";
        accountFetch(`/api/feedback?resolved=${isResolvedQuery}&limit=${FEEDBACK_PAGE_LIMIT}&offset=0`).then(data => {
          if (!onBugs() || bugTab !== "feedback") return;
          updateFeedbackTabBadge(data.counts?.open);
          feedbackLoadedItems = (data && data.feedback) || [];
          feedbackTotal = Number(data && data.total) || feedbackLoadedItems.length;
          feedbackUserLimits = (data && data.userLimits) || {};
          if (typeof data?.breadcrumbsLimit === 'number') {
            feedbackBreadcrumbsLimit = data.breadcrumbsLimit;
            window.__breadcrumbsLimit = data.breadcrumbsLimit;
          }

          const bugCount = feedbackLoadedItems.filter(i => i.category === 'bug').length;
          const ideaCount = feedbackLoadedItems.filter(i => i.category === 'idea').length;
          const qCount = feedbackLoadedItems.filter(i => i.category === 'question').length;

          box.innerHTML = `
            <div class="feedback-filter-toolbar card" style="padding:12px;margin-bottom:14px;display:flex;flex-direction:column;gap:10px;scroll-margin-top:60px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <div class="steps" style="margin:0;">
                  <button type="button" class="step ${feedbackStatusTab === 'active' ? 'on' : ''}" data-fb-status="active">Active (${data.counts?.open ?? bugCount})</button>
                  <button type="button" class="step ${feedbackStatusTab === 'resolved' ? 'on' : ''}" data-fb-status="resolved">Resolved archive (${data.counts?.resolved ?? 0})</button>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <div style="display:flex;align-items:center;gap:4px;font-size:12px;color:var(--ink-sub);">
                    <label for="feedbackBreadcrumbsLimitInput" title="Maximum recorded User actions history items">User actions:</label>
                    <input type="number" id="feedbackBreadcrumbsLimitInput" min="0" max="50" style="width:50px;height:28px;padding:0 6px;border-radius:4px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:12px;" value="${feedbackBreadcrumbsLimit}">
                    <button type="button" class="btn tiny ghost" id="feedbackSaveBreadcrumbsBtn" title="Save global User actions history limit">Save</button>
                  </div>
                  <button type="button" class="btn tiny ghost" id="feedbackExportCsv" title="Export filtered feedback to CSV" style="scroll-margin-top:60px;">📥 CSV</button>
                  <input type="search" id="feedbackSearchInput" placeholder="Search message, user, url..." value="${esc(feedbackSearchQuery)}" style="width:180px;height:32px;padding:0 10px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink);box-sizing:border-box;font:inherit;font-size:13px;">
                </div>
              </div>
              <div class="feedback-filter-chips" style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn chip ${feedbackFilterCategory === 'all' ? 'on' : ''}" data-fb-filter="all">All (${feedbackLoadedItems.length})</button>
                <button type="button" class="btn chip ${feedbackFilterCategory === 'bug' ? 'on' : ''}" data-fb-filter="bug">🐞 Bugs (${bugCount})</button>
                <button type="button" class="btn chip ${feedbackFilterCategory === 'idea' ? 'on' : ''}" data-fb-filter="idea">💡 Ideas (${ideaCount})</button>
                ${qCount ? `<button type="button" class="btn chip ${feedbackFilterCategory === 'question' ? 'on' : ''}" data-fb-filter="question">❓ Questions (${qCount})</button>` : ''}
              </div>
            </div>
            <div class="card feedback-limits-panel" style="padding:14px;margin-bottom:14px;display:flex;flex-direction:column;gap:12px;border:1px solid var(--accent, #0284c7);">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                <div>
                  <b style="font-size:14px;display:flex;align-items:center;gap:6px;">⚙ Custom User Feedback Limits</b>
                  <small style="color:var(--ink-sub);display:block;margin-top:2px;">
                    Configure hourly feedback limits for specific user accounts (overrides role defaults: Developer 20/hr, Teacher 10/hr, Student 5/hr, Guest 1/hr).
                  </small>
                </div>
                <span class="chip" style="font-size:11px;opacity:0.8;">Admin &amp; Dev Control</span>
              </div>
              <form id="feedbackCustomLimitForm" style="display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;padding:10px;background:var(--bg-sub, rgba(15,23,42,0.03));border-radius:8px;border:1px solid var(--line);">
                <div style="flex:1;min-width:180px;">
                  <label for="feedbackCustomUserInput" style="display:block;font-size:12px;font-weight:500;color:var(--ink-sub);margin-bottom:4px;">User login or ID</label>
                  <input type="text" id="feedbackCustomUserInput" required placeholder="e.g. student_alice or ID" style="width:100%;height:32px;padding:0 8px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink);box-sizing:border-box;font:inherit;font-size:13px;">
                </div>
                <div style="width:120px;">
                  <label for="feedbackCustomLimitInput" style="display:block;font-size:12px;font-weight:500;color:var(--ink-sub);margin-bottom:4px;">Limit / hour</label>
                  <input type="number" id="feedbackCustomLimitInput" min="0" max="1000" required placeholder="e.g. 15" style="width:100%;height:32px;padding:0 8px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--ink);box-sizing:border-box;font:inherit;font-size:13px;">
                </div>
                <button type="submit" class="btn small" id="feedbackCustomSaveBtn" style="height:32px;white-space:nowrap;">Set user limit</button>
              </form>
              <div id="feedbackCustomOverridesSection" style="display:flex;flex-direction:column;gap:6px;">
                <small style="font-weight:600;color:var(--ink-sub);text-transform:uppercase;letter-spacing:0.5px;font-size:11px;">
                  Active Custom Overrides (<span id="feedbackOverridesCount">0</span>)
                </small>
                <div id="feedbackCustomOverridesList" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
              </div>
            </div>
            <div id="feedbackCardsList"></div>
          `;

          const listContainer = box.querySelector('#feedbackCardsList');
          renderFeedbackCards(feedbackLoadedItems, listContainer);
          renderCustomOverridesList();

          const customLimitForm = box.querySelector('#feedbackCustomLimitForm');
          if (customLimitForm) {
            customLimitForm.addEventListener('submit', (e) => {
              e.preventDefault();
              const userInput = box.querySelector('#feedbackCustomUserInput');
              const limitInput = box.querySelector('#feedbackCustomLimitInput');
              const uKey = (userInput?.value || '').trim();
              const limVal = Number((limitInput?.value || '').trim());
              if (!uKey) {
                feedbackNotice('Please enter a user login or ID.', true);
                return;
              }
              if (!Number.isSafeInteger(limVal) || limVal < 0 || limVal > 1000) {
                feedbackNotice('Limit must be an integer between 0 and 1000.', true);
                return;
              }
              accountFetch('/api/feedback/limit', {
                method: 'POST',
                body: JSON.stringify({ userId: uKey, limit: limVal })
              }).then(() => {
                feedbackUserLimits[uKey] = limVal;
                renderCustomOverridesList();
                renderFeedbackCards(feedbackLoadedItems, listContainer);
                if (userInput) userInput.value = '';
                if (limitInput) limitInput.value = '';
                feedbackNotice(`Feedback limit set for ${uKey}: ${limVal} / hr`);
              }).catch(err => {
                feedbackNotice(err.message, true);
              });
            });
          }

          box.querySelector('#feedbackSaveBreadcrumbsBtn')?.addEventListener('click', () => {
            const input = box.querySelector('#feedbackBreadcrumbsLimitInput');
            const val = Number(input?.value);
            if (!Number.isSafeInteger(val) || val < 0 || val > 100) {
              feedbackNotice('User actions limit must be between 0 and 100.', true);
              return;
            }
            accountFetch('/api/feedback/settings', {
              method: 'POST',
              body: JSON.stringify({ breadcrumbsLimit: val })
            }).then(res => {
              feedbackBreadcrumbsLimit = res.breadcrumbsLimit;
              window.__breadcrumbsLimit = res.breadcrumbsLimit;
              feedbackNotice('Saved User actions limit: ' + res.breadcrumbsLimit);
            }).catch(err => {
              feedbackNotice(err.message, true);
            });
          });

          // Handle Active / Resolved toggle
          box.querySelectorAll('[data-fb-status]').forEach(btn => {
            btn.addEventListener('click', () => {
              if (feedbackStatusTab === btn.dataset.fbStatus) return;
              feedbackStatusTab = btn.dataset.fbStatus || 'active';
              paintBugs();
            });
          });

          // Handle Category filters
          box.querySelectorAll('[data-fb-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
              feedbackFilterCategory = btn.dataset.fbFilter || 'all';
              box.querySelectorAll('[data-fb-filter]').forEach(b => b.classList.toggle('on', b === btn));
              renderFeedbackCards(feedbackLoadedItems, listContainer);
            });
          });

          // Handle Search input
          const searchInput = box.querySelector('#feedbackSearchInput');
          if (searchInput) {
            searchInput.addEventListener('input', (e) => {
              feedbackSearchQuery = e.target.value;
              renderFeedbackCards(feedbackLoadedItems, listContainer);
            });
          }

          // Handle Export CSV
          const exportBtn = box.querySelector('#feedbackExportCsv');
          if (exportBtn) {
            exportBtn.addEventListener('click', () => {
              const currentFiltered = filterFeedbackItems(feedbackLoadedItems);
              exportFeedbackCsv(currentFiltered);
            });
          }
        }).catch(() => {
          if (onBugs()) box.innerHTML = '<p class="sub">Failed to load feedback reports.</p>';
        });
        return;
      }
      accountFetch("/api/feedback?limit=1").then(data => {
        updateFeedbackTabBadge(data.counts?.open);
      }).catch(()=>{});
      if (bugCache) {
        draw(bugCache);
        accountFetch("/api/bugs?heads=1").then((data) => {
          if (!onBugs()) return;
          const heads = (data && data.heads) || [];
          const known = new Map(bugCache.map((row) => [row.id, row]));
          const need = [];
          heads.forEach((head) => {
            const row = known.get(head.id);
            if (!row || row.hits !== head.hits || !!row.resolved !== !!head.resolved || row.resolvedAt!==head.resolvedAt) need.push(head.id);
          });
          const live = new Set(heads.map((head) => head.id));
          bugCache = bugCache.filter((row) => live.has(row.id));
          if (!need.length) { draw(bugCache); return; }
          return (async()=>{
            const map = new Map(bugCache.map((row) => [row.id, row]));
            for(let start=0;start<need.length;start+=20){
              const full=await accountFetch('/api/bugs?ids='+need.slice(start,start+20).map(encodeURIComponent).join(','));
              ((full&&full.bugs)||[]).forEach(row=>map.set(row.id,row));
            }
            bugCache = heads.map((head) => map.get(head.id)).filter(Boolean);
            if (onBugs()) draw(bugCache);
          })();
        }).catch(() => {});
        return;
      }
      box.innerHTML = '<p class="sub">Loading…</p>';
      accountFetch("/api/bugs").then((data) => {
        if (!onBugs()) return;
        bugCache = (data && data.bugs) || [];
        draw(bugCache);
      }).catch(() => {
        if (onBugs()) box.innerHTML = '<p class="sub">The bug list could not be loaded.</p>';
      });
    }

    function paintBugKpis() {
      const activeBtn = document.getElementById("bugKpiActive");
      if (!activeBtn) return;
      const countEl = document.getElementById("bugKpiActiveCount");
      const hitsEl = document.getElementById("bugKpiActiveHits");
      const highestEl = document.getElementById("bugKpiActiveHighest");

      const active = (bugCache || []).filter((b) => !b.resolved);
      const activeCount = active.length;
      const totalHits = active.reduce((sum, b) => sum + (Number(b.hits) || 1), 0);

      if (countEl) countEl.textContent = String(activeCount);
      if (hitsEl) hitsEl.textContent = "signature" + (activeCount === 1 ? "" : "s") + " (" + totalHits + " hit" + (totalHits === 1 ? "" : "s") + ")";
      if (highestEl) {
        if (active.length) {
          const sorted = active.slice().sort((a, b) => (Number(b.hits) || 1) - (Number(a.hits) || 1));
          const top = sorted[0];
          const topPath = ((top.method || "") + " " + (top.path || top.request?.url || "")).trim();
          highestEl.textContent = "Highest: " + (topPath || "Unknown route") + " (" + (top.hits || 1) + " hits)";
        } else {
          highestEl.textContent = "No active worker errors";
        }
      }

      const uptimeEl = document.getElementById("bugKpiSystemUptime");
      const queueEl = document.getElementById("bugKpiSystemQueue");
      if (uptimeEl) uptimeEl.textContent = navigator.onLine ? "100%" : "Offline";
      if (queueEl) {
        const queueSize = typeof backgroundQueueSize === "function" ? backgroundQueueSize() : 0;
        const memoryStr = window.performance?.memory?.usedJSHeapSize ? " · RAM: " + (window.performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1) + " MB" : "";
        queueEl.textContent = "Prefetch Queue: " + queueSize + " pending" + (navigator.onLine ? " · Online" : " · Offline") + memoryStr;
      }

      if (isDeveloper() || isTeacher()) {
        accountFetch("/api/admin/changes").then((data) => {
          const changes = (data && data.changes) || [];
          const auditCountEl = document.getElementById("bugKpiAuditCount");
          const auditLatestEl = document.getElementById("bugKpiAuditLatest");
          if (auditCountEl) auditCountEl.textContent = String(changes.length);
          if (auditLatestEl) {
            const latest = changes[0];
            if (latest) {
              const actor = latest.from_login || latest.from_name || "user";
              auditLatestEl.textContent = "Latest: " + (latest.type || latest.status || "change") + " for @" + actor;
            } else {
              auditLatestEl.textContent = "No recorded mutation events";
            }
          }
        }).catch(() => {});
      }
    }

    function onBugKpiActiveClick() {
      bugTab = "open";
      document.querySelectorAll("[data-bug-tab]").forEach((btn) => btn.classList.toggle("on", btn.dataset.bugTab === "open"));
      if (bugCache) paintBugs(bugCache);
      else paintBugs();
      document.getElementById("bugList")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function onBugKpiSystemClick() {
      const dialog = document.createElement("dialog");
      dialog.className = "bug-kpi-dialog";
      const queueSize = typeof backgroundQueueSize === "function" ? backgroundQueueSize() : 0;
      const online = navigator.onLine;
      const memoryStr = window.performance?.memory?.usedJSHeapSize ? (window.performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1) + " MB" : "N/A";

      dialog.innerHTML = '<form method="dialog"><button class="bug-kpi-dialog-close" aria-label="Close">✕</button></form>' +
        '<h2>System Health &amp; Cache Diagnostics</h2>' +
        '<div style="display:flex;flex-direction:column;gap:12px;font-size:13.5px;">' +
          '<div style="display:flex;justify-content:space-between;padding:8px 12px;background:var(--saas-card-muted,#f8fafc);border-radius:8px;">' +
            '<span style="color:var(--saas-text-muted);">Network Status:</span>' +
            '<b style="color:' + (online ? '#16a34a' : '#dc2626') + ';">' + (online ? '● Online (Edge Connected)' : '○ Offline') + '</b>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;padding:8px 12px;background:var(--saas-card-muted,#f8fafc);border-radius:8px;">' +
            '<span style="color:var(--saas-text-muted);">Cache Subsystem:</span>' +
            '<b>IndexedDB / LocalStorage Active</b>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;padding:8px 12px;background:var(--saas-card-muted,#f8fafc);border-radius:8px;">' +
            '<span style="color:var(--saas-text-muted);">Background Queue:</span>' +
            '<b>' + queueSize + ' pending requests</b>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;padding:8px 12px;background:var(--saas-card-muted,#f8fafc);border-radius:8px;">' +
            '<span style="color:var(--saas-text-muted);">Heap Memory:</span>' +
            '<b>' + memoryStr + '</b>' +
          '</div>' +
          '<div id="bugSystemPingBox" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:var(--saas-card-muted,#f8fafc);border-radius:8px;">' +
            '<span style="color:var(--saas-text-muted);">API Latency:</span>' +
            '<button type="button" class="btn tiny" id="bugSystemPingBtn">Run Ping Test</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;">' +
          '<button type="button" class="btn ghost saas-btn" id="bugSystemOpenStats">Open Statistics</button>' +
          '<form method="dialog"><button class="btn primary saas-btn">Done</button></form>' +
        '</div>';

      document.body.appendChild(dialog);
      dialog.addEventListener("close", () => dialog.remove());
      dialog.querySelector("#bugSystemOpenStats")?.addEventListener("click", () => {
        dialog.close();
        visit("stats");
      });
      dialog.querySelector("#bugSystemPingBtn")?.addEventListener("click", () => {
        const pingBtn = dialog.querySelector("#bugSystemPingBtn");
        if (!pingBtn) return;
        pingBtn.disabled = true;
        pingBtn.textContent = "Pinging…";
        const t0 = performance.now();
        accountFetch("/api/me/state").then(() => {
          const ms = Math.round(performance.now() - t0);
          pingBtn.replaceWith(document.createTextNode(ms + " ms (HTTP 200)"));
        }).catch((err) => {
          pingBtn.disabled = false;
          pingBtn.textContent = "Failed (" + err.message + ")";
        });
      });
      dialog.showModal();
    }

    function onBugKpiAuditClick() {
      const dialog = document.createElement("dialog");
      dialog.className = "bug-kpi-dialog";
      dialog.innerHTML = '<form method="dialog"><button class="bug-kpi-dialog-close" aria-label="Close">✕</button></form>' +
        '<h2>Accounts Mutations Audit Log</h2>' +
        '<p class="sub" style="margin-bottom:14px;">Recent account mutations and role change requests from <code>/api/admin/changes</code>.</p>' +
        '<div id="bugAuditDialogList" style="max-height:300px;overflow:auto;display:flex;flex-direction:column;gap:8px;font-size:13px;">' +
          '<p class="sub">Loading audit log…</p>' +
        '</div>' +
        '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;">' +
          '<button type="button" class="btn ghost saas-btn" id="bugAuditOpenAdmin">Open Accounts</button>' +
          '<form method="dialog"><button class="btn primary saas-btn">Close</button></form>' +
        '</div>';

      document.body.appendChild(dialog);
      dialog.addEventListener("close", () => dialog.remove());
      dialog.querySelector("#bugAuditOpenAdmin")?.addEventListener("click", () => {
        dialog.close();
        visit("admin");
      });
      accountFetch("/api/admin/changes").then((data) => {
        const box = dialog.querySelector("#bugAuditDialogList");
        if (!box) return;
        const changes = (data && data.changes) || [];
        if (!changes.length) {
          box.innerHTML = '<p class="sub">No account mutation events found.</p>';
          return;
        }
        box.innerHTML = changes.slice(0, 30).map((row, idx) => {
          const user = row.from_login || row.from_email || "User";
          const whenStr = row.created_at ? bugWhen(row.created_at * 1000) : "Date not recorded";
          const st = row.status || "recorded";
          const badgeCls = st === "approved" ? "badge-emerald" : st === "rejected" ? "badge-rose" : "badge-amber";
          return '<div style="padding:10px 12px;background:var(--saas-card-muted,#f8fafc);border-radius:8px;border:1px solid var(--saas-border,#e2e8f0);display:flex;justify-content:space-between;align-items:center;gap:10px;">' +
            '<div>' +
              '<b>' + (idx + 1) + '. @' + esc(user) + '</b> <span style="color:var(--saas-text-muted);font-size:12px;">(' + esc(row.type || 'account mutation') + ')</span>' +
              '<div style="font-size:11.5px;color:var(--saas-text-muted);margin-top:3px;">' + esc(whenStr) + '</div>' +
            '</div>' +
            '<span class="badge ' + badgeCls + '" style="font-size:11px;font-weight:700;text-transform:uppercase;">' + esc(st) + '</span>' +
          '</div>';
        }).join("");
      }).catch((err) => {
        const box = dialog.querySelector("#bugAuditDialogList");
        if (box) box.innerHTML = '<p class="sub" style="color:#dc2626;">Failed to load audit records: ' + esc(err.message) + '</p>';
      });
      dialog.showModal();
    }

    let securityEventsCache = null;
    let securityCategory = "all";
    let securityShowResolved = false;

    function updateSecurityTabBadge(events) {
      const btn = document.querySelector('button[data-bug-tab="security"]');
      if (!btn) return;
      const openCount = (events || []).filter((e) => !e.resolved).length;
      btn.textContent = openCount > 0 ? `Security (${openCount})` : "Security";
    }

    function paintSecurityEventsView(box, events) {
      const all = Array.isArray(events) ? events : [];
      const activeList = all.filter((e) => (securityShowResolved ? true : !e.resolved));
      const resolvedCount = all.filter((e) => e.resolved).length;
      const cats = [
        ["all", "All"],
        ["origin_block", "Origin block"],
        ["probe", "Probe"],
        ["auth_denied", "Auth denied"],
        ["role_denied", "Role denied"],
        ["unknown_route", "Unknown route"],
      ];
      const counts = Object.fromEntries(cats.map(([k]) => [k, k === "all" ? activeList.length : activeList.filter((e) => e.category === k).length]));
      const filtered = securityCategory === "all" ? activeList : activeList.filter((e) => e.category === securityCategory);
      const pillsHtml = cats.map(([key, label]) =>
        `<button class="sec-pill${securityCategory === key ? " on" : ""}" type="button" data-sec-cat="${key}">${esc(label)} (${counts[key] || 0})</button>`
      ).join("");
      const toolbarHtml = `<div class="sec-toolbar"><div class="sec-filters">${pillsHtml}</div><button class="btn ghost saas-btn" type="button" id="secShowResolvedBtn">${securityShowResolved ? `Hide resolved (${resolvedCount})` : `Show resolved (${resolvedCount})`}</button></div>`;
      if (!filtered.length) {
        const emptyText = activeList.length ? "No security events in this category." : "No security events recorded.";
        box.innerHTML = toolbarHtml + `<p class="sub">${emptyText}</p>`;
        return;
      }
      const days = new Map();
      filtered.forEach((row) => {
        const key = bugDayKey(row.lastAt);
        if (!days.has(key)) days.set(key, []);
        days.get(key).push(row);
      });
      const daysHtml = [...days.keys()].sort((a, b) => b.localeCompare(a)).map((key, dayIndex) => {
        const rowsHtml = days.get(key).map((row, idx) => {
          const who = [row.ip || "unknown IP", row.country ? `(${row.country})` : ""].filter(Boolean).join(" ");
          const caption = `${esc(row.category)} · ${esc(row.status)} ${esc(row.reason)} · ${esc(who)}<small class="bug-stamp">${esc(row.when || bugWhen(row.lastAt, "UTC"))}</small>`;
          const resolveBtn = !row.resolved ? `<button class="day-hide bug-resolve saas-btn" type="button" data-sec-resolve="${esc(row.id)}" aria-label="Mark reviewed" title="Mark reviewed">✓</button>` : "";
          const copyBtn = `<button class="day-edit bug-copy saas-btn" type="button" data-bug-copy="${esc(row.id)}" aria-label="Copy event body" title="Copy event body">⧉</button>`;
          const metaHtml = `<div class="sec-meta"><span>IP: ${esc(row.ip || "none")}</span><span>Country: ${esc(row.country || "none")}</span><span>UA: ${esc(row.userAgent || "none")}</span><span>Origin: ${esc(row.origin || "none")}</span></div>`;
          const detailJson = JSON.stringify({ method: row.method, url: row.request?.url || row.path, status: row.status, category: row.category, reason: row.reason, request: row.request, response: row.response }, null, 2);
          return `<div class="bug-item${row.resolved ? " is-fixed" : ""}"><div class="day-row saas-card"><button class="day" type="button" data-sec-row="${esc(row.id)}" aria-expanded="false"><span class="date saas-badge saas-badge-muted"><b>${idx + 1}</b><small>×${Math.max(1, Number(row.hits) || 1)}</small></span><b>${esc(row.method)} ${esc(row.path)}</b><span class="label about saas-badge saas-badge-info">${caption}</span></button><div class="day-tools">${resolveBtn}${copyBtn}</div></div><div class="bug-body" hidden>${metaHtml}<pre class="bug-detail">${esc(detailJson)}</pre></div></div>`;
        }).join("");
        return `<details class="bug-day" data-bug-day="${esc(key || "unknown")}"${dayIndex === 0 ? " open" : ""}><summary><span>${esc(bugDayLabel(key))}</span><small>${days.get(key).length}</small></summary><div class="bug-day-list">${rowsHtml}</div></details>`;
      }).join("");
      box.innerHTML = toolbarHtml + daysHtml;
    }

    document.addEventListener("click", (event) => {
      const catBtn = event.target.closest("[data-sec-cat]");
      if (catBtn && bugTab === "security") {
        securityCategory = catBtn.dataset.secCat || "all";
        const box = document.getElementById("bugList");
        if (box && securityEventsCache) paintSecurityEventsView(box, securityEventsCache);
        return;
      }
      if (event.target.closest("#secShowResolvedBtn") && bugTab === "security") {
        securityShowResolved = !securityShowResolved;
        const box = document.getElementById("bugList");
        if (box && securityEventsCache) paintSecurityEventsView(box, securityEventsCache);
        return;
      }
      const secRow = event.target.closest("[data-sec-row]");
      if (secRow) {
        const expanded = secRow.getAttribute("aria-expanded") === "true";
        secRow.setAttribute("aria-expanded", expanded ? "false" : "true");
        secRow.classList.toggle("active", !expanded);
        const body = secRow.closest(".bug-item")?.querySelector(".bug-body");
        if (body) body.hidden = expanded;
        return;
      }
      const secResolve = event.target.closest("[data-sec-resolve]");
      if (secResolve) {
        const id = secResolve.dataset.secResolve;
        secResolve.disabled = true;
        accountFetch("/api/security-events/resolve", { method: "POST", body: JSON.stringify({ id }) }).then(() => {
          if (securityEventsCache) {
            securityEventsCache = securityEventsCache.map((row) => row.id === id ? { ...row, resolved: true, resolvedAt: Date.now() } : row);
            updateSecurityTabBadge(securityEventsCache);
            const box = document.getElementById("bugList");
            if (box && bugTab === "security") paintSecurityEventsView(box, securityEventsCache);
          }
        }).catch(() => {
          secResolve.disabled = false;
        });
        return;
      }
      if (event.target.closest("#bugKpiActive")) { onBugKpiActiveClick(); return; }
      if (event.target.closest("#bugKpiSystem")) { onBugKpiSystemClick(); return; }
      if (event.target.closest("#bugKpiAudit")) { onBugKpiAuditClick(); return; }
    });

    window.paintBugs = paintBugs;
    window.paintBugKpis = paintBugKpis;
