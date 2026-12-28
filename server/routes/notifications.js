const repo = require('../repo');
const { requireAuth } = require('../auth');

async function handleNotificationRoutes(ctx) {
  const { method, pathname, req } = ctx;

  if (method === 'GET' && pathname === '/api/notifications') {
    const user = await requireAuth(req);
    const notifications = await repo.listNotifications(user.id);
    return ctx.sendJson(200, { notifications });
  }

  if (method === 'POST' && pathname === '/api/notifications/read-all') {
    const user = await requireAuth(req);
    await repo.markAllNotificationsRead(user.id);
    return ctx.sendJson(200, { ok: true });
  }

  return false;
}

module.exports = handleNotificationRoutes;
