const { getDb } = require('../db');
const { requireAuth } = require('../auth');

async function handleNotificationRoutes(ctx) {
  const { method, pathname, req } = ctx;
  const db = getDb();

  if (method === 'GET' && pathname === '/api/notifications') {
    const user = requireAuth(req);
    const items = db.prepare(`
      SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40
    `).all(user.id).map(n => ({ ...n, is_read: Boolean(n.is_read) }));
    return ctx.sendJson(200, { notifications: items });
  }

  if (method === 'POST' && pathname === '/api/notifications/read-all') {
    const user = requireAuth(req);
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(user.id);
    return ctx.sendJson(200, { ok: true });
  }

  return false;
}

module.exports = handleNotificationRoutes;
