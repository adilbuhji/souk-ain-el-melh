const { getDb } = require('../db');

async function handleMetaRoutes(ctx) {
  const { method, pathname } = ctx;
  const db = getDb();

  if (method === 'GET' && pathname === '/api/meta') {
    const categories = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM listings l WHERE l.category_id = c.id AND l.status = 'active') as active_count
      FROM categories c
      WHERE c.is_active = 1
      ORDER BY c.sort_order ASC, c.id ASC
    `).all();

    const subs = db.prepare(`
      SELECT * FROM subcategories ORDER BY sort_order ASC, id ASC
    `).all();

    const catsWithSubs = categories.map(c => ({
      ...c,
      is_active: Boolean(c.is_active),
      subcategories: subs.filter(s => s.category_id === c.id)
    }));

    const regions = db.prepare(`
      SELECT * FROM regions WHERE is_active = 1 ORDER BY sort_order ASC, id ASC
    `).all().map(r => ({ ...r, is_active: Boolean(r.is_active) }));

    const stats = {
      active_listings: db.prepare(`SELECT COUNT(*) as c FROM listings WHERE status = 'active'`).get().c,
      sold_listings: db.prepare(`SELECT COUNT(*) as c FROM listings WHERE status = 'sold'`).get().c,
      users_count: db.prepare(`SELECT COUNT(*) as c FROM users WHERE is_banned = 0`).get().c
    };

    return ctx.sendJson(200, { categories: catsWithSubs, regions, stats });
  }

  return false;
}

module.exports = handleMetaRoutes;
