window.SoukViews = window.SoukViews || {};

window.SoukViews.browse = async function (root, app, params) {
  const U = window.SoukUtils;
  const meta = app.meta || await app.refreshMeta();

  const state = {
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    subcategory: params.get('subcategory') || 'all',
    condition: params.get('condition') || 'all',
    region: params.get('region') || 'all',
    min_price: params.get('min_price') || '',
    max_price: params.get('max_price') || '',
    sort: params.get('sort') || 'newest',
    featured: params.get('featured') || ''
  };

  function getSubcatsFor(catSlug) {
    const c = meta.categories.find(x => x.slug === catSlug || String(x.id) === String(catSlug));
    return c ? c.subcategories : [];
  }

  root.innerHTML = `
    <div class="container">
      <div class="breadcrumb">
        <a href="#/">الرئيسية</a> / <span>تصفّح المنتجات</span>
      </div>
      <div class="browse-layout">
        <aside class="card filter-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:1.05rem;">فلاتر البحث</strong>
            <button type="button" class="btn btn-ghost btn-sm" id="clearFiltersBtn">مسح الكل</button>
          </div>
          <form id="browseFilterForm" style="display:flex;flex-direction:column;gap:12px;">
            <div class="field">
              <label for="fQuery">كلمة البحث</label>
              <input id="fQuery" type="search" value="${U.esc(state.q)}" placeholder="مثال: هاتف، معطف، كرسي" />
            </div>
            <div class="field">
              <label for="fCategory">القسم الرئيسي</label>
              <select id="fCategory">
                <option value="all">جميع الأقسام</option>
                ${meta.categories.map(c => `<option value="${U.esc(c.slug)}" ${state.category === c.slug ? 'selected' : ''}>${U.esc(c.name_ar)} (${c.active_count})</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="fSubcat">الفئة الفرعية</label>
              <select id="fSubcat"></select>
            </div>
            <div class="field">
              <label>السعر (دج)</label>
              <div class="price-pair">
                <input id="fMin" type="number" min="0" value="${U.esc(state.min_price)}" placeholder="من" />
                <input id="fMax" type="number" min="0" value="${U.esc(state.max_price)}" placeholder="إلى" />
              </div>
            </div>
            <div class="field">
              <label for="fCondition">حالة المنتج</label>
              <select id="fCondition">
                <option value="all" ${state.condition === 'all' ? 'selected' : ''}>كل الحالات</option>
                <option value="new" ${state.condition === 'new' ? 'selected' : ''}>جديد</option>
                <option value="good" ${state.condition === 'good' ? 'selected' : ''}>مستعمل بحالة جيدة</option>
                <option value="used" ${state.condition === 'used' ? 'selected' : ''}>مستعمل</option>
              </select>
            </div>
            <div class="field">
              <label for="fRegion">المنطقة</label>
              <select id="fRegion">
                <option value="all">كل مناطق عين الملح</option>
                ${meta.regions.map(r => `<option value="${U.esc(r.name)}" ${state.region === r.name ? 'selected' : ''}>${U.esc(r.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="fSort">الترتيب</label>
              <select id="fSort">
                <option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>الأحدث نشراً</option>
                <option value="price_asc" ${state.sort === 'price_asc' ? 'selected' : ''}>الأرخص أولاً</option>
                <option value="price_desc" ${state.sort === 'price_desc' ? 'selected' : ''}>الأعلى سعراً</option>
                <option value="most_viewed" ${state.sort === 'most_viewed' ? 'selected' : ''}>الأكثر مشاهدة</option>
              </select>
            </div>
            <button type="submit" class="btn btn-primary btn-block">تطبيق الفلاتر</button>
          </form>
        </aside>

        <div>
          <div class="section-header">
            <h1 class="section-title" id="browseHeading">نتائج البحث</h1>
            <span class="muted small" id="browseCount">جاري التحميل...</span>
          </div>
          <div id="browseSubcatChips" class="chip-row"></div>
          <div id="browseResults"></div>
        </div>
      </div>
    </div>
  `;

  function populateSubcats() {
    const subs = getSubcatsFor(state.category);
    const sel = document.getElementById('fSubcat');
    sel.innerHTML = '<option value="all">كل الفئات الفرعية</option>' +
      subs.map(s => `<option value="${U.esc(s.slug)}" ${state.subcategory === s.slug ? 'selected' : ''}>${U.esc(s.name_ar)}</option>`).join('');

    const chipsEl = document.getElementById('browseSubcatChips');
    if (subs.length) {
      chipsEl.innerHTML = `
        <button type="button" class="chip ${state.subcategory === 'all' ? 'active' : ''}" data-sub-chip="all">الكل</button>
        ${subs.map(s => `<button type="button" class="chip ${state.subcategory === s.slug ? 'active' : ''}" data-sub-chip="${U.esc(s.slug)}">${U.esc(s.name_ar)}</button>`).join('')}
      `;
      chipsEl.querySelectorAll('[data-sub-chip]').forEach(btn => {
        btn.onclick = () => {
          state.subcategory = btn.dataset.subChip;
          document.getElementById('fSubcat').value = state.subcategory;
          loadResults();
          populateSubcats();
        };
      });
    } else {
      chipsEl.innerHTML = '';
    }
  }

  async function loadResults() {
    const qs = new URLSearchParams();
    if (state.q) qs.set('q', state.q);
    if (state.category !== 'all') qs.set('category', state.category);
    if (state.subcategory !== 'all') qs.set('subcategory', state.subcategory);
    if (state.condition !== 'all') qs.set('condition', state.condition);
    if (state.region !== 'all') qs.set('region', state.region);
    if (state.min_price !== '') qs.set('min_price', state.min_price);
    if (state.max_price !== '') qs.set('max_price', state.max_price);
    if (state.sort) qs.set('sort', state.sort);
    if (state.featured === '1') qs.set('featured', '1');

    const catObj = meta.categories.find(c => c.slug === state.category);
    document.getElementById('browseHeading').textContent = state.featured === '1'
      ? 'المنتجات المميزة'
      : catObj ? `قسم ${catObj.name_ar}` : 'تصفّح جميع الإعلانات';

    const resultsEl = document.getElementById('browseResults');
    resultsEl.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';

    const data = await window.SoukAPI.get('/api/listings?' + qs.toString());
    document.getElementById('browseCount').textContent = `${data.total} نتيجة`;

    if (!data.listings.length) {
      resultsEl.innerHTML = `
        <div class="empty-state">
          <strong>لا توجد منتجات مطابقة لخيارات البحث</strong>
          <p class="small muted">جرّب توسيع نطاق السعر أو اختيار قسم آخر.</p>
          <a href="#/sell" class="btn btn-primary btn-sm">أضف إعلاناً في هذا القسم</a>
        </div>
      `;
      return;
    }
    resultsEl.innerHTML = `<div class="listings-grid">${data.listings.map(U.renderListingCard).join('')}</div>`;
  }

  document.getElementById('fCategory').addEventListener('change', e => {
    state.category = e.target.value;
    state.subcategory = 'all';
    populateSubcats();
  });

  document.getElementById('browseFilterForm').addEventListener('submit', e => {
    e.preventDefault();
    state.q = document.getElementById('fQuery').value.trim();
    state.category = document.getElementById('fCategory').value;
    state.subcategory = document.getElementById('fSubcat').value;
    state.min_price = document.getElementById('fMin').value;
    state.max_price = document.getElementById('fMax').value;
    state.condition = document.getElementById('fCondition').value;
    state.region = document.getElementById('fRegion').value;
    state.sort = document.getElementById('fSort').value;
    state.featured = '';
    populateSubcats();
    loadResults();
  });

  document.getElementById('clearFiltersBtn').addEventListener('click', () => {
    location.hash = '#/browse';
  });

  populateSubcats();
  await loadResults();
};
