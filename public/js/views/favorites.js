window.SoukViews = window.SoukViews || {};

window.SoukViews.favorites = async function (root, app) {
  const U = window.SoukUtils;
  if (!app.user) {
    root.innerHTML = `
      <div class="container">
        <div class="auth-wrap card card-pad center">
          <h2>المفضلة</h2>
          <p class="muted small">سجّل دخولك لحفظ المنتجات التي تعجبك والعودة إليها في أي وقت.</p>
          <a href="#/account?next=${encodeURIComponent('#/favorites')}" class="btn btn-primary btn-block mt-2">تسجيل الدخول</a>
        </div>
      </div>
    `;
    return;
  }

  const data = await window.SoukAPI.get('/api/favorites');
  root.innerHTML = `
    <div class="container">
      <div class="section-header">
        <h1 class="section-title">المنتجات المفضلة (${data.listings.length})</h1>
        <a href="#/browse" class="section-link">تصفّح المزيد ←</a>
      </div>
      ${data.listings.length
        ? `<div class="listings-grid">${data.listings.map(U.renderListingCard).join('')}</div>`
        : `
          <div class="empty-state">
            <strong>قائمة المفضلة فارغة حالياً</strong>
            <p class="small muted">اضغط على أيقونة القلب على أي منتج يعجبك لحفظه هنا.</p>
            <a href="#/browse" class="btn btn-primary btn-sm">تصفّح السوق</a>
          </div>
        `}
    </div>
  `;
};
