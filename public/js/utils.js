// Shared UI helpers for Souk Ain El Melh
window.SoukUtils = (function () {
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDzd(amount) {
    const n = Number(amount || 0);
    if (n === 0) return 'مجاني';
    return n.toLocaleString('ar-DZ') + ' دج';
  }

  function parseSqliteDate(str) {
    if (!str) return new Date();
    if (str.includes('T')) return new Date(str);
    return new Date(str.replace(' ', 'T') + 'Z');
  }

  function formatRelative(str) {
    const d = parseSqliteDate(str);
    const diffMin = Math.max(1, Math.floor((Date.now() - d.getTime()) / 60000));
    if (diffMin < 60) return `منذ ${diffMin} دقيقة`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `منذ ${diffHr} ساعة`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `منذ ${diffDay} يوم`;
    return d.toLocaleDateString('ar-DZ', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function formatDate(str) {
    return parseSqliteDate(str).toLocaleDateString('ar-DZ', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function formatTime(str) {
    return parseSqliteDate(str).toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' });
  }

  function conditionLabel(cond) {
    if (cond === 'new') return 'جديد';
    if (cond === 'good') return 'مستعمل بحالة جيدة';
    return 'مستعمل';
  }

  function statusLabel(st) {
    if (st === 'active') return 'متاح';
    if (st === 'reserved') return 'محجوز';
    if (st === 'sold') return 'تم البيع';
    return 'محذوف';
  }

  function categoryIcon(name) {
    const icons = {
      women: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="7" r="4"/><path d="M9 21v-2l-2-5h10l-2 5v2"/></svg>',
      men: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/></svg>',
      kids: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="10" r="5"/><path d="M10 9.5h.01M14 9.5h.01M9.5 12.5a3 3 0 0 0 5 0M8 20a4 4 0 0 1 8 0"/></svg>',
      home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-6h6v6"/></svg>',
      electronics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="6" y="2" width="12" height="20" rx="2"/><circle cx="12" cy="18" r="1"/></svg>',
      vehicles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M5 17H3v-5l2-5h14l2 5v5h-2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M9 17h6"/></svg>',
      sports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="m12 3 3 5-3 4-3-4zM3 12l5-2 4 2-4 3zM21 12l-5-2-4 2 4 3z"/></svg>',
      books: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
      tools: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
      misc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>'
    };
    return icons[name] || icons.misc;
  }

  function avatarHtml(user, sizeClass = 'avatar-sm') {
    if (user && user.avatar_url) {
      return `<span class="${sizeClass}"><img src="${esc(user.avatar_url)}" alt="${esc(user.name || '')}" /></span>`;
    }
    const ch = user && user.name ? user.name.trim().charAt(0) : '؟';
    return `<span class="${sizeClass}">${esc(ch)}</span>`;
  }

  function toast(message, type = 'default') {
    const root = document.getElementById('toastRoot');
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' error' : type === 'success' ? ' success' : '');
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function openModal(title, bodyHtml, onMount) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = `
      <div class="modal-overlay" id="activeModalOverlay">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3>${esc(title)}</h3>
            <button type="button" class="icon-btn" id="activeModalClose" aria-label="إغلاق">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>
          <div id="activeModalBody">${bodyHtml}</div>
        </div>
      </div>
    `;
    root.classList.remove('hidden');
    const close = () => {
      root.classList.add('hidden');
      root.innerHTML = '';
    };
    document.getElementById('activeModalClose').onclick = close;
    document.getElementById('activeModalOverlay').onclick = e => {
      if (e.target.id === 'activeModalOverlay') close();
    };
    if (onMount) onMount(close);
    return close;
  }

  // Client-side image compression before upload (faster on Algerian 4G & keeps uploads crisp)
  function compressImage(file, maxWidth = 1080, quality = 0.82) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        return reject(new Error('يرجى اختيار ملف صورة صالح'));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة'));
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderListingCard(item) {
    const cover = item.images && item.images.length ? item.images[0].url : null;
    const statusBadge = item.status === 'reserved'
      ? '<span class="pill pill-reserved">محجوز</span>'
      : item.status === 'sold'
        ? '<span class="pill pill-sold">تم البيع</span>'
        : '';
    const featuredBadge = item.is_featured && item.status === 'active'
      ? '<span class="pill pill-featured">مميز</span>'
      : '';
    const condClass = item.condition === 'new' ? 'pill-new' : item.condition === 'good' ? 'pill-good' : 'pill-used';
    const shortRegion = (item.region || '').replace('عين الملح - ', '');

    return `
      <article class="listing-card">
        <a href="#/listing/${esc(item.id)}" class="listing-thumb">
          ${cover
            ? `<img src="${esc(cover)}" alt="${esc(item.title)}" loading="lazy" />`
            : `<div class="thumb-placeholder">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
                <span>بدون صورة</span>
               </div>`
          }
          <div class="card-badges">
            ${featuredBadge}
            ${statusBadge}
            <span class="pill ${condClass}">${esc(conditionLabel(item.condition))}</span>
          </div>
        </a>
        <button type="button" class="fav-btn ${item.is_favorite ? 'active' : ''}" data-fav-toggle="${esc(item.id)}" aria-label="حفظ في المفضلة">
          <svg viewBox="0 0 24 24" fill="${item.is_favorite ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
        </button>
        <a href="#/listing/${esc(item.id)}" class="listing-body">
          <div class="listing-price">${esc(formatDzd(item.price_dzd))}</div>
          <div class="listing-title">${esc(item.title)}</div>
          <div class="listing-meta">
            <span>📍 ${esc(shortRegion)}</span>
            <span>${esc(formatRelative(item.created_at))}</span>
          </div>
        </a>
      </article>
    `;
  }

  function renderStars(avg) {
    const score = Math.round(Number(avg || 0));
    let out = '';
    for (let i = 1; i <= 5; i++) out += i <= score ? '★' : '☆';
    return `<span class="stars" aria-label="التقييم ${esc(avg)} من 5">${out}</span>`;
  }

  return {
    esc,
    formatDzd,
    formatRelative,
    formatDate,
    formatTime,
    conditionLabel,
    statusLabel,
    categoryIcon,
    avatarHtml,
    toast,
    openModal,
    compressImage,
    renderListingCard,
    renderStars
  };
})();
