window.SoukViews = window.SoukViews || {};

window.SoukViews.seller = async function (root, app, sellerId) {
  const U = window.SoukUtils;
  const data = await window.SoukAPI.get(`/api/users/${encodeURIComponent(sellerId)}`);
  const s = data.seller;
  const isMe = app.user && app.user.id === s.id;

  root.innerHTML = `
    <div class="container">
      <div class="breadcrumb">
        <a href="#/">الرئيسية</a> / <span>ملف البائع</span>
      </div>
      <div class="card card-pad mb-3" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${U.avatarHtml(s, 'avatar-lg')}
          <div>
            <h1 style="margin:0;font-size:1.35rem;font-weight:800;">${U.esc(s.name)}</h1>
            <div class="small muted">📍 ${U.esc(s.region)} · عضو منذ ${U.esc(U.formatDate(s.created_at))}</div>
            ${s.bio ? `<p class="small mt-1" style="margin:6px 0 0;">${U.esc(s.bio)}</p>` : ''}
            <div class="small mt-1" style="display:flex;flex-wrap:wrap;gap:12px;">
              <span>${s.avg_rating ? `${U.renderStars(s.avg_rating)} <strong>${s.avg_rating}</strong> (${s.ratings_count} تقييم)` : 'لا توجد تقييمات بعد'}</span>
              <span>· <strong>${s.active_count}</strong> إعلان نشط</span>
              <span>· <strong>${s.sold_count}</strong> منتج تم بيعه</span>
            </div>
          </div>
        </div>
        ${!isMe && app.user ? `
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" id="sellerBlockBtn">${data.is_blocked ? 'إلغاء الحظر' : 'حظر المستخدم'}</button>
            <button type="button" class="btn btn-danger btn-sm" id="sellerReportBtn">تبليغ</button>
          </div>
        ` : ''}
      </div>

      <section class="mb-3">
        <h2 class="section-title mb-2">إعلانات ${U.esc(s.name)} (${data.listings.length})</h2>
        ${data.listings.length
          ? `<div class="listings-grid">${data.listings.map(U.renderListingCard).join('')}</div>`
          : '<div class="empty-state">لا توجد إعلانات لهذا المستخدم حالياً.</div>'}
      </section>

      <section>
        <h2 class="section-title mb-2">تقييمات المشترين (${data.ratings.length})</h2>
        ${data.ratings.length ? `
          <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px;">
            ${data.ratings.map(r => `
              <div style="border-bottom:1px solid var(--surface-alt);padding-bottom:12px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <div style="display:flex;align-items:center;gap:8px;">
                    ${U.avatarHtml({ name: r.buyer_name, avatar_url: r.buyer_avatar }, 'avatar-xs')}
                    <strong class="small">${U.esc(r.buyer_name)}</strong>
                    ${U.renderStars(r.score)}
                  </div>
                  <span class="xsmall muted">${U.esc(U.formatDate(r.created_at))}</span>
                </div>
                <div class="xsmall muted mt-1">بخصوص: ${U.esc(r.listing_title)}</div>
                ${r.comment ? `<p class="small" style="margin:6px 0 0;">${U.esc(r.comment)}</p>` : ''}
              </div>
            `).join('')}
          </div>
        ` : '<div class="card card-pad muted small">لم يحصل هذا البائع على تقييمات بعد. يتم تقييم البائع فقط بعد إتمام البيع لمنع التقييمات الوهمية.</div>'}
      </section>
    </div>
  `;

  const blkBtn = document.getElementById('sellerBlockBtn');
  if (blkBtn) {
    blkBtn.onclick = async () => {
      const r = await window.SoukAPI.post(`/api/users/${encodeURIComponent(s.id)}/block`);
      U.toast(r.blocked ? 'تم حظر المستخدم' : 'تم إلغاء الحظر', 'success');
      window.SoukViews.seller(root, app, sellerId);
    };
  }
  const repBtn = document.getElementById('sellerReportBtn');
  if (repBtn) {
    repBtn.onclick = () => {
      U.openModal('التبليغ عن حساب', `
        <form id="sRepForm" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label for="srReason">سبب البلاغ</label>
            <select id="srReason">
              <option value="احتيال أو نصب">احتيال أو نصب</option>
              <option value="محتوى غير لائق">محتوى غير لائق</option>
              <option value="رسائل مزعجة (سبام)">رسائل مزعجة (سبام)</option>
              <option value="سبب آخر">سبب آخر</option>
            </select>
          </div>
          <div class="field"><label for="srDetails">التفاصيل</label><textarea id="srDetails"></textarea></div>
          <button type="submit" class="btn btn-danger btn-block">إرسال البلاغ</button>
        </form>
      `, close => {
        document.getElementById('sRepForm').onsubmit = async e => {
          e.preventDefault();
          await window.SoukAPI.post('/api/reports', {
            target_type: 'user',
            target_id: s.id,
            reason: document.getElementById('srReason').value,
            details: document.getElementById('srDetails').value.trim()
          });
          close();
          U.toast('تم إرسال البلاغ للإدارة', 'success');
        };
      });
    };
  }
};
