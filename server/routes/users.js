const { getDb, uid } = require('../db');
const { getAuthUser, requireAuth, sanitizeUser } = require('../auth');
const { cleanText, httpError } = require('../validation');
const { hydrateListings, BASE_SELECT } = require('./listings');

async function handleUsersRoutes(ctx) {
  const { method, pathname, req, body } = ctx;
  const db = getDb();
  const auth = getAuthUser(req);
  const viewerId = auth ? auth.user.id : null;

  // GET /api/blocks — list users blocked by me
  if (method === 'GET' && pathname === '/api/blocks') {
    const user = requireAuth(req);
    const rows = db.prepare(`
      SELECT u.id, u.name, u.avatar_url, u.region, b.created_at as blocked_at
      FROM blocks b
      JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = ?
      ORDER BY b.created_at DESC
    `).all(user.id);
    return ctx.sendJson(200, { blocked: rows });
  }

  // POST /api/users/:id/block — toggle block/unblock
  const blockMatch = pathname.match(/^\/api\/users\/([^/]+)\/block$/);
  if (blockMatch && method === 'POST') {
    const user = requireAuth(req);
    const targetId = blockMatch[1];
    if (targetId === user.id) throw httpError(400, 'لا يمكنك حظر نفسك');
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
    if (!target) throw httpError(404, 'المستخدم غير موجود');

    const exists = db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(user.id, targetId);
    if (exists) {
      db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(user.id, targetId);
      return ctx.sendJson(200, { blocked: false });
    }
    db.prepare('INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(user.id, targetId);
    return ctx.sendJson(200, { blocked: true });
  }

  // POST /api/ratings — verified post-sale seller rating (prevents fake reviews)
  if (method === 'POST' && pathname === '/api/ratings') {
    const user = requireAuth(req);
    const listingId = cleanText(body.listing_id, 80);
    const score = Number(body.score);
    const comment = cleanText(body.comment || '', 400);

    if (!Number.isInteger(score) || score < 1 || score > 5) {
      throw httpError(400, 'يرجى اختيار تقييم من 1 إلى 5 نجوم');
    }

    const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(listingId);
    if (!listing) throw httpError(404, 'الإعلان غير موجود');
    if (listing.status !== 'sold') {
      throw httpError(400, 'يمكن التقييم فقط بعد تحديد الإعلان كـ «تم البيع»');
    }
    if (listing.user_id === user.id) {
      throw httpError(400, 'لا يمكنك تقييم نفسك');
    }

    // Must have a real conversation on this listing to prevent fake ratings
    const hadChat = db.prepare(`
      SELECT id FROM conversations WHERE listing_id = ? AND buyer_id = ? AND seller_id = ?
    `).get(listingId, user.id, listing.user_id);
    if (!hadChat) {
      throw httpError(403, 'لا يمكن التقييم إلا لمن تواصل مع البائع حول هذا الإعلان');
    }

    const dup = db.prepare('SELECT id FROM ratings WHERE buyer_id = ? AND listing_id = ?').get(user.id, listingId);
    if (dup) throw httpError(409, 'لقد قمت بتقييم هذه المعاملة مسبقاً');

    const id = uid('rat');
    db.prepare(`
      INSERT INTO ratings (id, seller_id, buyer_id, listing_id, score, comment)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, listing.user_id, user.id, listingId, score, comment);

    return ctx.sendJson(201, { ok: true, id });
  }

  // GET /api/users/:id — public seller profile
  const userMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userMatch && method === 'GET') {
    const targetId = userMatch[1];
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!row || row.is_banned) throw httpError(404, 'المستخدم غير موجود أو موقوف');

    const stats = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM listings WHERE user_id = ? AND status = 'active') as active_count,
        (SELECT COUNT(*) FROM listings WHERE user_id = ? AND status = 'sold') as sold_count,
        (SELECT AVG(score) FROM ratings WHERE seller_id = ?) as avg_rating,
        (SELECT COUNT(*) FROM ratings WHERE seller_id = ?) as ratings_count
    `).get(targetId, targetId, targetId, targetId);

    const listingRows = db.prepare(`
      ${BASE_SELECT}
      WHERE l.user_id = ? AND l.status IN ('active', 'reserved', 'sold')
      ORDER BY l.created_at DESC
    `).all(targetId);

    const ratings = db.prepare(`
      SELECT r.id, r.score, r.comment, r.created_at, u.name as buyer_name, u.avatar_url as buyer_avatar, l.title as listing_title
      FROM ratings r
      JOIN users u ON u.id = r.buyer_id
      JOIN listings l ON l.id = r.listing_id
      WHERE r.seller_id = ?
      ORDER BY r.created_at DESC
      LIMIT 30
    `).all(targetId);

    const isBlocked = viewerId
      ? Boolean(db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(viewerId, targetId))
      : false;

    return ctx.sendJson(200, {
      seller: {
        ...sanitizeUser(row, false),
        active_count: stats.active_count,
        sold_count: stats.sold_count,
        avg_rating: stats.avg_rating ? Number(stats.avg_rating.toFixed(1)) : null,
        ratings_count: stats.ratings_count
      },
      is_blocked: isBlocked,
      listings: hydrateListings(listingRows, viewerId),
      ratings
    });
  }

  return false;
}

module.exports = handleUsersRoutes;
