window.SoukViews = window.SoukViews || {};

window.SoukViews.chat = async function (root, app, activeConvId = null) {
  const U = window.SoukUtils;
  if (!app.user) {
    root.innerHTML = `
      <div class="container">
        <div class="auth-wrap card card-pad center">
          <h2>المحادثات الخاصة</h2>
          <p class="muted small">سجّل دخولك للتواصل بأمان مع البائعين والمشترين داخل سوق عين الملح.</p>
          <a href="#/account?next=${encodeURIComponent('#/chat')}" class="btn btn-primary btn-block mt-2">تسجيل الدخول</a>
        </div>
      </div>
    `;
    return;
  }

  root.innerHTML = `
    <div class="container">
      <div class="card chat-shell ${activeConvId ? 'show-thread' : ''}" id="chatShell">
        <aside class="chat-list">
          <div class="chat-list-header">
            <span>الرسائل</span>
            <span class="small muted" id="convTotal"></span>
          </div>
          <div class="chat-list-scroll" id="convListScroll">
            <div class="loading-page" style="border:0;"><div class="spinner"></div></div>
          </div>
        </aside>
        <section class="chat-thread" id="chatThreadArea">
          <div class="empty-state" style="border:0;height:100%;justify-content:center;">
            <strong>اختر محادثة لعرض الرسائل</strong>
            <p class="small muted">لبدء محادثة جديدة، افتح أي منتج واضغط على «راسل البائع».</p>
          </div>
        </section>
      </div>
    </div>
  `;

  let currentConv = activeConvId;
  let unsubscribe = null;

  async function loadConversations() {
    const data = await window.SoukAPI.get('/api/conversations');
    const list = data.conversations;
    document.getElementById('convTotal').textContent = `${list.length} محادثة`;
    const scroll = document.getElementById('convListScroll');
    if (!scroll) return;
    if (!list.length) {
      scroll.innerHTML = `<div class="center muted small" style="padding:36px 16px;">لا توجد محادثات بعد.<br/>افتح منتجاً واضغط «راسل البائع».</div>`;
      return;
    }
    scroll.innerHTML = list.map(c => `
      <button type="button" class="conv-item ${c.id === currentConv ? 'active' : ''}" data-conv-id="${U.esc(c.id)}">
        ${U.avatarHtml({ name: c.other_name, avatar_url: c.other_avatar }, 'avatar-sm')}
        <div class="conv-meta">
          <div class="conv-top">
            <span class="conv-name">${U.esc(c.other_name)}</span>
            <span class="conv-time">${c.last_time ? U.esc(U.formatRelative(c.last_time)) : ''}</span>
          </div>
          <div class="conv-product">${U.esc(c.listing_title)}</div>
          <div class="conv-top">
            <span class="conv-last">${c.last_text ? U.esc(c.last_text) : c.last_image ? '📷 صورة' : 'ابدأ المحادثة...'}</span>
            ${c.unread_count > 0 && c.id !== currentConv ? `<span class="unread-pill">${c.unread_count}</span>` : ''}
          </div>
        </div>
      </button>
    `).join('');

    scroll.querySelectorAll('[data-conv-id]').forEach(btn => {
      btn.onclick = () => {
        location.hash = `#/chat/${btn.dataset.convId}`;
      };
    });
  }

  function renderMessageBubble(m) {
    const mine = m.sender_id === app.user.id;
    return `
      <div class="msg-row ${mine ? 'me' : 'them'}">
        <div class="msg-bubble">
          ${m.image_url ? `<img src="${U.esc(m.image_url)}" alt="صورة مرسلة" class="msg-img" data-zoom-img="${U.esc(m.image_url)}" />` : ''}
          ${m.text ? `<div>${U.esc(m.text)}</div>` : ''}
          <div class="msg-time">${U.esc(U.formatTime(m.created_at))}</div>
        </div>
      </div>
    `;
  }

  async function loadThread(convId) {
    const area = document.getElementById('chatThreadArea');
    if (!area) return;
    area.innerHTML = '<div class="loading-page" style="border:0;height:100%;justify-content:center;"><div class="spinner"></div></div>';

    let data;
    try {
      data = await window.SoukAPI.get(`/api/conversations/${encodeURIComponent(convId)}/messages`);
    } catch (err) {
      area.innerHTML = `<div class="empty-state" style="border:0;"><strong>${U.esc(err.message)}</strong></div>`;
      return;
    }

    const conv = data.conversation;
    const other = conv.other || { id: '', name: 'مستخدم' };
    const isBlocked = conv.blocked_by_me || conv.blocked_by_other;

    area.innerHTML = `
      <div class="chat-thread-header">
        <button type="button" class="icon-btn" id="chatBackBtn" aria-label="رجوع">›</button>
        <a href="#/seller/${U.esc(other.id)}" style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;">
          ${U.avatarHtml(other, 'avatar-sm')}
          <div style="min-width:0;">
            <div class="bold" style="font-size:0.95rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${U.esc(other.name)}</div>
            <div class="xsmall muted">${U.esc(other.region || 'عين الملح')}</div>
          </div>
        </a>
        <button type="button" class="btn btn-secondary btn-sm" id="chatBlockBtn">${conv.blocked_by_me ? 'إلغاء الحظر' : 'حظر'}</button>
        <button type="button" class="btn btn-secondary btn-sm" id="chatReportBtn">تبليغ</button>
      </div>
      <a href="#/listing/${U.esc(conv.listing_id)}" class="chat-product-bar">
        ${conv.listing_image ? `<img src="${U.esc(conv.listing_image)}" alt="" />` : ''}
        <div style="flex:1;min-width:0;">
          <div class="bold" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${U.esc(conv.listing_title)}</div>
          <div class="xsmall muted">${U.esc(U.formatDzd(conv.listing_price))} · ${U.esc(U.statusLabel(conv.listing_status))}</div>
        </div>
        <span class="small bold" style="color:var(--primary);">عرض المنتج ←</span>
      </a>
      <div class="chat-messages" id="chatMessagesBox">
        ${data.messages.length ? data.messages.map(renderMessageBubble).join('') : `<div class="center muted small" style="margin:auto;">ابدأ المحادثة مع ${U.esc(other.name)} حول المنتج.</div>`}
      </div>
      ${isBlocked ? `
        <div class="alert alert-warn" style="margin:10px;">
          ${conv.blocked_by_me ? 'لقد قمت بحظر هذا المستخدم. ألغِ الحظر لإرسال الرسائل.' : 'لا يمكن إرسال رسائل في هذه المحادثة.'}
        </div>
      ` : `
        <form class="chat-composer" id="chatComposer">
          <label for="chatImgInput" class="icon-btn" title="إرسال صورة" aria-label="إرسال صورة">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
          </label>
          <input type="file" id="chatImgInput" accept="image/*" class="hidden" />
          <input type="text" id="chatTextInput" placeholder="اكتب رسالتك..." maxlength="1500" autocomplete="off" />
          <button type="submit" class="btn btn-primary btn-sm">إرسال</button>
        </form>
      `}
    `;

    const msgBox = document.getElementById('chatMessagesBox');
    msgBox.scrollTop = msgBox.scrollHeight;
    msgBox.addEventListener('click', e => {
      const img = e.target.closest('[data-zoom-img]');
      if (img) U.openModal('عرض الصورة', `<img src="${U.esc(img.dataset.zoomImg)}" style="width:100%;border-radius:12px;" />`);
    });

    document.getElementById('chatBackBtn').onclick = () => {
      location.hash = '#/chat';
    };

    document.getElementById('chatBlockBtn').onclick = async () => {
      try {
        const r = await window.SoukAPI.post(`/api/users/${encodeURIComponent(other.id)}/block`);
        U.toast(r.blocked ? 'تم حظر المستخدم' : 'تم إلغاء الحظر', 'success');
        loadThread(convId);
      } catch (err) {
        U.toast(err.message, 'error');
      }
    };

    document.getElementById('chatReportBtn').onclick = () => {
      U.openModal('التبليغ عن مستخدم', `
        <form id="chatRepForm" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label for="crReason">السبب</label>
            <select id="crReason">
              <option value="احتيال أو نصب">احتيال أو نصب</option>
              <option value="رسائل مزعجة (سبام)">رسائل مزعجة (سبام)</option>
              <option value="محتوى غير لائق">محتوى غير لائق</option>
              <option value="سبب آخر">سبب آخر</option>
            </select>
          </div>
          <div class="field">
            <label for="crDetails">تفاصيل</label>
            <textarea id="crDetails"></textarea>
          </div>
          <button type="submit" class="btn btn-danger btn-block">إرسال البلاغ</button>
        </form>
      `, close => {
        document.getElementById('chatRepForm').onsubmit = async e => {
          e.preventDefault();
          try {
            await window.SoukAPI.post('/api/reports', {
              target_type: 'user',
              target_id: other.id,
              reason: document.getElementById('crReason').value,
              details: document.getElementById('crDetails').value.trim()
            });
            close();
            U.toast('تم إرسال البلاغ للإدارة', 'success');
          } catch (err) {
            U.toast(err.message, 'error');
          }
        };
      });
    };

    const composer = document.getElementById('chatComposer');
    if (composer) {
      composer.onsubmit = async e => {
        e.preventDefault();
        const input = document.getElementById('chatTextInput');
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        try {
          await window.SoukAPI.post(`/api/conversations/${encodeURIComponent(convId)}/messages`, { text });
        } catch (err) {
          U.toast(err.message, 'error');
          input.value = text;
        }
      };

      document.getElementById('chatImgInput').onchange = async e => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          const dataUrl = await U.compressImage(file, 960, 0.78);
          await window.SoukAPI.post(`/api/conversations/${encodeURIComponent(convId)}/messages`, { image: dataUrl });
        } catch (err) {
          U.toast(err.message, 'error');
        }
        e.target.value = '';
      };
    }

    app.refreshAuth();
  }

  // Subscribe to real-time SSE message pushes
  unsubscribe = window.SoukAPI.on('new_message', payload => {
    if (!document.getElementById('chatShell')) {
      if (unsubscribe) unsubscribe();
      return;
    }
    if (payload.conversation_id === currentConv) {
      const box = document.getElementById('chatMessagesBox');
      if (box) {
        if (box.querySelector('.center')) box.innerHTML = '';
        box.insertAdjacentHTML('beforeend', renderMessageBubble(payload.message));
        box.scrollTop = box.scrollHeight;
      }
      // Mark read quietly if from other person
      if (payload.message.sender_id !== app.user.id) {
        window.SoukAPI.get(`/api/conversations/${encodeURIComponent(currentConv)}/messages`).then(() => app.refreshAuth()).catch(() => {});
      }
    }
    loadConversations();
  });

  await loadConversations();
  if (activeConvId) {
    await loadThread(activeConvId);
  }
};
