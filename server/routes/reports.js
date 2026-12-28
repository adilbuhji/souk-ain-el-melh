const { getDb, uid } = require('../db');
const { requireAuth } = require('../auth');
const { cleanText, VALID_REPORT_REASONS, httpError } = require('../validation');
const { checkRateLimit } = require('../ratelimit');

async function handleReportRoutes(ctx) {
  const { method, pathname, req, body } = ctx;
  const db = getDb();

  if (method === 'POST' && pathname === '/api/reports') {
    const user = requireAuth(req);
    const rl = checkRateLimit(`report:${user.id}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) throw httpError(429, 'أرسلت عدداً كبيراً من البلاغات، يرجى الانتظار قليلاً');

    const targetType = cleanText(body.target_type, 20);
    const targetId = cleanText(body.target_id, 80);
    const reason = cleanText(body.reason, 80);
    const details = cleanText(body.details || '', 500);

    if (!['listing', 'user'].includes(targetType)) {
      throw httpError(400, 'نوع البلاغ غير صالح');
    }
    if (!VALID_REPORT_REASONS.has(reason)) {
      throw httpError(400, 'يرجى اختيار سبب واضح للبلاغ');
    }

    if (targetType === 'listing') {
      const exists = db.prepare('SELECT id FROM listings WHERE id = ?').get(targetId);
      if (!exists) throw httpError(404, 'الإعلان غير موجود');
    } else {
      const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
      if (!exists) throw httpError(404, 'المستخدم غير موجود');
      if (targetId === user.id) throw httpError(400, 'لا يمكنك التبليغ عن نفسك');
    }

    const id = uid('rep');
    db.prepare(`
      INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, user.id, targetType, targetId, reason, details);

    return ctx.sendJson(201, { ok: true, id });
  }

  return false;
}

module.exports = handleReportRoutes;
