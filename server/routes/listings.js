const { getDb, uid } = require('../db');
const config = require('../config');
const { getAuthUser, requireAuth, sanitizeUser } = require('../auth');
const {
  cleanText, isValidPrice, VALID_CONDITIONS, httpError
} = require('../validation');
const { saveDataUrlImage, deleteLocalUpload } = require('../uploads');
const { checkRateLimit } = require('../ratelimit');

function hydrateListings(rows, viewerId = null) {
  if (!rows.length) return [];
  const db = getDb();
  const ids = rows.map(r => r.id);
  const placeholders = ids.map(() => '?').join(',');

  const imgs = db.prepare(`
    SELECT listing_id, id, url, sort_order
    FROM listing_images
    WHERE listing_id IN (${placeholders})
    ORDER BY sort_order ASC, id ASC
  `).all(...ids);

  const imgMap = new Map();
  for (const img of imgs) {
    if (!imgMap.has(img.listing_id)) imgMap.set(img.listing_id, []);
    imgMap.get(img.listing_id).push({ id: img.id, url: img.url, sort_order: img.sort_order });
  }

  let favSet = new Set();
  if (viewerId) {
    const favs = db.prepare(`
      SELECT listing_id FROM favorites WHERE user_id = ? AND listing_id IN (${placeholders})
    `).all(viewerId, ...ids);
    favSet = new Set(favs.map(f => f.listing_id));
  }

  return rows.map(r => ({
    id: r.id,
    title: r.title,
    description: r.description,
    price_dzd: r.price_dzd,
    condition: r.condition,
    region: r.region,
    extra_details: r.extra_details || '',
    status: r.status,
    listing_type: r.listing_type || 'sale',
    is_featured: Boolean(r.is_featured),
    views_count: r.views_count,
    created_at: r.created_at,
    updated_at: r.updated_at,
    category_id: r.category_id,
    category_name: r.category_name,
    category_slug: r.category_slug,
    subcategory_id: r.subcategory_id,
    subcategory_name: r.subcategory_name || null,
    images: imgMap.get(r.id) || [],
    is_favorite: favSet.has(r.id),
    seller: {
      id: r.seller_id,
      name: r.seller_name,
      avatar_url: r.seller_avatar || null,
      region: r.seller_region,
      created_at: r.seller_created_at,
      show_phone: Boolean(r.seller_show_phone),
      phone: r.seller_show_phone && r.seller_phone ? r.seller_phone : null
    }
  }));
}

const BASE_SELECT = `
  SELECT l.*,
    c.name_ar as category_name, c.slug as category_slug,
    sc.name_ar as subcategory_name,
    u.id as seller_id, u.name as seller_name, u.avatar_url as seller_avatar,
    u.region as seller_region, u.created_at as seller_created_at,
    u.show_phone as seller_show_phone, u.phone as seller_phone
  FROM listings l
  JOIN categories c ON c.id = l.category_id
  LEFT JOIN subcategories sc ON sc.id = l.subcategory_id
  JOIN users u ON u.id = l.user_id
`;

async function handleListingsRoutes(ctx) {
  const { method, pathname, req, query, body } = ctx;
  const db = getDb();
  const auth = getAuthUser(req);
  const viewerId = auth ? auth.user.id : null;

  // GET /api/listings/home — featured, most viewed, latest
  if (method === 'GET' && pathname === '/api/listings/home') {
    const region = cleanText(query.get('region') || '', 80);
    const regionClause = region && region !== 'all' ? 'AND l.region = ?' : '';
    const params = region && region !== 'all' ? [region] : [];

    const featured = db.prepare(`
      ${BASE_SELECT}
      WHERE l.status = 'active' AND u.is_banned = 0 AND l.is_featured = 1 ${regionClause}
      ORDER BY l.created_at DESC LIMIT 8
    `).all(...params);

    const mostViewed = db.prepare(`
      ${BASE_SELECT}
      WHERE l.status = 'active' AND u.is_banned = 0 ${regionClause}
      ORDER BY l.views_count DESC, l.created_at DESC LIMIT 8
    `).all(...params);

    const latest = db.prepare(`
      ${BASE_SELECT}
      WHERE l.status IN ('active', 'reserved') AND u.is_banned = 0 ${regionClause}
      ORDER BY l.created_at DESC LIMIT 12
    `).all(...params);

    return ctx.sendJson(200, {
      featured: hydrateListings(featured, viewerId),
      most_viewed: hydrateListings(mostViewed, viewerId),
      latest: hydrateListings(latest, viewerId)
    });
  }

  // GET /api/favorites
  if (method === 'GET' && pathname === '/api/favorites') {
    const user = requireAuth(req);
    const rows = db.prepare(`
      ${BASE_SELECT}
      JOIN favorites f ON f.listing_id = l.id AND f.user_id = ?
      WHERE l.status != 'deleted' AND u.is_banned = 0
      ORDER BY f.created_at DESC
    `).all(user.id);
    return ctx.sendJson(200, { listings: hydrateListings(rows, user.id) });
  }

  // GET /api/listings/mine
  if (method === 'GET' && pathname === '/api/listings/mine') {
    const user = requireAuth(req);
    const rows = db.prepare(`
      ${BASE_SELECT}
      WHERE l.user_id = ? AND l.status != 'deleted'
      ORDER BY l.created_at DESC
    `).all(user.id);
    return ctx.sendJson(200, { listings: hydrateListings(rows, user.id) });
  }

  // GET /api/listings — search & filter
  if (method === 'GET' && pathname === '/api/listings') {
    const q = cleanText(query.get('q') || '', 100);
    const category = cleanText(query.get('category') || '', 60);
    const subcategory = cleanText(query.get('subcategory') || '', 60);
    const condition = cleanText(query.get('condition') || '', 20);
    const region = cleanText(query.get('region') || '', 80);
    const minPrice = query.get('min_price');
    const maxPrice = query.get('max_price');
    const sort = query.get('sort') || 'newest';
    const featuredOnly = query.get('featured') === '1';
    const limit = Math.min(60, Math.max(1, Number(query.get('limit')) || 24));
    const offset = Math.max(0, Number(query.get('offset')) || 0);

    const where = ["l.status IN ('active', 'reserved')", 'u.is_banned = 0'];
    const params = [];

    if (q) {
      where.push('(l.title LIKE ? OR l.description LIKE ? OR sc.name_ar LIKE ? OR c.name_ar LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    if (category && category !== 'all') {
      if (/^\d+$/.test(category)) {
        where.push('l.category_id = ?');
        params.push(Number(category));
      } else {
        where.push('c.slug = ?');
        params.push(category);
      }
    }
    if (subcategory && subcategory !== 'all') {
      if (/^\d+$/.test(subcategory)) {
        where.push('l.subcategory_id = ?');
        params.push(Number(subcategory));
      } else {
        where.push('sc.slug = ?');
        params.push(subcategory);
      }
    }
    if (condition && VALID_CONDITIONS.has(condition)) {
      where.push('l.condition = ?');
      params.push(condition);
    }
    if (region && region !== 'all') {
      where.push('l.region = ?');
      params.push(region);
    }
    if (minPrice !== null && minPrice !== '' && Number.isFinite(Number(minPrice))) {
      where.push('l.price_dzd >= ?');
      params.push(Math.max(0, Number(minPrice)));
    }
    if (maxPrice !== null && maxPrice !== '' && Number.isFinite(Number(maxPrice))) {
      where.push('l.price_dzd <= ?');
      params.push(Math.max(0, Number(maxPrice)));
    }
    if (featuredOnly) {
      where.push('l.is_featured = 1');
    }

    let orderBy = 'l.created_at DESC';
    if (sort === 'price_asc') orderBy = 'l.price_dzd ASC, l.created_at DESC';
    if (sort === 'price_desc') orderBy = 'l.price_dzd DESC, l.created_at DESC';
    if (sort === 'most_viewed') orderBy = 'l.views_count DESC, l.created_at DESC';

    const whereSql = 'WHERE ' + where.join(' AND ');
    const total = db.prepare(`
      SELECT COUNT(*) as c
      FROM listings l
      JOIN categories c ON c.id = l.category_id
      LEFT JOIN subcategories sc ON sc.id = l.subcategory_id
      JOIN users u ON u.id = l.user_id
      ${whereSql}
    `).get(...params).c;

    const rows = db.prepare(`
      ${BASE_SELECT}
      ${whereSql}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);

    return ctx.sendJson(200, {
      listings: hydrateListings(rows, viewerId),
      total,
      limit,
      offset
    });
  }

  // POST /api/listings — create listing
  if (method === 'POST' && pathname === '/api/listings') {
    const user = requireAuth(req);
    const rl = checkRateLimit(`post_listing:${user.id}`, 12, 10 * 60 * 1000);
    if (!rl.allowed) throw httpError(429, 'لقد نشرت عدداً كبيراً من الإعلانات مؤخراً، يرجى الانتظار قليلاً');

    const title = cleanText(body.title, 100);
    const description = cleanText(body.description, 2000);
    const extraDetails = cleanText(body.extra_details || '', 600);
    const condition = cleanText(body.condition, 20);
    const region = cleanText(body.region, 80) || user.region;
    const categoryId = Number(body.category_id);
    const subcategoryId = body.subcategory_id ? Number(body.subcategory_id) : null;
    const listingType = ['sale', 'free', 'barter'].includes(body.listing_type) ? body.listing_type : 'sale';
    const priceDzd = listingType === 'free' ? 0 : Math.round(Number(body.price_dzd));

    if (title.length < 3) throw httpError(400, 'عنوان الإعلان يجب أن يكون 3 أحرف على الأقل');
    if (description.length < 10) throw httpError(400, 'يرجى كتابة وصف مفصل للمنتج (10 أحرف على الأقل)');
    if (!isValidPrice(priceDzd)) throw httpError(400, 'يرجى إدخال سعر صحيح بالدينار الجزائري');
    if (!VALID_CONDITIONS.has(condition)) throw httpError(400, 'يرجى اختيار حالة المنتج');

    const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND is_active = 1').get(categoryId);
    if (!cat) throw httpError(400, 'القسم المختار غير صالح');

    if (subcategoryId) {
      const sc = db.prepare('SELECT id FROM subcategories WHERE id = ? AND category_id = ?').get(subcategoryId, categoryId);
      if (!sc) throw httpError(400, 'الفئة الفرعية لا تنتمي لهذا القسم');
    }

    const rawImages = Array.isArray(body.images) ? body.images : [];
    if (rawImages.length > config.MAX_IMAGES_PER_LISTING) {
      throw httpError(400, `الحد الأقصى للصور هو ${config.MAX_IMAGES_PER_LISTING} صور لكل إعلان`);
    }

    const savedUrls = [];
    try {
      for (const dataUrl of rawImages) {
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
          savedUrls.push(saveDataUrlImage(dataUrl, 'listings'));
        }
      }
    } catch (err) {
      for (const u of savedUrls) deleteLocalUpload(u);
      throw err;
    }

    const id = uid('lst');
    db.prepare(`
      INSERT INTO listings (id, user_id, category_id, subcategory_id, title, description, price_dzd, condition, region, extra_details, status, listing_type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(id, user.id, categoryId, subcategoryId, title, description, priceDzd, condition, region, extraDetails, listingType);

    const insImg = db.prepare('INSERT INTO listing_images (listing_id, url, sort_order) VALUES (?, ?, ?)');
    savedUrls.forEach((url, idx) => insImg.run(id, url, idx));

    const row = db.prepare(`${BASE_SELECT} WHERE l.id = ?`).get(id);
    return ctx.sendJson(201, { listing: hydrateListings([row], user.id)[0] });
  }

  // Match /api/listings/:id/favorite
  const favMatch = pathname.match(/^\/api\/listings\/([^/]+)\/favorite$/);
  if (favMatch && method === 'POST') {
    const user = requireAuth(req);
    const listingId = favMatch[1];
    const exists = db.prepare("SELECT id FROM listings WHERE id = ? AND status != 'deleted'").get(listingId);
    if (!exists) throw httpError(404, 'الإعلان غير موجود');
    const fav = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND listing_id = ?').get(user.id, listingId);
    if (fav) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND listing_id = ?').run(user.id, listingId);
      return ctx.sendJson(200, { is_favorite: false });
    }
    db.prepare('INSERT INTO favorites (user_id, listing_id) VALUES (?, ?)').run(user.id, listingId);
    return ctx.sendJson(200, { is_favorite: true });
  }

  // Match /api/listings/:id
  const itemMatch = pathname.match(/^\/api\/listings\/([^/]+)$/);
  if (itemMatch) {
    const listingId = itemMatch[1];

    // GET single listing
    if (method === 'GET') {
      const row = db.prepare(`${BASE_SELECT} WHERE l.id = ?`).get(listingId);
      if (!row || (row.status === 'deleted' && (!auth || (auth.user.id !== row.user_id && auth.user.role !== 'admin')))) {
        throw httpError(404, 'الإعلان غير موجود أو تم حذفه');
      }
      // Increment views count when viewed by someone other than the seller
      if (!viewerId || viewerId !== row.user_id) {
        db.prepare('UPDATE listings SET views_count = views_count + 1 WHERE id = ?').run(listingId);
        row.views_count += 1;
      }

      const sellerStats = db.prepare(`
        SELECT
          (SELECT COUNT(*) FROM listings WHERE user_id = ? AND status = 'sold') as sold_count,
          (SELECT COUNT(*) FROM listings WHERE user_id = ? AND status = 'active') as active_count,
          (SELECT AVG(score) FROM ratings WHERE seller_id = ?) as avg_rating,
          (SELECT COUNT(*) FROM ratings WHERE seller_id = ?) as ratings_count
      `).get(row.seller_id, row.seller_id, row.seller_id, row.seller_id);

      const listing = hydrateListings([row], viewerId)[0];
      listing.seller.sold_count = sellerStats.sold_count;
      listing.seller.active_count = sellerStats.active_count;
      listing.seller.avg_rating = sellerStats.avg_rating ? Number(sellerStats.avg_rating.toFixed(1)) : null;
      listing.seller.ratings_count = sellerStats.ratings_count;

      // Check if viewer can rate this seller for this sold listing
      let canRate = false;
      if (viewerId && viewerId !== row.seller_id && row.status === 'sold') {
        const hadChat = db.prepare('SELECT 1 FROM conversations WHERE listing_id = ? AND buyer_id = ?').get(listingId, viewerId);
        const alreadyRated = db.prepare('SELECT 1 FROM ratings WHERE listing_id = ? AND buyer_id = ?').get(listingId, viewerId);
        canRate = Boolean(hadChat && !alreadyRated);
      }

      // Check if blocked
      let isBlocked = false;
      if (viewerId && viewerId !== row.seller_id) {
        const blk = db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(viewerId, row.seller_id);
        isBlocked = Boolean(blk);
      }

      // Related listings from same category
      const relatedRows = db.prepare(`
        ${BASE_SELECT}
        WHERE l.category_id = ? AND l.id != ? AND l.status = 'active' AND u.is_banned = 0
        ORDER BY l.created_at DESC LIMIT 4
      `).all(row.category_id, listingId);

      return ctx.sendJson(200, {
        listing,
        can_rate: canRate,
        is_blocked: isBlocked,
        related: hydrateListings(relatedRows, viewerId)
      });
    }

    // PATCH update listing
    if (method === 'PATCH') {
      const user = requireAuth(req);
      const existing = db.prepare('SELECT * FROM listings WHERE id = ?').get(listingId);
      if (!existing || existing.status === 'deleted') throw httpError(404, 'الإعلان غير موجود');
      if (existing.user_id !== user.id && user.role !== 'admin') {
        throw httpError(403, 'لا تملك صلاحية تعديل هذا الإعلان');
      }

      const title = body.title !== undefined ? cleanText(body.title, 100) : existing.title;
      const description = body.description !== undefined ? cleanText(body.description, 2000) : existing.description;
      const extraDetails = body.extra_details !== undefined ? cleanText(body.extra_details, 600) : existing.extra_details;
      const priceDzd = body.price_dzd !== undefined ? Math.round(Number(body.price_dzd)) : existing.price_dzd;
      const condition = body.condition !== undefined ? cleanText(body.condition, 20) : existing.condition;
      const region = body.region !== undefined ? cleanText(body.region, 80) : existing.region;
      const categoryId = body.category_id !== undefined ? Number(body.category_id) : existing.category_id;
      const subcategoryId = body.subcategory_id !== undefined ? (body.subcategory_id ? Number(body.subcategory_id) : null) : existing.subcategory_id;
      const status = body.status !== undefined ? cleanText(body.status, 20) : existing.status;

      if (title.length < 3) throw httpError(400, 'العنوان قصير جداً');
      if (description.length < 10) throw httpError(400, 'الوصف قصير جداً');
      if (!isValidPrice(priceDzd)) throw httpError(400, 'السعر غير صالح');
      if (!VALID_CONDITIONS.has(condition)) throw httpError(400, 'حالة المنتج غير صالحة');
      if (!['active', 'reserved', 'sold'].includes(status)) throw httpError(400, 'حالة الإعلان غير صالحة');

      const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
      if (!cat) throw httpError(400, 'القسم غير صالح');
      if (subcategoryId) {
        const sc = db.prepare('SELECT id FROM subcategories WHERE id = ? AND category_id = ?').get(subcategoryId, categoryId);
        if (!sc) throw httpError(400, 'الفئة الفرعية غير صالحة');
      }

      db.prepare(`
        UPDATE listings
        SET title = ?, description = ?, extra_details = ?, price_dzd = ?, condition = ?,
            region = ?, category_id = ?, subcategory_id = ?, status = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(title, description, extraDetails, priceDzd, condition, region, categoryId, subcategoryId, status, listingId);

      // Optional image management: keep existing URLs + add new base64 images
      if (Array.isArray(body.keep_image_ids) || Array.isArray(body.new_images)) {
        const currentImgs = db.prepare('SELECT * FROM listing_images WHERE listing_id = ?').all(listingId);
        const keepIds = Array.isArray(body.keep_image_ids)
          ? new Set(body.keep_image_ids.map(Number))
          : new Set(currentImgs.map(i => i.id));

        const kept = currentImgs.filter(i => keepIds.has(i.id));
        const removed = currentImgs.filter(i => !keepIds.has(i.id));
        const newRaw = Array.isArray(body.new_images) ? body.new_images : [];

        if (kept.length + newRaw.length > config.MAX_IMAGES_PER_LISTING) {
          throw httpError(400, `الحد الأقصى للصور هو ${config.MAX_IMAGES_PER_LISTING} صور`);
        }

        const newUrls = newRaw
          .filter(d => typeof d === 'string' && d.startsWith('data:image/'))
          .map(d => saveDataUrlImage(d, 'listings'));

        for (const img of removed) {
          db.prepare('DELETE FROM listing_images WHERE id = ?').run(img.id);
          deleteLocalUpload(img.url);
        }

        let order = 0;
        const updOrder = db.prepare('UPDATE listing_images SET sort_order = ? WHERE id = ?');
        for (const img of kept) updOrder.run(order++, img.id);

        const insImg = db.prepare('INSERT INTO listing_images (listing_id, url, sort_order) VALUES (?, ?, ?)');
        for (const url of newUrls) insImg.run(listingId, url, order++);
      }

      const row = db.prepare(`${BASE_SELECT} WHERE l.id = ?`).get(listingId);
      return ctx.sendJson(200, { listing: hydrateListings([row], user.id)[0] });
    }

    // DELETE listing
    if (method === 'DELETE') {
      const user = requireAuth(req);
      const existing = db.prepare('SELECT * FROM listings WHERE id = ?').get(listingId);
      if (!existing || existing.status === 'deleted') throw httpError(404, 'الإعلان غير موجود');
      if (existing.user_id !== user.id && user.role !== 'admin') {
        throw httpError(403, 'لا تملك صلاحية حذف هذا الإعلان');
      }
      db.prepare("UPDATE listings SET status = 'deleted', is_featured = 0, updated_at = datetime('now') WHERE id = ?").run(listingId);
      return ctx.sendJson(200, { ok: true });
    }
  }

  return false;
}

module.exports = { handleListingsRoutes, hydrateListings, BASE_SELECT };
