window.SoukViews = window.SoukViews || {};

window.SoukViews.admin = async function (root, app) {
  const U = window.SoukUtils;
  if (!app.user || app.user.role !== 'admin') {
    root.innerHTML = `
      <div class="container">
        <div class="auth-wrap card card-pad center">
          <h2>صلاحيات غير كافية</h2>
          <p class="muted small">لوحة تحكم الإدارة مخصصة لمديري سوق عين الملح فقط.</p>
          <a href="#/" class="btn btn-primary btn-sm mt-2">العودة للرئيسية</a>
        </div>
      </div>
    `;
    return;
  }

  let tab = 'stats';

  async function render() {
    root.innerHTML = `
      <div class="container">
        <div class="section-header">
          <h1 class="section-title">لوحة تحكم إدارة سوق عين الملح</h1>
          <a href="#/" class="btn btn-secondary btn-sm">العودة للسوق</a>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${tab === 'stats' ? 'active' : ''}" data-adm-tab="stats">الإحصائيات</button>
          <button type="button" class="tab-btn ${tab === 'reports' ? 'active' : ''}" data-adm-tab="reports">البلاغات</button>
          <button type="button" class="tab-btn ${tab === 'listings' ? 'active' : ''}" data-adm-tab="listings">الإعلانات</button>
          <button type="button" class="tab-btn ${tab === 'users' ? 'active' : ''}" data-adm-tab="users">المستخدمون</button>
          <button type="button" class="tab-btn ${tab === 'categories' ? 'active' : ''}" data-adm-tab="categories">الأقسام</button>
        </div>
        <div id="adminBody"><div class="loading-page"><div class="spinner"></div></div></div>
      </div>
    `;
    root.querySelectorAll('[data-adm-tab]').forEach(b => {
      b.onclick = () => { tab = b.dataset.admTab; render(); };
    });

    const body = document.getElementById('adminBody');

    if (tab === 'stats') {
      const data = await window.SoukAPI.get('/api/admin/stats');
      const s = data.stats;
      body.innerHTML = `
        <div class="stats-grid">
          <div class="stat-card"><div class="stat-num">${s.users_total}</div><div class="stat-label">إجمالي المستخدمين</div></div>
          <div class="stat-card"><div class="stat-num">${s.listings_active}</div><div class="stat-label">إعلانات نشطة</div></div>
          <div class="stat-card"><div class="stat-num">${s.listings_sold}</div><div class="stat-label">إعلانات تم بيعها</div></div>
          <div class="stat-card"><div class="stat-num" style="color:${s.reports_open ? 'var(--danger)' : 'var(--primary)'}">${s.reports_open}</div><div class="stat-label">بلاغات مفتوحة</div></div>
          <div class="stat-card"><div class="stat-num">${s.listings_featured}</div><div class="stat-label">إعلانات مميزة</div></div>
          <div class="stat-card"><div class="stat-num">${s.conversations_total}</div><div class="stat-label">المحادثات</div></div>
          <div class="stat-card"><div class="stat-num">${s.messages_total}</div><div class="stat-label">الرسائل المتبادلة</div></div>
          <div class="stat-card"><div class="stat-num">${s.users_banned}</div><div class="stat-label">حسابات محظورة</div></div>
        </div>
        <div class="card card-pad">
          <h3 style="margin:0 0 12px;">توزيع الإعلانات حسب الأقسام</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>القسم</th><th>عدد الإعلانات</th></tr></thead>
              <tbody>
                ${data.by_category.map(c => `<tr><td>${U.esc(c.name_ar)}</td><td><strong>${c.count}</strong></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (tab === 'reports') {
      const data = await window.SoukAPI.get('/api/admin/reports');
      body.innerHTML = data.reports.length ? `
        <div class="card table-wrap">
          <table class="data-table">
            <thead><tr><th>النوع</th><th>الهدف</th><th>السبب</th><th>المُبلِّغ</th><th>الحالة</th><th>إجراء</th></tr></thead>
            <tbody>
              ${data.reports.map(r => `
                <tr>
                  <td>${r.target_type === 'listing' ? 'إعلان' : 'مستخدم'}</td>
                  <td>${U.esc(r.target_label || r.target_id)}${r.details ? `<div class="xsmall muted">${U.esc(r.details)}</div>` : ''}</td>
                  <td>${U.esc(r.reason)}</td>
                  <td>${U.esc(r.reporter_name)}</td>
                  <td><span class="pill ${r.status === 'open' ? 'pill-danger' : 'pill-primary'}">${U.esc(r.status)}</span></td>
                  <td style="white-space:nowrap;">
                    ${r.status === 'open' ? `
                      <button type="button" class="btn btn-primary btn-sm" data-rep-act="${U.esc(r.id)}" data-st="resolved">معالجة</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-rep-act="${U.esc(r.id)}" data-st="dismissed">رفض</button>
                    ` : '—'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<div class="empty-state">لا توجد بلاغات مسجلة.</div>';
      body.querySelectorAll('[data-rep-act]').forEach(b => {
        b.onclick = async () => {
          await window.SoukAPI.patch(`/api/admin/reports/${b.dataset.repAct}`, { status: b.dataset.st });
          U.toast('تم تحديث حالة البلاغ', 'success');
          render();
        };
      });
    }

    if (tab === 'listings') {
      const data = await window.SoukAPI.get('/api/admin/listings');
      body.innerHTML = data.listings.length ? `
        <div class="card table-wrap">
          <table class="data-table">
            <thead><tr><th>المنتج</th><th>البائع</th><th>السعر</th><th>الحالة</th><th>بلاغات</th><th>إجراءات</th></tr></thead>
            <tbody>
              ${data.listings.map(l => `
                <tr>
                  <td><a href="#/listing/${U.esc(l.id)}" class="bold" style="color:var(--primary);">${U.esc(l.title)}</a><div class="xsmall muted">${U.esc(l.category_name)}</div></td>
                  <td>${U.esc(l.seller_name)}</td>
                  <td>${U.esc(U.formatDzd(l.price_dzd))}</td>
                  <td>${U.esc(U.statusLabel(l.status))}</td>
                  <td>${l.open_reports ? `<span class="pill pill-danger">${l.open_reports}</span>` : '0'}</td>
                  <td style="white-space:nowrap;">
                    <button type="button" class="btn ${l.is_featured ? 'btn-gold' : 'btn-secondary'} btn-sm" data-feat="${U.esc(l.id)}" data-val="${l.is_featured ? '0' : '1'}">${l.is_featured ? '★ مميز' : 'تمييز'}</button>
                    <button type="button" class="btn btn-danger btn-sm" data-adm-del="${U.esc(l.id)}">حذف</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '<div class="empty-state">لا توجد إعلانات.</div>';

      body.querySelectorAll('[data-feat]').forEach(b => {
        b.onclick = async () => {
          await window.SoukAPI.patch(`/api/admin/listings/${b.dataset.feat}/feature`, { is_featured: b.dataset.val === '1' });
          U.toast('تم تحديث تمييز الإعلان', 'success');
          render();
        };
      });
      body.querySelectorAll('[data-adm-del]').forEach(b => {
        b.onclick = async () => {
          if (!confirm('حذف هذا الإعلان المخالف؟')) return;
          await window.SoukAPI.del(`/api/admin/listings/${b.dataset.admDel}`);
          U.toast('تم حذف الإعلان', 'success');
          render();
        };
      });
    }

    if (tab === 'users') {
      const data = await window.SoukAPI.get('/api/admin/users');
      body.innerHTML = `
        <div class="card table-wrap">
          <table class="data-table">
            <thead><tr><th>المستخدم</th><th>التواصل</th><th>المنطقة</th><th>إعلانات / مبيعات</th><th>الدور</th><th>إجراء</th></tr></thead>
            <tbody>
              ${data.users.map(u => `
                <tr>
                  <td class="bold">${U.esc(u.name)}</td>
                  <td class="small">${U.esc(u.phone || '')} ${U.esc(u.email || '')}</td>
                  <td class="small">${U.esc(u.region)}</td>
                  <td>${u.listings_count} / ${u.sold_count}</td>
                  <td>${u.role === 'admin' ? '<span class="pill pill-featured">مدير</span>' : u.is_banned ? '<span class="pill pill-danger">محظور</span>' : '<span class="pill pill-primary">نشط</span>'}</td>
                  <td>
                    ${u.role !== 'admin' ? `
                      <button type="button" class="btn ${u.is_banned ? 'btn-primary' : 'btn-danger'} btn-sm" data-ban="${U.esc(u.id)}" data-val="${u.is_banned ? '0' : '1'}">${u.is_banned ? 'فك الحظر' : 'حظر'}</button>
                    ` : '—'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      body.querySelectorAll('[data-ban]').forEach(b => {
        b.onclick = async () => {
          const isBan = b.dataset.val === '1';
          const reason = isBan ? (prompt('سبب الحظر:', 'مخالفة شروط الاستخدام') || 'مخالفة شروط الاستخدام') : '';
          await window.SoukAPI.patch(`/api/admin/users/${b.dataset.ban}/ban`, { is_banned: isBan, reason });
          U.toast(isBan ? 'تم حظر الحساب وإلغاء جلساته' : 'تم فك الحظر عن الحساب', 'success');
          render();
        };
      });
    }

    if (tab === 'categories') {
      const data = await window.SoukAPI.get('/api/admin/categories');
      body.innerHTML = `
        <div class="card card-pad mb-3">
          <h3 style="margin:0 0 10px;">إضافة قسم جديد</h3>
          <form id="addCatForm" style="display:flex;flex-wrap:wrap;gap:10px;">
            <input id="ncName" type="text" required placeholder="اسم القسم بالعربية" style="flex:1;min-width:180px;height:40px;padding:0 12px;border-radius:10px;border:1px solid var(--border-strong);" />
            <input id="ncSlug" type="text" required placeholder="slug بالإنجليزية (مثال: farming)" style="flex:1;min-width:160px;height:40px;padding:0 12px;border-radius:10px;border:1px solid var(--border-strong);" />
            <button type="submit" class="btn btn-primary btn-sm" style="height:40px;">إضافة</button>
          </form>
        </div>
        <div class="card table-wrap">
          <table class="data-table">
            <thead><tr><th>القسم</th><th>المعرّف</th><th>الإعلانات</th><th>الحالة</th><th>إجراء</th></tr></thead>
            <tbody>
              ${data.categories.map(c => `
                <tr>
                  <td class="bold">${U.esc(c.name_ar)}</td>
                  <td class="small muted">${U.esc(c.slug)}</td>
                  <td>${c.listings_count}</td>
                  <td><span class="pill ${c.is_active ? 'pill-primary' : 'pill-danger'}">${c.is_active ? 'مفعّل' : 'موقوف'}</span></td>
                  <td><button type="button" class="btn btn-secondary btn-sm" data-cat-tog="${c.id}" data-val="${c.is_active ? '0' : '1'}">${c.is_active ? 'إيقاف' : 'تفعيل'}</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      document.getElementById('addCatForm').onsubmit = async e => {
        e.preventDefault();
        try {
          await window.SoukAPI.post('/api/admin/categories', {
            name_ar: document.getElementById('ncName').value.trim(),
            slug: document.getElementById('ncSlug').value.trim()
          });
          await app.refreshMeta();
          U.toast('تمت إضافة القسم بنجاح', 'success');
          render();
        } catch (err) {
          U.toast(err.message, 'error');
        }
      };
      body.querySelectorAll('[data-cat-tog]').forEach(b => {
        b.onclick = async () => {
          await window.SoukAPI.patch(`/api/admin/categories/${b.dataset.catTog}`, { is_active: b.dataset.val === '1' });
          await app.refreshMeta();
          U.toast('تم تحديث حالة القسم', 'success');
          render();
        };
      });
    }
  }

  await render();
};
