window.SoukViews = window.SoukViews || {};

window.SoukViews.account = async function (root, app, params) {
  const U = window.SoukUtils;
  const meta = app.meta || await app.refreshMeta();
  const nextHash = params.get('next') || '#/account';

  // ==================== NOT LOGGED IN: LOGIN / REGISTER ====================
  if (!app.user) {
    let mode = params.get('mode') === 'register' ? 'register' : 'login';

    function renderAuth() {
      root.innerHTML = `
        <div class="container">
          <div class="auth-wrap card card-pad">
            <div class="center mb-3">
              <img src="/assets/logo.png" alt="" style="width:58px;height:58px;border-radius:16px;margin:0 auto 10px;" />
              <h1 style="margin:0;font-size:1.3rem;font-weight:800;">سوق عين الملح</h1>
              <p class="small muted mt-1">${mode === 'login' ? 'سجّل دخولك للبيع والشراء والتواصل في عين الملح' : 'أنشئ حسابك المجاني كبائع ومشترٍ في نفس الوقت'}</p>
            </div>
            <div class="tabs" style="justify-content:center;">
              <button type="button" class="tab-btn ${mode === 'login' ? 'active' : ''}" id="tabLogin">تسجيل الدخول</button>
              <button type="button" class="tab-btn ${mode === 'register' ? 'active' : ''}" id="tabRegister">إنشاء حساب جديد</button>
            </div>
            <div id="authError" class="alert alert-error hidden"></div>

            ${mode === 'login' ? `
              <form id="loginForm" style="display:flex;flex-direction:column;gap:12px;">
                <div class="field">
                  <label for="lId">البريد الإلكتروني أو رقم الهاتف</label>
                  <input id="lId" type="text" required placeholder="مثال: 0661234567 أو name@email.com" />
                </div>
                <div class="field">
                  <label for="lPass">كلمة المرور</label>
                  <input id="lPass" type="password" required placeholder="••••••" />
                </div>
                <button type="submit" class="btn btn-primary btn-block mt-1">دخول</button>
              </form>
            ` : `
              <form id="regForm" style="display:flex;flex-direction:column;gap:12px;">
                <div class="field">
                  <label for="rName">الاسم أو اللقب *</label>
                  <input id="rName" type="text" required minlength="2" maxlength="50" placeholder="مثال: أمين بن علي" />
                </div>
                <div class="field">
                  <label for="rId">البريد الإلكتروني أو رقم الهاتف *</label>
                  <input id="rId" type="text" required placeholder="0661234567 أو name@email.com" />
                </div>
                <div class="field">
                  <label for="rRegion">المنطقة في عين الملح *</label>
                  <select id="rRegion">
                    ${meta.regions.map(r => `<option value="${U.esc(r.name)}">${U.esc(r.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="rPass">كلمة المرور (6 أحرف على الأقل) *</label>
                  <input id="rPass" type="password" required minlength="6" placeholder="اختر كلمة مرور قوية" />
                </div>
                <label class="checkbox-row">
                  <input type="checkbox" id="rShowPhone" />
                  <span>أوافق على إظهار رقم هاتفي علناً في إعلاناتي (يمكنك تغييره لاحقاً)</span>
                </label>
                <button type="submit" class="btn btn-primary btn-block mt-1">إنشاء الحساب</button>
              </form>
            `}
          </div>
        </div>
      `;

      document.getElementById('tabLogin').onclick = () => { mode = 'login'; renderAuth(); };
      document.getElementById('tabRegister').onclick = () => { mode = 'register'; renderAuth(); };

      const showErr = msg => {
        const box = document.getElementById('authError');
        box.textContent = msg;
        box.classList.remove('hidden');
      };

      if (mode === 'login') {
        document.getElementById('loginForm').onsubmit = async e => {
          e.preventDefault();
          try {
            await window.SoukAPI.post('/api/auth/login', {
              identifier: document.getElementById('lId').value.trim(),
              password: document.getElementById('lPass').value
            });
            await app.refreshAuth();
            U.toast('مرحباً بعودتك!', 'success');
            location.hash = nextHash;
          } catch (err) {
            showErr(err.message);
          }
        };
      } else {
        document.getElementById('regForm').onsubmit = async e => {
          e.preventDefault();
          try {
            await window.SoukAPI.post('/api/auth/register', {
              name: document.getElementById('rName').value.trim(),
              identifier: document.getElementById('rId').value.trim(),
              region: document.getElementById('rRegion').value,
              password: document.getElementById('rPass').value,
              show_phone: document.getElementById('rShowPhone').checked
            });
            await app.refreshAuth();
            U.toast('تم إنشاء حسابك بنجاح!', 'success');
            location.hash = nextHash;
          } catch (err) {
            showErr(err.message);
          }
        };
      }
    }

    renderAuth();
    return;
  }

  // ==================== LOGGED IN: PROFILE & MY LISTINGS ====================
  let tab = params.get('tab') || 'listings';
  const [mineRes, blocksRes] = await Promise.all([
    window.SoukAPI.get('/api/listings/mine'),
    window.SoukAPI.get('/api/blocks')
  ]);

  function renderAccount() {
    const u = app.user;
    const myListings = mineRes.listings;
    const blocked = blocksRes.blocked;

    root.innerHTML = `
      <div class="container">
        <div class="card card-pad mb-3" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;">
          <div style="display:flex;align-items:center;gap:14px;">
            ${U.avatarHtml(u, 'avatar-lg')}
            <div>
              <h1 style="margin:0;font-size:1.3rem;font-weight:800;">${U.esc(u.name)}</h1>
              <div class="small muted">${U.esc(u.region)} · عضو منذ ${U.esc(U.formatDate(u.created_at))}</div>
              <div class="xsmall muted mt-1">${u.role === 'admin' ? '<span class="pill pill-featured">مدير التطبيق</span>' : 'بائع ومشترٍ في سوق عين الملح'}</div>
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <a href="#/seller/${U.esc(u.id)}" class="btn btn-secondary btn-sm">عرض ملفي العام</a>
            ${u.role === 'admin' ? '<a href="#/admin" class="btn btn-gold btn-sm">لوحة الإدارة</a>' : ''}
            <button type="button" class="btn btn-danger btn-sm" id="logoutBtn">تسجيل الخروج</button>
          </div>
        </div>

        <div class="tabs">
          <button type="button" class="tab-btn ${tab === 'listings' ? 'active' : ''}" data-atab="listings">إعلاناتي (${myListings.length})</button>
          <button type="button" class="tab-btn ${tab === 'profile' ? 'active' : ''}" data-atab="profile">إعدادات الحساب والخصوصية</button>
          <button type="button" class="tab-btn ${tab === 'security' ? 'active' : ''}" data-atab="security">الأمان والمحظورون (${blocked.length})</button>
        </div>

        <div id="accountTabBody"></div>
      </div>
    `;

    document.getElementById('logoutBtn').onclick = async () => {
      await window.SoukAPI.post('/api/auth/logout');
      await app.refreshAuth();
      U.toast('تم تسجيل الخروج', 'success');
      location.hash = '#/';
    };

    root.querySelectorAll('[data-atab]').forEach(b => {
      b.onclick = () => { tab = b.dataset.atab; renderAccount(); };
    });

    const body = document.getElementById('accountTabBody');

    if (tab === 'listings') {
      if (!myListings.length) {
        body.innerHTML = `
          <div class="empty-state">
            <strong>لم تنشر أي إعلان بعد</strong>
            <p class="small muted">ابدأ ببيع أغراضك المستعملة لسكان عين الملح الآن.</p>
            <a href="#/sell" class="btn btn-primary btn-sm">أضف إعلاناً</a>
          </div>
        `;
      } else {
        body.innerHTML = `
          <div class="listings-grid">
            ${myListings.map(item => `
              <div>
                ${U.renderListingCard(item)}
                <div style="display:flex;gap:6px;margin-top:6px;">
                  <a href="#/sell?edit=${U.esc(item.id)}" class="btn btn-secondary btn-sm" style="flex:1;">تعديل</a>
                  <button type="button" class="btn btn-secondary btn-sm" data-acc-status="${U.esc(item.id)}" data-next-st="${item.status === 'sold' ? 'active' : 'sold'}" style="flex:1;">
                    ${item.status === 'sold' ? 'متاح' : 'تم البيع'}
                  </button>
                  <button type="button" class="btn btn-danger btn-sm" data-acc-del="${U.esc(item.id)}">حذف</button>
                </div>
              </div>
            `).join('')}
          </div>
        `;
        body.querySelectorAll('[data-acc-status]').forEach(b => {
          b.onclick = async () => {
            await window.SoukAPI.patch(`/api/listings/${b.dataset.accStatus}`, { status: b.dataset.nextSt });
            U.toast('تم تحديث الحالة', 'success');
            window.SoukViews.account(root, app, params);
          };
        });
        body.querySelectorAll('[data-acc-del]').forEach(b => {
          b.onclick = async () => {
            if (!confirm('حذف هذا الإعلان؟')) return;
            await window.SoukAPI.del(`/api/listings/${b.dataset.accDel}`);
            U.toast('تم حذف الإعلان', 'success');
            window.SoukViews.account(root, app, params);
          };
        });
      }
    }

    if (tab === 'profile') {
      let pendingAvatar = null;
      body.innerHTML = `
        <div class="card card-pad" style="max-width:640px;">
          <form id="editProfileForm" style="display:flex;flex-direction:column;gap:14px;">
            <div class="field">
              <label>الصورة الشخصية</label>
              <div style="display:flex;align-items:center;gap:12px;">
                <div id="profAvatarPreview">${U.avatarHtml(u, 'avatar-md')}</div>
                <label for="profAvatarInput" class="btn btn-secondary btn-sm">تغيير الصورة</label>
                <input type="file" id="profAvatarInput" accept="image/*" class="hidden" />
              </div>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="pName">الاسم أو اللقب</label>
                <input id="pName" type="text" required value="${U.esc(u.name)}" />
              </div>
              <div class="field">
                <label for="pRegion">المنطقة</label>
                <select id="pRegion">
                  ${meta.regions.map(r => `<option value="${U.esc(r.name)}" ${u.region === r.name ? 'selected' : ''}>${U.esc(r.name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="pEmail">البريد الإلكتروني</label>
                <input id="pEmail" type="email" value="${U.esc(u.email || '')}" placeholder="اختياري إذا وُجد هاتف" />
              </div>
              <div class="field">
                <label for="pPhone">رقم الهاتف</label>
                <input id="pPhone" type="tel" value="${U.esc(u.phone || '')}" placeholder="0661234567" />
              </div>
            </div>
            <div class="field">
              <label for="pBio">نبذة قصيرة</label>
              <textarea id="pBio" placeholder="مثال: أبيع أغراضاً مستعملة نظيفة في حي المستقبل">${U.esc(u.bio || '')}</textarea>
            </div>
            <label class="checkbox-row">
              <input type="checkbox" id="pShowPhone" ${u.show_phone ? 'checked' : ''} />
              <span>إظهار رقم هاتفي علناً في صفحة الإعلان (يظل مخفياً إذا أُلغي التحديد)</span>
            </label>
            <button type="submit" class="btn btn-primary">حفظ التغييرات</button>
          </form>
        </div>
      `;

      document.getElementById('profAvatarInput').onchange = async e => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          pendingAvatar = await U.compressImage(f, 400, 0.85);
          document.getElementById('profAvatarPreview').innerHTML = `<span class="avatar-md"><img src="${pendingAvatar}" alt="" /></span>`;
        } catch (err) {
          U.toast(err.message, 'error');
        }
      };

      document.getElementById('editProfileForm').onsubmit = async e => {
        e.preventDefault();
        try {
          const payload = {
            name: document.getElementById('pName').value.trim(),
            region: document.getElementById('pRegion').value,
            email: document.getElementById('pEmail').value.trim(),
            phone: document.getElementById('pPhone').value.trim(),
            bio: document.getElementById('pBio').value.trim(),
            show_phone: document.getElementById('pShowPhone').checked
          };
          if (pendingAvatar) payload.avatar = pendingAvatar;
          await window.SoukAPI.patch('/api/auth/me', payload);
          await app.refreshAuth();
          U.toast('تم تحديث بيانات حسابك', 'success');
          renderAccount();
        } catch (err) {
          U.toast(err.message, 'error');
        }
      };
    }

    if (tab === 'security') {
      body.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:16px;">
          <div class="card card-pad">
            <h3 style="margin:0 0 12px;">تغيير كلمة المرور</h3>
            <form id="pwForm" style="display:flex;flex-direction:column;gap:12px;">
              <div class="field">
                <label for="oldPw">كلمة المرور الحالية</label>
                <input id="oldPw" type="password" required />
              </div>
              <div class="field">
                <label for="newPw">كلمة المرور الجديدة</label>
                <input id="newPw" type="password" minlength="6" required />
              </div>
              <button type="submit" class="btn btn-primary">تحديث كلمة المرور</button>
            </form>
          </div>
          <div class="card card-pad">
            <h3 style="margin:0 0 12px;">المستخدمون المحظورون</h3>
            ${blocked.length ? blocked.map(b => `
              <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--surface-alt);">
                <div style="display:flex;align-items:center;gap:8px;">
                  ${U.avatarHtml(b, 'avatar-xs')}
                  <span class="bold small">${U.esc(b.name)}</span>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" data-unblock="${U.esc(b.id)}">إلغاء الحظر</button>
              </div>
            `).join('') : '<p class="small muted">لا يوجد مستخدمون محظورون.</p>'}
          </div>
        </div>
      `;

      document.getElementById('pwForm').onsubmit = async e => {
        e.preventDefault();
        try {
          await window.SoukAPI.post('/api/auth/change-password', {
            current_password: document.getElementById('oldPw').value,
            new_password: document.getElementById('newPw').value
          });
          e.target.reset();
          U.toast('تم تغيير كلمة المرور بنجاح', 'success');
        } catch (err) {
          U.toast(err.message, 'error');
        }
      };
      body.querySelectorAll('[data-unblock]').forEach(b => {
        b.onclick = async () => {
          await window.SoukAPI.post(`/api/users/${b.dataset.unblock}/block`);
          U.toast('تم إلغاء الحظر', 'success');
          window.SoukViews.account(root, app, params);
        };
      });
    }
  }

  renderAccount();
};
