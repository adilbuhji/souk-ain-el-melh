window.SoukViews = window.SoukViews || {};

window.SoukViews.listing = async function (root, app, listingId) {
  const U = window.SoukUtils;
  const data = await window.SoukAPI.get(`/api/listings/${encodeURIComponent(listingId)}`);
  const item = data.listing;
  const isOwner = app.user && app.user.id === item.seller.id;
  const images = item.images || [];
  let activeImg = 0;

  function renderGallery() {
    if (!images.length) {
      return `
        <div class="gallery-main">
          <div class="thumb-placeholder">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" style="width:52px;height:52px;"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
            <span>لا توجد صور لهذا الإعلان</span>
          </div>
        </div>
      `;
    }
    return `
      <div class="gallery-main">
        <img id="galleryMainImg" src="${U.esc(images[activeImg].url)}" alt="${U.esc(item.title)}" />
        ${images.length > 1 ? `
          <button type="button" class="gallery-nav-btn gallery-prev" id="galPrev" aria-label="الصورة السابقة">‹</button>
          <button type="button" class="gallery-nav-btn gallery-next" id="galNext" aria-label="الصورة التالية">›</button>
        ` : ''}
      </div>
      ${images.length > 1 ? `
        <div class="gallery-thumbs">
          ${images.map((im, i) => `
            <button type="button" class="gallery-thumb ${i === activeImg ? 'active' : ''}" data-gal-idx="${i}">
              <img src="${U.esc(im.url)}" alt="" />
            </button>
          `).join('')}
        </div>
      ` : ''}
    `;
  }

  const condClass = item.condition === 'new' ? 'pill-new' : item.condition === 'good' ? 'pill-good' : 'pill-used';
  const statusPill = item.status === 'reserved'
    ? '<span class="pill pill-reserved">محجوز</span>'
    : item.status === 'sold'
      ? '<span class="pill pill-sold">تم البيع</span>'
      : '<span class="pill pill-primary">متاح</span>';

  root.innerHTML = `
    <div class="container">
      <div class="breadcrumb">
        <a href="#/">الرئيسية</a> /
        <a href="#/browse?category=${U.esc(item.category_slug)}">${U.esc(item.category_name)}</a>
        ${item.subcategory_name ? `/ <span>${U.esc(item.subcategory_name)}</span>` : ''}
      </div>

      <div class="detail-grid">
        <div>
          <div id="galleryContainer">${renderGallery()}</div>

          <div class="card card-pad mt-3">
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
              ${item.is_featured ? '<span class="pill pill-featured">إعلان مميز</span>' : ''}
              ${statusPill}
              <span class="pill ${condClass}">${U.esc(U.conditionLabel(item.condition))}</span>
              <span class="pill pill-primary">${U.esc(item.category_name)}${item.subcategory_name ? ' · ' + U.esc(item.subcategory_name) : ''}</span>
            </div>
            <h1 style="margin:0 0 10px;font-size:1.35rem;font-weight:800;">${U.esc(item.title)}</h1>
            <div class="small muted" style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:16px;">
              <span>📍 ${U.esc(item.region)}</span>
              <span>🕒 ${U.esc(U.formatDate(item.created_at))}</span>
              <span>👁 ${item.views_count} مشاهدة</span>
            </div>
            <h3 style="margin:0 0 8px;font-size:1rem;">وصف المنتج</h3>
            <p style="margin:0;white-space:pre-line;line-height:1.8;">${U.esc(item.description)}</p>
            ${item.extra_details ? `
              <h3 style="margin:18px 0 8px;font-size:1rem;">تفاصيل إضافية</h3>
              <p class="muted" style="margin:0;white-space:pre-line;">${U.esc(item.extra_details)}</p>
            ` : ''}
          </div>
        </div>

        <aside class="detail-sidebar">
          <div class="card card-pad">
            <div class="detail-price">${U.esc(U.formatDzd(item.price_dzd))}</div>
            <p class="small muted mt-1">${U.esc(item.region)}، ولاية المسيلة</p>

            <div class="detail-actions mt-2">
              ${isOwner ? `
                <a href="#/sell?edit=${U.esc(item.id)}" class="btn btn-primary btn-block">تعديل الإعلان</a>
                <div class="price-pair">
                  <button type="button" class="btn btn-secondary btn-sm" id="ownerMarkReserved">${item.status === 'reserved' ? 'إرجاع كمتاح' : 'تحديد كمحجوز'}</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="ownerMarkSold">${item.status === 'sold' ? 'إرجاع كمتاح' : 'تم البيع'}</button>
                </div>
                <button type="button" class="btn btn-danger btn-sm btn-block" id="ownerDeleteBtn">حذف الإعلان</button>
              ` : `
                <button type="button" class="btn btn-primary btn-block" id="contactSellerBtn" ${item.status === 'sold' ? 'disabled' : ''}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                  <span>راسل البائع</span>
                </button>
                ${item.seller.show_phone && item.seller.phone ? `
                  <a href="tel:${U.esc(item.seller.phone)}" class="btn btn-outline btn-block">اتصال: ${U.esc(item.seller.phone)}</a>
                ` : ''}
                ${data.can_rate ? `<button type="button" class="btn btn-gold btn-sm btn-block" id="rateSellerBtn">قيّم البائع بعد الشراء</button>` : ''}
              `}

              <div class="detail-actions-row">
                <button type="button" class="btn btn-secondary btn-sm" id="detailFavBtn">
                  ${item.is_favorite ? '♥ محفوظ' : '♡ حفظ'}
                </button>
                <button type="button" class="btn btn-secondary btn-sm" id="detailShareBtn">مشاركة</button>
                <button type="button" class="btn btn-secondary btn-sm" id="detailReportBtn">تبليغ</button>
              </div>
            </div>
          </div>

          <div class="card card-pad">
            <div class="small muted mb-2">معلومات البائع</div>
            <a href="#/seller/${U.esc(item.seller.id)}" class="seller-box">
              ${U.avatarHtml(item.seller, 'avatar-md')}
              <div style="flex:1;min-width:0;">
                <div class="bold">${U.esc(item.seller.name)}</div>
                <div class="xsmall muted">عضو منذ ${U.esc(U.formatDate(item.seller.created_at))}</div>
                <div class="xsmall mt-1">
                  ${item.seller.avg_rating ? `${U.renderStars(item.seller.avg_rating)} (${item.seller.avg_rating})` : '<span class="muted">لا توجد تقييمات بعد</span>'}
                  · <span>${item.seller.sold_count || 0} عملية بيع</span>
                </div>
              </div>
            </a>
            <a href="#/seller/${U.esc(item.seller.id)}" class="btn btn-ghost btn-sm btn-block mt-2">عرض كل إعلانات البائع ←</a>
          </div>

          <div class="alert alert-info xsmall" style="margin:0;">
            <strong>نصيحة أمان:</strong> افحص المنتج جيداً قبل الدفع، والتقِ بالبائع في مكان عام ومعروف داخل عين الملح، ولا ترسل أي مبلغ مسبقاً قبل المعاينة.
          </div>
        </aside>
      </div>

      ${data.related.length ? `
        <section class="mt-3">
          <div class="section-header">
            <h2 class="section-title">إعلانات مشابهة</h2>
          </div>
          <div class="listings-grid">${data.related.map(U.renderListingCard).join('')}</div>
        </section>
      ` : ''}
    </div>
  `;

  function bindGallery() {
    const prev = document.getElementById('galPrev');
    const next = document.getElementById('galNext');
    if (prev) prev.onclick = () => { activeImg = (activeImg - 1 + images.length) % images.length; updateGal(); };
    if (next) next.onclick = () => { activeImg = (activeImg + 1) % images.length; updateGal(); };
    document.querySelectorAll('[data-gal-idx]').forEach(b => {
      b.onclick = () => { activeImg = Number(b.dataset.galIdx); updateGal(); };
    });
  }
  function updateGal() {
    document.getElementById('galleryContainer').innerHTML = renderGallery();
    bindGallery();
  }
  bindGallery();

  // Contact seller -> open private chat
  const contactBtn = document.getElementById('contactSellerBtn');
  if (contactBtn) {
    contactBtn.onclick = async () => {
      if (!app.user) {
        U.toast('يرجى تسجيل الدخول أولاً لمراسلة البائع', 'error');
        location.hash = `#/account?next=${encodeURIComponent('#/listing/' + item.id)}`;
        return;
      }
      try {
        const res = await window.SoukAPI.post('/api/conversations', { listing_id: item.id });
        location.hash = `#/chat/${res.conversation.id}`;
      } catch (err) {
        U.toast(err.message, 'error');
      }
    };
  }

  // Favorite toggle
  document.getElementById('detailFavBtn').onclick = async () => {
    if (!app.user) {
      U.toast('يرجى تسجيل الدخول لحفظ المفضلة', 'error');
      location.hash = '#/account';
      return;
    }
    try {
      const r = await window.SoukAPI.post(`/api/listings/${encodeURIComponent(item.id)}/favorite`);
      item.is_favorite = r.is_favorite;
      document.getElementById('detailFavBtn').textContent = r.is_favorite ? '♥ محفوظ' : '♡ حفظ';
      U.toast(r.is_favorite ? 'تمت الإضافة إلى المفضلة' : 'تمت الإزالة من المفضلة', 'success');
    } catch (err) {
      U.toast(err.message, 'error');
    }
  };

  // Share
  document.getElementById('detailShareBtn').onclick = async () => {
    const shareUrl = `${location.origin}/#/listing/${item.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: item.title, text: `${item.title} - ${U.formatDzd(item.price_dzd)}`, url: shareUrl });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      U.toast('تم نسخ رابط الإعلان للمشاركة', 'success');
    } catch {
      U.openModal('مشاركة الإعلان', `<div class="field"><label>انسخ الرابط التالي:</label><input type="text" readonly value="${U.esc(shareUrl)}" /></div>`);
    }
  };

  // Report listing
  document.getElementById('detailReportBtn').onclick = () => {
    if (!app.user) {
      U.toast('يرجى تسجيل الدخول للتبليغ عن إعلان', 'error');
      location.hash = '#/account';
      return;
    }
    U.openModal('التبليغ عن إعلان مخالف', `
      <form id="reportForm" style="display:flex;flex-direction:column;gap:12px;">
        <div class="field">
          <label for="repReason">سبب البلاغ</label>
          <select id="repReason" required>
            <option value="احتيال أو نصب">احتيال أو نصب</option>
            <option value="محتوى غير لائق">محتوى غير لائق</option>
            <option value="منتج ممنوع أو مخالف">منتج ممنوع أو مخالف</option>
            <option value="سعر أو معلومات مضللة">سعر أو معلومات مضللة</option>
            <option value="رسائل مزعجة (سبام)">رسائل مزعجة (سبام)</option>
            <option value="سبب آخر">سبب آخر</option>
          </select>
        </div>
        <div class="field">
          <label for="repDetails">تفاصيل إضافية (اختياري)</label>
          <textarea id="repDetails" placeholder="اشرح المشكلة لمراجعتها من قِبل الإدارة..."></textarea>
        </div>
        <button type="submit" class="btn btn-danger btn-block">إرسال البلاغ</button>
      </form>
    `, close => {
      document.getElementById('reportForm').onsubmit = async e => {
        e.preventDefault();
        try {
          await window.SoukAPI.post('/api/reports', {
            target_type: 'listing',
            target_id: item.id,
            reason: document.getElementById('repReason').value,
            details: document.getElementById('repDetails').value.trim()
          });
          close();
          U.toast('تم إرسال البلاغ لإدارة السوق بنجاح', 'success');
        } catch (err) {
          U.toast(err.message, 'error');
        }
      };
    });
  };

  // Post-sale rating
  const rateBtn = document.getElementById('rateSellerBtn');
  if (rateBtn) {
    rateBtn.onclick = () => {
      U.openModal('تقييم البائع', `
        <form id="rateForm" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label for="rateScore">التقييم</label>
            <select id="rateScore">
              <option value="5">★★★★★ ممتاز (5/5)</option>
              <option value="4">★★★★ جيد جداً (4/5)</option>
              <option value="3">★★★ مقبول (3/5)</option>
              <option value="2">★★ ضعيف (2/5)</option>
              <option value="1">★ سيئ (1/5)</option>
            </select>
          </div>
          <div class="field">
            <label for="rateComment">تعليقك (اختياري)</label>
            <textarea id="rateComment" placeholder="كيف كانت تجربتك مع البائع؟"></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-block">حفظ التقييم</button>
        </form>
      `, close => {
        document.getElementById('rateForm').onsubmit = async e => {
          e.preventDefault();
          try {
            await window.SoukAPI.post('/api/ratings', {
              listing_id: item.id,
              score: Number(document.getElementById('rateScore').value),
              comment: document.getElementById('rateComment').value.trim()
            });
            close();
            U.toast('شكراً لك! تم تسجيل تقييمك', 'success');
            window.SoukViews.listing(root, app, listingId);
          } catch (err) {
            U.toast(err.message, 'error');
          }
        };
      });
    };
  }

  // Owner controls
  if (isOwner) {
    document.getElementById('ownerMarkReserved').onclick = async () => {
      const next = item.status === 'reserved' ? 'active' : 'reserved';
      await window.SoukAPI.patch(`/api/listings/${item.id}`, { status: next });
      U.toast('تم تحديث حالة الإعلان', 'success');
      window.SoukViews.listing(root, app, listingId);
    };
    document.getElementById('ownerMarkSold').onclick = async () => {
      const next = item.status === 'sold' ? 'active' : 'sold';
      await window.SoukAPI.patch(`/api/listings/${item.id}`, { status: next });
      U.toast('تم تحديث حالة الإعلان', 'success');
      window.SoukViews.listing(root, app, listingId);
    };
    document.getElementById('ownerDeleteBtn').onclick = async () => {
      if (!confirm('هل أنت متأكد من حذف هذا الإعلان نهائياً؟')) return;
      await window.SoukAPI.del(`/api/listings/${item.id}`);
      U.toast('تم حذف الإعلان', 'success');
      location.hash = '#/account';
    };
  }
};
