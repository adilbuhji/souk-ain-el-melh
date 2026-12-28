const { getDb, uid } = require('../db');
const { deleteLocalUpload } = require('../uploads');

const BASE_LISTING_SELECT = `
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

function hydrate(rows, viewerId = null) {
  if (!rows.length) return [];
  const db = getDb();
  const ids = rows.map(r => r.id);
  const ph = ids.map(() => '?').join(',');
  const imgs = db.prepare(`SELECT listing_id, id, url, sort_order FROM listing_images WHERE listing_id IN (${ph}) ORDER BY sort_order ASC, id ASC`).all(...ids);
  const imgMap = new Map();
  for (const img of imgs) {
    if (!imgMap.has(img.listing_id)) imgMap.set(img.listing_id, []);
    imgMap.get(img.listing_id).push({ id: img.id, url: img.url, sort_order: img.sort_order });
  }
  let favSet = new Set();
  if (viewerId) {
    const favs = db.prepare(`SELECT listing_id FROM favorites WHERE user_id = ? AND listing_id IN (${ph})`).all(viewerId, ...ids);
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

module.exports = {
  init() { getDb(); },
  uid,

  // Users
  async getUserById(id) {
    return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
  },
  async getUserByIdentifier(col, val) {
    return getDb().prepare(`SELECT * FROM users WHERE ${col} = ?`).get(val) || null;
  },
  async createUser(u) {
    const db = getDb();
    db.prepare(`
      INSERT INTO users (id, name, avatar_url, email, phone, show_phone, password_hash, password_salt, role, region)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(u.id, u.name, u.avatar_url || null, u.email || null, u.phone || null, u.show_phone ? 1 : 0, u.password_hash, u.password_salt, u.role || 'user', u.region);
    return this.getUserById(u.id);
  },
  async updateUser(id, patch) {
    const keys = Object.keys(patch);
    if (!keys.length) return this.getUserById(id);
    const sets = keys.map(k => `${k} = ?`).join(', ');
    getDb().prepare(`UPDATE users SET ${sets} WHERE id = ?`).run(...keys.map(k => patch[k]), id);
    return this.getUserById(id);
  },

  // Sessions
  async createSession(tokenHash, userId, expiresAt) {
    getDb().prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt);
  },
  async getSessionWithUser(tokenHash) {
    return getDb().prepare(`
      SELECT u.*, s.expires_at, s.token_hash
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(tokenHash) || null;
  },
  async deleteSession(tokenHash) {
    getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  },
  async deleteUserSessions(userId) {
    getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  },

  // Meta
  async getMeta() {
    const db = getDb();
    const cats = db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM listings l WHERE l.category_id = c.id AND l.status = 'active') as active_count
      FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order ASC, c.id ASC
    `).all();
    const subs = db.prepare('SELECT * FROM subcategories ORDER BY sort_order ASC, id ASC').all();
    const regions = db.prepare('SELECT * FROM regions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC').all().map(r => ({ ...r, is_active: Boolean(r.is_active) }));
    const stats = {
      active_listings: db.prepare("SELECT COUNT(*) as c FROM listings WHERE status = 'active'").get().c,
      sold_listings: db.prepare("SELECT COUNT(*) as c FROM listings WHERE status = 'sold'").get().c,
      users_count: db.prepare('SELECT COUNT(*) as c FROM users WHERE is_banned = 0').get().c
    };
    return {
      categories: cats.map(c => ({ ...c, is_active: Boolean(c.is_active), subcategories: subs.filter(s => s.category_id === c.id) })),
      regions,
      stats
    };
  },
  async getCategoryById(id) {
    return getDb().prepare('SELECT * FROM categories WHERE id = ?').get(id) || null;
  },
  async getSubcategory(subId, catId) {
    return getDb().prepare('SELECT * FROM subcategories WHERE id = ? AND category_id = ?').get(subId, catId) || null;
  },

  // Listings
  async getHomeListings(region, viewerId) {
    const db = getDb();
    const hasRegion = region && region !== 'all';
    const rc = hasRegion ? 'AND l.region = ?' : '';
    const p = hasRegion ? [region] : [];
    const featured = db.prepare(`${BASE_LISTING_SELECT} WHERE l.status = 'active' AND u.is_banned = 0 AND l.is_featured = 1 ${rc} ORDER BY l.created_at DESC LIMIT 8`).all(...p);
    const mostViewed = db.prepare(`${BASE_LISTING_SELECT} WHERE l.status = 'active' AND u.is_banned = 0 ${rc} ORDER BY l.views_count DESC, l.created_at DESC LIMIT 8`).all(...p);
    const latest = db.prepare(`${BASE_LISTING_SELECT} WHERE l.status IN ('active','reserved') AND u.is_banned = 0 ${rc} ORDER BY l.created_at DESC LIMIT 12`).all(...p);
    return {
      featured: hydrate(featured, viewerId),
      most_viewed: hydrate(mostViewed, viewerId),
      latest: hydrate(latest, viewerId)
    };
  },
  async searchListings(f, viewerId) {
    const db = getDb();
    const where = ["l.status IN ('active','reserved')", 'u.is_banned = 0'];
    const params = [];
    if (f.q) {
      where.push('(l.title LIKE ? OR l.description LIKE ? OR sc.name_ar LIKE ? OR c.name_ar LIKE ?)');
      const like = `%${f.q}%`;
      params.push(like, like, like, like);
    }
    if (f.category && f.category !== 'all') {
      where.push(/^\d+$/.test(f.category) ? 'l.category_id = ?' : 'c.slug = ?');
      params.push(/^\d+$/.test(f.category) ? Number(f.category) : f.category);
    }
    if (f.subcategory && f.subcategory !== 'all') {
      where.push(/^\d+$/.test(f.subcategory) ? 'l.subcategory_id = ?' : 'sc.slug = ?');
      params.push(/^\d+$/.test(f.subcategory) ? Number(f.subcategory) : f.subcategory);
    }
    if (f.condition) { where.push('l.condition = ?'); params.push(f.condition); }
    if (f.region && f.region !== 'all') { where.push('l.region = ?'); params.push(f.region); }
    if (f.minPrice !== null) { where.push('l.price_dzd >= ?'); params.push(f.minPrice); }
    if (f.maxPrice !== null) { where.push('l.price_dzd <= ?'); params.push(f.maxPrice); }
    if (f.featuredOnly) { where.push('l.is_featured = 1'); }
    let orderBy = 'l.created_at DESC';
    if (f.sort === 'price_asc') orderBy = 'l.price_dzd ASC, l.created_at DESC';
    if (f.sort === 'price_desc') orderBy = 'l.price_dzd DESC, l.created_at DESC';
    if (f.sort === 'most_viewed') orderBy = 'l.views_count DESC, l.created_at DESC';
    const wSql = 'WHERE ' + where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) as c FROM listings l JOIN categories c ON c.id = l.category_id LEFT JOIN subcategories sc ON sc.id = l.subcategory_id JOIN users u ON u.id = l.user_id ${wSql}`).get(...params).c;
    const rows = db.prepare(`${BASE_LISTING_SELECT} ${wSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(...params, f.limit, f.offset);
    return { listings: hydrate(rows, viewerId), total };
  },
  async getFavoriteListings(userId) {
    const rows = getDb().prepare(`${BASE_LISTING_SELECT} JOIN favorites f ON f.listing_id = l.id AND f.user_id = ? WHERE l.status != 'deleted' AND u.is_banned = 0 ORDER BY f.created_at DESC`).all(userId);
    return hydrate(rows, userId);
  },
  async getUserListings(userId, viewerId, statuses = ['active', 'reserved', 'sold']) {
    const ph = statuses.map(() => '?').join(',');
    const rows = getDb().prepare(`${BASE_LISTING_SELECT} WHERE l.user_id = ? AND l.status IN (${ph}) ORDER BY l.created_at DESC`).all(userId, ...statuses);
    return hydrate(rows, viewerId);
  },
  async getRawListing(id) {
    return getDb().prepare('SELECT * FROM listings WHERE id = ?').get(id) || null;
  },
  async getHydratedListing(id, viewerId, incrementView = false) {
    const db = getDb();
    const row = db.prepare(`${BASE_LISTING_SELECT} WHERE l.id = ?`).get(id);
    if (!row) return null;
    if (incrementView && (!viewerId || viewerId !== row.user_id)) {
      db.prepare('UPDATE listings SET views_count = views_count + 1 WHERE id = ?').run(id);
      row.views_count += 1;
    }
    return hydrate([row], viewerId)[0];
  },
  async getRelatedListings(categoryId, excludeId, viewerId) {
    const rows = getDb().prepare(`${BASE_LISTING_SELECT} WHERE l.category_id = ? AND l.id != ? AND l.status = 'active' AND u.is_banned = 0 ORDER BY l.created_at DESC LIMIT 4`).all(categoryId, excludeId);
    return hydrate(rows, viewerId);
  },
  async createListing(data, imageUrls) {
    const db = getDb();
    db.prepare(`
      INSERT INTO listings (id, user_id, category_id, subcategory_id, title, description, price_dzd, condition, region, extra_details, status, listing_type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(data.id, data.user_id, data.category_id, data.subcategory_id, data.title, data.description, data.price_dzd, data.condition, data.region, data.extra_details, data.listing_type);
    const ins = db.prepare('INSERT INTO listing_images (listing_id, url, sort_order) VALUES (?, ?, ?)');
    imageUrls.forEach((u, i) => ins.run(data.id, u, i));
    return this.getHydratedListing(data.id, data.user_id, false);
  },
  async updateListing(id, patch, imageChanges = null, viewerId = null) {
    const db = getDb();
    const keys = Object.keys(patch);
    if (keys.length) {
      const sets = keys.map(k => `${k} = ?`).join(', ');
      db.prepare(`UPDATE listings SET ${sets}, updated_at = datetime('now') WHERE id = ?`).run(...keys.map(k => patch[k]), id);
    }
    if (imageChanges) {
      const currentImgs = db.prepare('SELECT * FROM listing_images WHERE listing_id = ?').all(id);
      const keepIds = imageChanges.keepIds ? new Set(imageChanges.keepIds) : new Set(currentImgs.map(i => i.id));
      const kept = currentImgs.filter(i => keepIds.has(i.id));
      const removed = currentImgs.filter(i => !keepIds.has(i.id));
      for (const img of removed) {
        db.prepare('DELETE FROM listing_images WHERE id = ?').run(img.id);
        await deleteLocalUpload(img.url);
      }
      let order = 0;
      const upd = db.prepare('UPDATE listing_images SET sort_order = ? WHERE id = ?');
      for (const img of kept) upd.run(order++, img.id);
      const ins = db.prepare('INSERT INTO listing_images (listing_id, url, sort_order) VALUES (?, ?, ?)');
      for (const url of (imageChanges.newUrls || [])) ins.run(id, url, order++);
    }
    return this.getHydratedListing(id, viewerId, false);
  },
  async softDeleteListing(id) {
    getDb().prepare("UPDATE listings SET status = 'deleted', is_featured = 0, updated_at = datetime('now') WHERE id = ?").run(id);
  },
  async getListingImages(id) {
    return getDb().prepare('SELECT * FROM listing_images WHERE listing_id = ? ORDER BY sort_order ASC').all(id);
  },
  async toggleFavorite(userId, listingId) {
    const db = getDb();
    const fav = db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND listing_id = ?').get(userId, listingId);
    if (fav) {
      db.prepare('DELETE FROM favorites WHERE user_id = ? AND listing_id = ?').run(userId, listingId);
      return false;
    }
    db.prepare('INSERT INTO favorites (user_id, listing_id) VALUES (?, ?)').run(userId, listingId);
    return true;
  },

  // Chat
  async getConversationsForUser(userId) {
    return getDb().prepare(`
      SELECT c.*,
        l.title as listing_title, l.price_dzd as listing_price, l.status as listing_status,
        (SELECT url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC LIMIT 1) as listing_image,
        CASE WHEN c.buyer_id = ? THEN s.id ELSE b.id END as other_id,
        CASE WHEN c.buyer_id = ? THEN s.name ELSE b.name END as other_name,
        CASE WHEN c.buyer_id = ? THEN s.avatar_url ELSE b.avatar_url END as other_avatar,
        CASE WHEN c.buyer_id = ? THEN s.region ELSE b.region END as other_region,
        (SELECT text FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_text,
        (SELECT image_url FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_image,
        (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_time,
        (SELECT sender_id FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_sender_id,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.is_read = 0) as unread_count
      FROM conversations c
      JOIN listings l ON l.id = c.listing_id
      JOIN users b ON b.id = c.buyer_id
      JOIN users s ON s.id = c.seller_id
      WHERE c.buyer_id = ? OR c.seller_id = ?
      ORDER BY COALESCE(last_time, c.updated_at) DESC
    `).all(userId, userId, userId, userId, userId, userId, userId);
  },
  async getOrCreateConversation(listingId, buyerId, sellerId) {
    const db = getDb();
    let conv = db.prepare('SELECT * FROM conversations WHERE listing_id = ? AND buyer_id = ? AND seller_id = ?').get(listingId, buyerId, sellerId);
    if (!conv) {
      const id = uid('cnv');
      db.prepare('INSERT INTO conversations (id, listing_id, buyer_id, seller_id) VALUES (?, ?, ?, ?)').run(id, listingId, buyerId, sellerId);
      conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    }
    return conv;
  },
  async getConversationWithListing(convId) {
    return getDb().prepare(`
      SELECT c.*,
        l.title as listing_title, l.price_dzd as listing_price, l.status as listing_status,
        (SELECT url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC LIMIT 1) as listing_image
      FROM conversations c JOIN listings l ON l.id = c.listing_id
      WHERE c.id = ?
    `).get(convId) || null;
  },
  async getMessagesAndMarkRead(convId, viewerId) {
    const db = getDb();
    db.prepare('UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND sender_id != ? AND is_read = 0').run(convId, viewerId);
    return db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC').all(convId).map(m => ({ ...m, is_read: Boolean(m.is_read) }));
  },
  async createMessage(convId, senderId, text, imageUrl) {
    const db = getDb();
    const id = uid('msg');
    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, text, image_url, is_read) VALUES (?, ?, ?, ?, ?, 0)').run(id, convId, senderId, text, imageUrl);
    db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(convId);
    const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    return { ...m, is_read: false };
  },
  async getUnreadCounts(userId) {
    const db = getDb();
    const messages = db.prepare(`
      SELECT COUNT(*) as cnt FROM messages m JOIN conversations c ON c.id = m.conversation_id
      WHERE (c.buyer_id = ? OR c.seller_id = ?) AND m.sender_id != ? AND m.is_read = 0
    `).get(userId, userId, userId).cnt;
    const notifications = db.prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0').get(userId).cnt;
    return { messages, notifications };
  },
  async hasConversationOnListing(listingId, buyerId, sellerId) {
    return Boolean(getDb().prepare('SELECT 1 FROM conversations WHERE listing_id = ? AND buyer_id = ? AND seller_id = ?').get(listingId, buyerId, sellerId));
  },

  // Blocks
  async isBlockedEither(a, b) {
    return Boolean(getDb().prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').get(a, b, b, a));
  },
  async isBlockedBy(blockerId, blockedId) {
    return Boolean(getDb().prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(blockerId, blockedId));
  },
  async toggleBlock(blockerId, blockedId) {
    const db = getDb();
    const exists = db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(blockerId, blockedId);
    if (exists) {
      db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, blockedId);
      return false;
    }
    db.prepare('INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(blockerId, blockedId);
    return true;
  },
  async listBlocked(userId) {
    return getDb().prepare(`
      SELECT u.id, u.name, u.avatar_url, u.region, b.created_at as blocked_at
      FROM blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = ? ORDER BY b.created_at DESC
    `).all(userId);
  },

  // Ratings
  async hasRating(buyerId, listingId) {
    return Boolean(getDb().prepare('SELECT 1 FROM ratings WHERE buyer_id = ? AND listing_id = ?').get(buyerId, listingId));
  },
  async createRating(r) {
    const id = uid('rat');
    getDb().prepare('INSERT INTO ratings (id, seller_id, buyer_id, listing_id, score, comment) VALUES (?, ?, ?, ?, ?, ?)').run(id, r.seller_id, r.buyer_id, r.listing_id, r.score, r.comment);
    return id;
  },
  async getSellerStats(sellerId) {
    const row = getDb().prepare(`
      SELECT
        (SELECT COUNT(*) FROM listings WHERE user_id = ? AND status = 'active') as active_count,
        (SELECT COUNT(*) FROM listings WHERE user_id = ? AND status = 'sold') as sold_count,
        (SELECT AVG(score) FROM ratings WHERE seller_id = ?) as avg_rating,
        (SELECT COUNT(*) FROM ratings WHERE seller_id = ?) as ratings_count
    `).get(sellerId, sellerId, sellerId, sellerId);
    return {
      active_count: row.active_count,
      sold_count: row.sold_count,
      avg_rating: row.avg_rating ? Number(row.avg_rating.toFixed(1)) : null,
      ratings_count: row.ratings_count
    };
  },
  async getSellerRatings(sellerId) {
    return getDb().prepare(`
      SELECT r.id, r.score, r.comment, r.created_at, u.name as buyer_name, u.avatar_url as buyer_avatar, l.title as listing_title
      FROM ratings r JOIN users u ON u.id = r.buyer_id JOIN listings l ON l.id = r.listing_id
      WHERE r.seller_id = ? ORDER BY r.created_at DESC LIMIT 30
    `).all(sellerId);
  },

  // Notifications
  async createNotification(n) {
    getDb().prepare('INSERT INTO notifications (id, user_id, type, title, body, link) VALUES (?, ?, ?, ?, ?, ?)').run(uid('ntf'), n.user_id, n.type, n.title, n.body, n.link || '');
  },
  async listNotifications(userId) {
    return getDb().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40').all(userId).map(n => ({ ...n, is_read: Boolean(n.is_read) }));
  },
  async markAllNotificationsRead(userId) {
    getDb().prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(userId);
  },

  // Reports
  async createReport(r) {
    const id = uid('rep');
    getDb().prepare('INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details) VALUES (?, ?, ?, ?, ?, ?)').run(id, r.reporter_id, r.target_type, r.target_id, r.reason, r.details || '');
    return id;
  },

  // Admin
  async getAdminStats() {
    const db = getDb();
    const stats = {
      users_total: db.prepare('SELECT COUNT(*) as c FROM users').get().c,
      users_banned: db.prepare('SELECT COUNT(*) as c FROM users WHERE is_banned = 1').get().c,
      listings_total: db.prepare("SELECT COUNT(*) as c FROM listings WHERE status != 'deleted'").get().c,
      listings_active: db.prepare("SELECT COUNT(*) as c FROM listings WHERE status = 'active'").get().c,
      listings_sold: db.prepare("SELECT COUNT(*) as c FROM listings WHERE status = 'sold'").get().c,
      listings_featured: db.prepare("SELECT COUNT(*) as c FROM listings WHERE is_featured = 1 AND status != 'deleted'").get().c,
      reports_open: db.prepare("SELECT COUNT(*) as c FROM reports WHERE status = 'open'").get().c,
      messages_total: db.prepare('SELECT COUNT(*) as c FROM messages').get().c,
      conversations_total: db.prepare('SELECT COUNT(*) as c FROM conversations').get().c
    };
    const by_category = db.prepare(`
      SELECT c.name_ar, COUNT(l.id) as count
      FROM categories c LEFT JOIN listings l ON l.category_id = c.id AND l.status != 'deleted'
      GROUP BY c.id ORDER BY count DESC
    `).all();
    return { stats, by_category };
  },
  async listUsersAdmin() {
    return getDb().prepare(`
      SELECT u.*,
        (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status != 'deleted') as listings_count,
        (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status = 'sold') as sold_count
      FROM users u ORDER BY u.created_at DESC
    `).all();
  },
  async listListingsAdmin() {
    return getDb().prepare(`
      SELECT l.*, c.name_ar as category_name, u.name as seller_name, u.is_banned as seller_banned,
        (SELECT url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC LIMIT 1) as image_url,
        (SELECT COUNT(*) FROM reports r WHERE r.target_type = 'listing' AND r.target_id = l.id AND r.status = 'open') as open_reports
      FROM listings l JOIN categories c ON c.id = l.category_id JOIN users u ON u.id = l.user_id
      WHERE l.status != 'deleted' ORDER BY l.created_at DESC LIMIT 200
    `).all().map(r => ({ ...r, is_featured: Boolean(r.is_featured), seller_banned: Boolean(r.seller_banned) }));
  },
  async setListingFeatured(id, isFeatured) {
    getDb().prepare('UPDATE listings SET is_featured = ? WHERE id = ?').run(isFeatured ? 1 : 0, id);
  },
  async listReportsAdmin() {
    return getDb().prepare(`
      SELECT r.*, u.name as reporter_name,
        CASE WHEN r.target_type = 'listing'
          THEN (SELECT title FROM listings l WHERE l.id = r.target_id)
          ELSE (SELECT name FROM users tu WHERE tu.id = r.target_id)
        END as target_label
      FROM reports r JOIN users u ON u.id = r.reporter_id
      ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC LIMIT 200
    `).all();
  },
  async updateReportAdmin(id, status, adminNote, resolvedAt) {
    getDb().prepare('UPDATE reports SET status = ?, admin_note = ?, resolved_at = ? WHERE id = ?').run(status, adminNote, resolvedAt, id);
  },
  async listCategoriesAdmin() {
    return getDb().prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM listings l WHERE l.category_id = c.id AND l.status != 'deleted') as listings_count
      FROM categories c ORDER BY c.sort_order ASC, c.id ASC
    `).all().map(c => ({ ...c, is_active: Boolean(c.is_active) }));
  },
  async createCategoryAdmin(nameAr, slug, icon) {
    const db = getDb();
    const exists = db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug);
    if (exists) return null;
    const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM categories').get().m;
    const res = db.prepare('INSERT INTO categories (slug, name_ar, icon, sort_order) VALUES (?, ?, ?, ?)').run(slug, nameAr, icon, maxSort + 1);
    return Number(res.lastInsertRowid);
  },
  async updateCategoryAdmin(id, nameAr, isActive) {
    getDb().prepare('UPDATE categories SET name_ar = ?, is_active = ? WHERE id = ?').run(nameAr, isActive ? 1 : 0, id);
  }
};
