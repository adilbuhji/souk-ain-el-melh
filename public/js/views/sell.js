window.SoukViews = window.SoukViews || {};

window.SoukViews.sell = async function (root, app, params) {
  const U = window.SoukUtils;
  if (!app.user) {
    root.innerHTML = `
      <div class="container">
        <div class="auth-wrap card card-pad center">
          <h2>سجّل دخولك لنشر إعلان جديد</h2>
          <p class="muted small">إنشاء الحساب مجاني ويسمح لك بالبيع والشراء والتواصل مع سكان عين الملح.</p>
          <a href="#/account?next=${encodeURIComponent('#/sell')}" class="btn btn-primary btn-block mt-2">تسجيل الدخول أو إنشاء حساب</a>
        </div>
      </div>
    `;
    return;
  }

  const meta = app.meta || await app.refreshMeta();
  const editId = params.get('edit');
  let editing = null;
  if (editId) {
    const res = await window.SoukAPI.get(`/api/listings/${encodeURIComponent(editId)}`);
    if (res.listing.seller.id !== app.user.id && app.user.role !== 'admin') {
      throw new Error('لا تملك صلاحية تعديل هذا الإعلان');
    }
    editing = res.listing;
  }

  let keptExisting = editing ? [...editing.images] : [];
  let newDataUrls = [];

  root.innerHTML = `
    <div class="container" style="max-width:760px;">
      <div class="breadcrumb">
        <a href="#/">الرئيسية</a> / <span>${editing ? 'تعديل الإعلان' : 'أضف إعلاناً للبيع'}</span>
      </div>
      <div class="card card-pad">
        <h1 style="margin:0 0 6px;font-size:1.35rem;font-weight:800;">${editing ? 'تعديل إعلانك' : 'أضف إعلاناً جديداً للبيع'}</h1>
        <p class="muted small mb-3">أضف صوراً واضحة وسعراً مناسباً بالدينار الجزائري ليصل إعلانك سريعاً للمشترين في عين الملح.</p>

        <form id="sellForm" class="form-grid">
          <div class="field form-full">
            <label>صور المنتج (حتى 8 صور)</label>
            <div class="upload-grid" id="uploadGrid"></div>
            <input type="file" id="sellFilesInput" accept="image/*" multiple class="hidden" />
          </div>

          <div class="field form-full">
            <label for="sTitle">عنوان المنتج *</label>
            <input id="sTitle" type="text" required maxlength="100" value="${U.esc(editing ? editing.title : '')}" placeholder="مثال: هاتف Samsung A54 بحالة ممتازة مع الشاحن" />
          </div>

          <div class="field">
            <label for="sCategory">القسم الرئيسي *</label>
            <select id="sCategory" required>
              ${meta.categories.map(c => `<option value="${c.id}" ${editing && editing.category_id === c.id ? 'selected' : ''}>${U.esc(c.name_ar)}</option>`).join('')}
            </select>
          </div>

          <div class="field">
            <label for="sSubcat">الفئة الفرعية</label>
            <select id="sSubcat"></select>
          </div>

          <div class="field">
            <label for="sPrice">السعر (دج – DZD) *</label>
            <input id="sPrice" type="number" min="0" required value="${editing ? editing.price_dzd : ''}" placeholder="مثال: 4500" />
          </div>

          <div class="field">
            <label for="sCondition">حالة المنتج *</label>
            <select id="sCondition" required>
              <option value="good" ${!editing || editing.condition === 'good' ? 'selected' : ''}>مستعمل بحالة جيدة</option>
              <option value="used" ${editing && editing.condition === 'used' ? 'selected' : ''}>مستعمل</option>
              <option value="new" ${editing && editing.condition === 'new' ? 'selected' : ''}>جديد</option>
            </select>
          </div>

          <div class="field form-full">
            <label for="sRegion">المنطقة في عين الملح *</label>
            <select id="sRegion" required>
              ${meta.regions.map(r => {
                const sel = editing ? editing.region === r.name : app.user.region === r.name;
                return `<option value="${U.esc(r.name)}" ${sel ? 'selected' : ''}>${U.esc(r.name)}</option>`;
              }).join('')}
            </select>
          </div>

          <div class="field form-full">
            <label for="sDesc">وصف المنتج بالتفصيل *</label>
            <textarea id="sDesc" required maxlength="2000" placeholder="اذكر الحالة الحقيقية، المقاس، الملحقات المتوفرة، سبب البيع، وهل السعر قابل للتفاوض...">${U.esc(editing ? editing.description : '')}</textarea>
          </div>

          <div class="field form-full">
            <label for="sExtra">تفاصيل إضافية (اختياري)</label>
            <input id="sExtra" type="text" maxlength="600" value="${U.esc(editing ? editing.extra_details : '')}" placeholder="مثال: المعاينة يومياً بعد الساعة 17:00 قرب وسط المدينة" />
          </div>

          ${editing ? `
            <div class="field form-full">
              <label for="sStatus">حالة الإعلان</label>
              <select id="sStatus">
                <option value="active" ${editing.status === 'active' ? 'selected' : ''}>متاح للبيع</option>
                <option value="reserved" ${editing.status === 'reserved' ? 'selected' : ''}>محجوز</option>
                <option value="sold" ${editing.status === 'sold' ? 'selected' : ''}>تم البيع</option>
              </select>
            </div>
          ` : ''}

          <div class="form-full" style="display:flex;gap:10px;margin-top:6px;">
            <button type="submit" class="btn btn-primary" id="sellSubmitBtn" style="flex:1;">
              ${editing ? 'حفظ التعديلات' : 'نشر الإعلان الآن'}
            </button>
            <a href="${editing ? '#/listing/' + editing.id : '#/'}" class="btn btn-secondary">إلغاء</a>
          </div>
        </form>
      </div>
    </div>
  `;

  function populateSubcats() {
    const catId = Number(document.getElementById('sCategory').value);
    const cat = meta.categories.find(c => c.id === catId);
    const el = document.getElementById('sSubcat');
    if (!cat || !cat.subcategories.length) {
      el.innerHTML = '<option value="">عام</option>';
      return;
    }
    el.innerHTML = cat.subcategories.map(s =>
      `<option value="${s.id}" ${editing && editing.subcategory_id === s.id ? 'selected' : ''}>${U.esc(s.name_ar)}</option>`
    ).join('');
  }

  function renderUploadGrid() {
    const total = keptExisting.length + newDataUrls.length;
    const html = [
      ...keptExisting.map((img, i) => `
        <div class="upload-preview">
          <img src="${U.esc(img.url)}" alt="" />
          <button type="button" class="upload-remove" data-rm-old="${i}" aria-label="حذف الصورة">×</button>
        </div>
      `),
      ...newDataUrls.map((url, i) => `
        <div class="upload-preview">
          <img src="${url}" alt="" />
          <button type="button" class="upload-remove" data-rm-new="${i}" aria-label="حذف الصورة">×</button>
        </div>
      `),
      total < 8 ? `
        <label for="sellFilesInput" class="upload-slot">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:24px;height:24px;"><path d="M12 5v14M5 12h14"/></svg>
          <span>إضافة صور</span>
        </label>
      ` : ''
    ].join('');
    const grid = document.getElementById('uploadGrid');
    grid.innerHTML = html;
    grid.querySelectorAll('[data-rm-old]').forEach(b => {
      b.onclick = () => { keptExisting.splice(Number(b.dataset.rmOld), 1); renderUploadGrid(); };
    });
    grid.querySelectorAll('[data-rm-new]').forEach(b => {
      b.onclick = () => { newDataUrls.splice(Number(b.dataset.rmNew), 1); renderUploadGrid(); };
    });
  }

  document.getElementById('sCategory').addEventListener('change', populateSubcats);
  document.getElementById('sellFilesInput').addEventListener('change', async e => {
    const files = Array.from(e.target.files || []);
    const remaining = 8 - (keptExisting.length + newDataUrls.length);
    for (const file of files.slice(0, remaining)) {
      try {
        const compressed = await U.compressImage(file, 1080, 0.8);
        newDataUrls.push(compressed);
      } catch (err) {
        U.toast(err.message, 'error');
      }
    }
    e.target.value = '';
    renderUploadGrid();
  });

  document.getElementById('sellForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('sellSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'جاري الحفظ...';
    try {
      const payload = {
        title: document.getElementById('sTitle').value.trim(),
        category_id: Number(document.getElementById('sCategory').value),
        subcategory_id: document.getElementById('sSubcat').value ? Number(document.getElementById('sSubcat').value) : null,
        price_dzd: Number(document.getElementById('sPrice').value),
        condition: document.getElementById('sCondition').value,
        region: document.getElementById('sRegion').value,
        description: document.getElementById('sDesc').value.trim(),
        extra_details: document.getElementById('sExtra').value.trim()
      };

      if (editing) {
        payload.status = document.getElementById('sStatus').value;
        payload.keep_image_ids = keptExisting.map(i => i.id);
        payload.new_images = newDataUrls;
        const r = await window.SoukAPI.patch(`/api/listings/${editing.id}`, payload);
        U.toast('تم تحديث إعلانك بنجاح', 'success');
        location.hash = `#/listing/${r.listing.id}`;
      } else {
        payload.images = newDataUrls;
        const r = await window.SoukAPI.post('/api/listings', payload);
        U.toast('تم نشر إعلانك في سوق عين الملح بنجاح!', 'success');
        location.hash = `#/listing/${r.listing.id}`;
      }
    } catch (err) {
      U.toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = editing ? 'حفظ التعديلات' : 'نشر الإعلان الآن';
    }
  });

  populateSubcats();
  renderUploadGrid();
};
