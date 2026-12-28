const repo = require('../repo');
const { requireAuth } = require('../auth');
const { cleanText, VALID_REPORT_REASONS, httpError } = require('../validation');
const { checkRateLimit } = require('../ratelimit');

async function handleReportRoutes(ctx) {
  const { method, pathname, req, body } = ctx;

  if (method === 'POST' && pathname === '/api/reports') {
    const user = await requireAuth(req);
    const rl = checkRateLimit(`report:${user.id}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) throw httpError(429, 'أرسلت عدداً كبيراً من البلاغات، يرجى الانتظار قليلاً');

    const targetType = cleanText(body.target_type, 20);
    const targetId = cleanText(body.target_id, 80);
    const reason = cleanText(body.reason, 80);
    const details = cleanText(body.details || '', 500);

    if (!['listing', 'user'].includes(targetType)) throw httpError(400, 'نوع البلاغ غير صالح');
    if (!VALID_REPORT_REASONS.has(reason)) throw httpError(400, 'يرجى اختيار سبب واضح للبلاغ');

    if (targetType === 'listing') {
      if (!(await repo.getRawListing(targetId))) throw httpError(404, 'الإعلان غير موجود');
    } else {
      if (!(await repo.getUserById(targetId))) throw httpError(404, 'المستخدم غير موجود');
      if (targetId === user.id) throw httpError(400, 'لا يمكنك التبليغ عن نفسك');
    }

    const id = await repo.createReport({
      reporter_id: user.id, target_type: targetType, target_id: targetId, reason, details
    });
    return ctx.sendJson(201, { ok: true, id });
  }

  return false;
}

module.exports = handleReportRoutes;
