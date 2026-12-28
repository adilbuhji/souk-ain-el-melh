window.SoukViews = window.SoukViews || {};

window.SoukViews.home = async function (root, app) {
  const U = window.SoukUtils;
  const selectedRegion = app.selectedRegion || 'all';
  const qs = selectedRegion !== 'all' ? `?region=${encodeURIComponent(selectedRegion)}` : '';

  const [meta, home] = await Promise.all([
    app.refreshMeta(),
    window.SoukAPI.get('/api/listings/home' + qs)
  ]);

  const regionOpts = [
    '<option value="all">كل أحياء عين الملح</option>',
    ...meta.regions.map(r =>
      `<option value="${U.esc(r.name)}" ${selectedRegion === r.name ? 'selected' : ''}>${U.esc(r.name)}</option>`
    )
  ].join('');

  const featuredSection = home.featured.length
    ? `
      <section class="mb-3">
        <div class="section-header">
          <h2 class="section-title">⭐ المنتجات المميزة</h2>
          <a href="#/browse?featured=1" class="section-link">عرض الكل ←</a>
        </div>
        <div class="listings-grid">${home.featured.map(U.renderListingCard).join('')}</div>
      </section>
    ` : '';

  const mostViewedSection = home.most_viewed.length
    ? `
      <section class="mb-3">
        <div class="section-header">
          <h2 class="section-title">الأكثر مشاهدة في عين الملح</h2>
          <a href="#/browse?sort=most_viewed" class="section-link">عرض الكل ←</a>
        </div>
        <div class="listings-grid">${home.most_viewed.map(U.renderListingCard).join('')}</div>
      </section>
    ` : '';

  const latestSection = home.latest.length
    ? `<div class="listings-grid">${home.latest.map(U.renderListingCard).join('')}</div>`
    : `
      <div class="empty-state">
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/></svg>
        <strong>لا توجد إعلانات منشورة حالياً في هذا النطاق</strong>
        <p class="small muted">كن أول من ينشر غرضاً مستعملاً للبيع في بلدية عين الملح.</p>
        <a href="#/sell" class="btn btn-primary btn-sm">أضف إعلاناً الآن</a>
      </div>
    `;

  root.innerHTML = `
    <div class="container">
      <section class="hero">
        <div>
          <div class="hero-location">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            عين الملح، ولاية المسيلة · الجزائر
          </div>
          <h1>بيع وشراء الأغراض المستعملة في عين الملح بكل سهولة وأمان</h1>
          <p>تصفّح إعلانات جيرانك وأهل بلديتك، ابحث حسب القسم أو السعر، وتواصل مباشرة مع البائع عبر محادثة خاصة داخل التطبيق.</p>
          <form class="hero-search-row" id="heroSearchForm">
            <input type="search" id="heroSearchInput" placeholder="عن ماذا تبحث اليوم؟" />
            <select id="heroRegionSelect" aria-label="تحديد المنطقة">${regionOpts}</select>
            <button type="submit" class="btn btn-gold">ابحث</button>
          </form>
        </div>
        <div class="hero-cta-box">
          <div class="hero-stats">
            <div class="hero-stat">
              <strong>${meta.stats.active_listings}</strong>
              <span>إعلان نشط</span>
            </div>
            <div class="hero-stat">
              <strong>${meta.stats.sold_listings}</strong>
              <span>تم بيعه</span>
            </div>
            <div class="hero-stat">
              <strong>${meta.stats.users_count}</strong>
              <span>مستخدم</span>
            </div>
          </div>
          <a href="#/sell" class="btn btn-gold btn-block">أضف إعلاناً مجاناً</a>
          <a href="#/browse" class="btn btn-secondary btn-block">تصفّح جميع المنتجات</a>
        </div>
      </section>

      <section class="mb-3">
        <div class="section-header">
          <h2 class="section-title">الأقسام الرئيسية</h2>
          <a href="#/browse" class="section-link">كل المنتجات ←</a>
        </div>
        <div class="cats-grid">
          ${meta.categories.map(c => `
            <a href="#/browse?category=${U.esc(c.slug)}" class="cat-card">
              <div class="cat-icon">${U.categoryIcon(c.icon)}</div>
              <div class="cat-name">${U.esc(c.name_ar)}</div>
              <div class="cat-count">${c.active_count} إعلان</div>
            </a>
          `).join('')}
        </div>
      </section>

      <section class="mb-3">
        <div class="section-header">
          <h2 class="section-title">تصفّح حسب السعر</h2>
        </div>
        <div class="chip-row">
          <a href="#/browse?max_price=2000" class="chip">أقل من 2,000 دج</a>
          <a href="#/browse?min_price=2000&max_price=5000" class="chip">2,000 – 5,000 دج</a>
          <a href="#/browse?min_price=5000&max_price=15000" class="chip">5,000 – 15,000 دج</a>
          <a href="#/browse?min_price=15000&max_price=50000" class="chip">15,000 – 50,000 دج</a>
          <a href="#/browse?min_price=50000" class="chip">أكثر من 50,000 دج</a>
          <a href="#/browse?condition=new" class="chip">حالة جديدة</a>
          <a href="#/browse?sort=price_asc" class="chip">الأرخص أولاً</a>
        </div>
      </section>

      ${featuredSection}
      ${mostViewedSection}

      <section class="mb-3">
        <div class="section-header">
          <h2 class="section-title">أحدث الإعلانات المنشورة</h2>
          <a href="#/browse?sort=newest" class="section-link">عرض الكل ←</a>
        </div>
        ${latestSection}
      </section>
    </div>
  `;

  document.getElementById('heroRegionSelect').addEventListener('change', e => {
    app.selectedRegion = e.target.value;
    window.SoukViews.home(root, app);
  });

  document.getElementById('heroSearchForm').addEventListener('submit', e => {
    e.preventDefault();
    const q = document.getElementById('heroSearchInput').value.trim();
    const r = document.getElementById('heroRegionSelect').value;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (r && r !== 'all') params.set('region', r);
    location.hash = '#/browse' + (params.toString() ? '?' + params.toString() : '');
  });
};
