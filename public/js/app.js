// Main SPA Router & App Controller for Souk Ain El Melh
(function () {
  const U = window.SoukUtils;
  const API = window.SoukAPI;

  const app = {
    user: null,
    meta: null,
    unreadMessages: 0,
    unreadNotifications: 0,
    selectedRegion: 'all',

    async refreshMeta() {
      this.meta = await API.get('/api/meta');
      return this.meta;
    },

    async refreshAuth() {
      const data = await API.get('/api/auth/me');
      const prevUserId = this.user ? this.user.id : null;
      this.user = data.user || null;
      this.unreadMessages = data.unread_messages || 0;
      this.unreadNotifications = data.unread_notifications || 0;
      this.updateChrome();

      if (this.user && this.user.id !== prevUserId) {
        API.connectStream();
      } else if (!this.user) {
        API.disconnectStream();
      }
      return this.user;
    },

    updateChrome() {
      const setBadge = (id, count) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (count > 0) {
          el.textContent = count > 99 ? '99+' : count;
          el.classList.remove('hidden');
        } else {
          el.classList.add('hidden');
        }
      };

      setBadge('headerMsgBadge', this.unreadMessages);
      setBadge('bottomMsgBadge', this.unreadMessages);
      setBadge('notifBadge', this.unreadNotifications);

      const adminLink = document.getElementById('headerAdminLink');
      if (adminLink) {
        adminLink.classList.toggle('hidden', !(this.user && this.user.role === 'admin'));
      }

      const av = document.getElementById('headerAccountAvatar');
      const lbl = document.getElementById('headerAccountLabel');
      if (this.user) {
        av.innerHTML = this.user.avatar_url
          ? `<img src="${U.esc(this.user.avatar_url)}" alt="" />`
          : U.esc(this.user.name.charAt(0));
        lbl.textContent = this.user.name.split(' ')[0];
      } else {
        av.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:15px;height:15px;"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>';
        lbl.textContent = 'دخول';
      }
    }
  };

  function setActiveNav(navName) {
    document.querySelectorAll('[data-nav]').forEach(el => {
      el.classList.toggle('active', el.dataset.nav === navName);
    });
  }

  async function router() {
    const raw = (location.hash || '#/').slice(1);
    const [pathPart, queryPart] = raw.split('?');
    const path = pathPart || '/';
    const params = new URLSearchParams(queryPart || '');
    const root = document.getElementById('appRoot');

    window.scrollTo(0, 0);

    try {
      if (path === '/' || path === '') {
        setActiveNav('home');
        await window.SoukViews.home(root, app, params);
      } else if (path === '/browse') {
        setActiveNav('browse');
        await window.SoukViews.browse(root, app, params);
      } else if (path.startsWith('/listing/')) {
        setActiveNav('home');
        await window.SoukViews.listing(root, app, path.slice('/listing/'.length));
      } else if (path === '/sell') {
        setActiveNav('sell');
        await window.SoukViews.sell(root, app, params);
      } else if (path === '/chat' || path.startsWith('/chat/')) {
        setActiveNav('chat');
        const cid = path.startsWith('/chat/') ? path.slice('/chat/'.length) : null;
        await window.SoukViews.chat(root, app, cid);
      } else if (path === '/favorites') {
        setActiveNav('favorites');
        await window.SoukViews.favorites(root, app);
      } else if (path === '/account') {
        setActiveNav('account');
        await window.SoukViews.account(root, app, params);
      } else if (path.startsWith('/seller/')) {
        setActiveNav('home');
        await window.SoukViews.seller(root, app, path.slice('/seller/'.length));
      } else if (path === '/admin') {
        setActiveNav('admin');
        await window.SoukViews.admin(root, app);
      } else {
        setActiveNav('home');
        await window.SoukViews.home(root, app, params);
      }
    } catch (err) {
      root.innerHTML = `
        <div class="container">
          <div class="empty-state">
            <strong>تعذر عرض الصفحة</strong>
            <p class="small muted">${U.esc(err.message || 'حدث خطأ غير متوقع')}</p>
            <a href="#/" class="btn btn-primary btn-sm">العودة للرئيسية</a>
          </div>
        </div>
      `;
    }
  }

  // Global favorite toggle listener on listing cards
  document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-fav-toggle]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    if (!app.user) {
      U.toast('يرجى تسجيل الدخول لحفظ المنتجات في المفضلة', 'error');
      location.hash = '#/account';
      return;
    }
    const id = btn.dataset.favToggle;
    try {
      const r = await API.post(`/api/listings/${encodeURIComponent(id)}/favorite`);
      btn.classList.toggle('active', r.is_favorite);
      const svg = btn.querySelector('svg');
      if (svg) svg.setAttribute('fill', r.is_favorite ? 'currentColor' : 'none');
      U.toast(r.is_favorite ? 'تمت الإضافة إلى المفضلة' : 'تمت الإزالة من المفضلة', 'success');
    } catch (err) {
      U.toast(err.message, 'error');
    }
  });

  // Header search form
  document.getElementById('headerSearchForm').addEventListener('submit', e => {
    e.preventDefault();
    const q = document.getElementById('headerSearchInput').value.trim();
    location.hash = '#/browse' + (q ? `?q=${encodeURIComponent(q)}` : '');
  });

  // Notifications modal
  document.getElementById('notifBtn').addEventListener('click', async () => {
    if (!app.user) {
      location.hash = '#/account';
      return;
    }
    const data = await API.get('/api/notifications');
    U.openModal('الإشعارات', `
      ${data.notifications.length ? `
        <div style="display:flex;justify-content:flex-end;margin-bottom:8px;">
          <button type="button" class="btn btn-ghost btn-sm" id="markAllNotifBtn">تحديد الكل كمقروء</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${data.notifications.map(n => `
            <a href="${U.esc(n.link || '#/')}" class="notif-link" style="display:block;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:${n.is_read ? 'var(--surface)' : 'var(--primary-soft)'};">
              <div class="bold small">${U.esc(n.title)}</div>
              <div class="xsmall muted">${U.esc(n.body)}</div>
              <div class="xsmall muted mt-1">${U.esc(U.formatRelative(n.created_at))}</div>
            </a>
          `).join('')}
        </div>
      ` : '<p class="center muted small">لا توجد إشعارات حالياً.</p>'}
    `, close => {
      document.querySelectorAll('.notif-link').forEach(a => a.addEventListener('click', close));
      const markBtn = document.getElementById('markAllNotifBtn');
      if (markBtn) {
        markBtn.onclick = async () => {
          await API.post('/api/notifications/read-all');
          app.unreadNotifications = 0;
          app.updateChrome();
          close();
        };
      }
    });
  });

  // Live SSE notification toast when receiving a new message outside that chat
  API.on('new_message', payload => {
    if (!app.user || payload.message.sender_id === app.user.id) return;
    if (!location.hash.startsWith(`#/chat/${payload.conversation_id}`)) {
      U.toast(`رسالة جديدة من ${payload.from_name || 'مستخدم'}`, 'success');
      app.refreshAuth();
    }
  });

  window.addEventListener('hashchange', router);

  // Register Service Worker for Android PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Boot app
  Promise.all([app.refreshMeta(), app.refreshAuth()])
    .then(router)
    .catch(err => {
      document.getElementById('appRoot').innerHTML = `
        <div class="container">
          <div class="empty-state">
            <strong>تعذر الاتصال بالخادم</strong>
            <p class="small muted">${U.esc(err.message)}</p>
          </div>
        </div>
      `;
    });
})();
