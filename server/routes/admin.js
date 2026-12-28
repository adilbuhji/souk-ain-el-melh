const { getDb } = require('../db');
const { requireAdmin, destroyAllUserSessions, sanitizeUser } = require('../auth');
const { cleanText, httpError } = require('../validation');

async function handleAdminRoutes(ctx) {
  const { method, pathname, req, body } = ctx;
  if (!pathname.startsWith('/api/admin')) return false;

  // Strict server-side RBAC check on EVERY admin endpoint
  const admin = requireAdmin(req);
  const db = getDb();

  // GET /api/admin/stats
  if (method === 'GET' && pathname === '/api/admin/stats') {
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
    const byCategory = db.prepare(`
      SELECT c.name_ar, COUNT(l.id) as count
      FROM categories c
      LEFT JOIN listings l ON l.category_id = c.id AND l.status != 'deleted'
      GROUP BY c.id
      ORDER BY count DESC
    `).all();
    return ctx.sendJson(200, { stats, by_category: byCategory });
  }

  // GET /api/admin/users
  if (method === 'GET' && pathname === '/api/admin/users') {
    const rows = db.prepare(`
      SELECT u.*,
        (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status != 'deleted') as listings_count,
        (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id AND l.status = 'sold') as sold_count
      FROM users u
      ORDER BY u.created_at DESC
    `).all();
    return ctx.sendJson(200, {
      users: rows.map(r => ({
        ...sanitizeUser(r, true),
        listings_count: r.listings_count,
        sold_count: r.sold_count
      }))
    });
  }

  // PATCH /api/admin/users/:id/ban
  const banMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/ban$/);
  if (banMatch && method === 'PATCH') {
    const targetId = banMatch[1];
    if (targetId === admin.id) throw httpError(400, 'لا يمكنك حظر حساب المدير الخاص بك');
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!target) throw httpError(404, 'المستخدم غير موجود');
    if (target.role === 'admin') throw httpError(400, 'لا يمكن حظر حساب مدير آخر');

    const isBanned = body.is_banned ? 1 : 0;
    const reason = isBanned ? cleanText(body.reason || 'مخالفة شروط الاستخدام', 200) : null;
    db.prepare('UPDATE users SET is_banned = ?, ban_reason = ? WHERE id = ?').run(isBanned, reason, targetId);
    if (isBanned) destroyAllUserSessions(targetId);
    return ctx.sendJson(200, { ok: true, is_banned: Boolean(isBanned) });
  }

  // GET /api/admin/listings
  if (method === 'GET' && pathname === '/api/admin/listings') {
    const rows = db.prepare(`
      SELECT l.*, c.name_ar as category_name, u.name as seller_name, u.is_banned as seller_banned,
        (SELECT url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC LIMIT 1) as image_url,
        (SELECT COUNT(*) FROM reports r WHERE r.target_type = 'listing' AND r.target_id = l.id AND r.status = 'open') as open_reports
      FROM listings l
      JOIN categories c ON c.id = l.category_id
      JOIN users u ON u.id = l.user_id
      WHERE l.status != 'deleted'
      ORDER BY l.created_at DESC
      LIMIT 200
    `).all();
    return ctx.sendJson(200, {
      listings: rows.map(r => ({ ...r, is_featured: Boolean(r.is_featured), seller_banned: Boolean(r.seller_banned) }))
    });
  }

  // PATCH /api/admin/listings/:id/feature
  const featMatch = pathname.match(/^\/api\/admin\/listings\/([^/]+)\/feature$/);
  if (featMatch && method === 'PATCH') {
    const id = featMatch[1];
    const row = db.prepare("SELECT id, is_featured FROM listings WHERE id = ? AND status != 'deleted'").get(id);
    if (!row) throw httpError(404, 'الإعلان غير موجود');
    const next = body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : (row.is_featured ? 0 : 1);
    db.prepare('UPDATE listings SET is_featured = ? WHERE id = ?').run(next, id);
    return ctx.sendJson(200, { ok: true, is_featured: Boolean(next) });
  }

  // DELETE /api/admin/listings/:id
  const delMatch = pathname.match(/^\/api\/admin\/listings\/([^/]+)$/);
  if (delMatch && method === 'DELETE') {
    const id = delMatch[1];
    db.prepare("UPDATE listings SET status = 'deleted', is_featured = 0, updated_at = datetime('now') WHERE id = ?").run(id);
    return ctx.sendJson(200, { ok: true });
  }

  // GET /api/admin/reports
  if (method === 'GET' && pathname === '/api/admin/reports') {
    const rows = db.prepare(`
      SELECT r.*, u.name as reporter_name,
        CASE WHEN r.target_type = 'listing'
          THEN (SELECT title FROM listings l WHERE l.id = r.target_id)
          ELSE (SELECT name FROM users tu WHERE tu.id = r.target_id)
        END as target_label
      FROM reports r
      JOIN users u ON u.id = r.reporter_id
      ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC
      LIMIT 200
    `).all();
    return ctx.sendJson(200, { reports: rows });
  }

  // PATCH /api/admin/reports/:id
  const repMatch = pathname.match(/^\/api\/admin\/reports\/([^/]+)$/);
  if (repMatch && method === 'PATCH') {
    const id = repMatch[1];
    const status = cleanText(body.status, 20);
    const adminNote = cleanText(body.admin_note || '', 300);
    if (!['open', 'reviewed', 'resolved', 'dismissed'].includes(status)) {
      throw httpError(400, 'حالة البلاغ غير صالحة');
    }
    const resolvedAt = ['resolved', 'dismissed'].includes(status) ? new Date().toISOString() : null;
    db.prepare(`
      UPDATE reports SET status = ?, admin_note = ?, resolved_at = ? WHERE id = ?
    `).run(status, adminNote, resolvedAt, id);
    return ctx.sendJson(200, { ok: true });
  }

  // GET /api/admin/categories
  if (method === 'GET' && pathname === '/api/admin/categories') {
    const categories = db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM listings l WHERE l.category_id = c.id AND l.status != 'deleted') as listings_count
      FROM categories c ORDER BY c.sort_order ASC, c.id ASC
    `).all().map(c => ({ ...c, is_active: Boolean(c.is_active) }));
    return ctx.sendJson(200, { categories });
  }

  // POST /api/admin/categories
  if (method === 'POST' && pathname === '/api/admin/categories') {
    const nameAr = cleanText(body.name_ar, 50);
    const slug = cleanText(body.slug, 40).toLowerCase().replace(/[^a-z0-9-]/g, '-') || ('cat-' + Date.now());
    const icon = cleanText(body.icon || 'misc', 30);
    if (nameAr.length < 2) throw httpError(400, 'اسم القسم قصير جداً');
    const exists = db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug);
    if (exists) throw httpError(409, 'المعرّف (slug) مستخدم لقسم آخر');
    const maxSort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM categories').get().m;
    const res = db.prepare('INSERT INTO categories (slug, name_ar, icon, sort_order) VALUES (?, ?, ?, ?)').run(slug, nameAr, icon, maxSort + 1);
    return ctx.sendJson(201, { id: Number(res.lastInsertRowid) });
  }

  // PATCH /api/admin/categories/:id
  const catMatch = pathname.match(/^\/api\/admin\/categories\/(\d+)$/);
  if (catMatch && method === 'PATCH') {
    const id = Number(catMatch[1]);
    const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!cat) throw httpError(404, 'القسم غير موجود');
    const nameAr = body.name_ar !== undefined ? cleanText(body.name_ar, 50) : cat.name_ar;
    const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : cat.is_active;
    db.prepare('UPDATE categories SET name_ar = ?, is_active = ? WHERE id = ?').run(nameAr, isActive, id);
    return ctx.sendJson(200, { ok: true });
  }

  throw httpError(404, 'نقطة الإدارة غير موجودة');
}

module.exports = handleAdminRoutes;
