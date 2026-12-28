const repo = require('../repo');
const { requireAdmin, destroyAllUserSessions, sanitizeUser } = require('../auth');
const { cleanText, httpError } = require('../validation');

async function handleAdminRoutes(ctx) {
  const { method, pathname, req, body } = ctx;
  if (!pathname.startsWith('/api/admin')) return false;

  const admin = await requireAdmin(req);

  if (method === 'GET' && pathname === '/api/admin/stats') {
    return ctx.sendJson(200, await repo.getAdminStats());
  }

  if (method === 'GET' && pathname === '/api/admin/users') {
    const rows = await repo.listUsersAdmin();
    return ctx.sendJson(200, {
      users: rows.map(r => ({
        ...sanitizeUser(r, true),
        listings_count: r.listings_count,
        sold_count: r.sold_count
      }))
    });
  }

  const banMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/ban$/);
  if (banMatch && method === 'PATCH') {
    const targetId = banMatch[1];
    if (targetId === admin.id) throw httpError(400, 'لا يمكنك حظر حساب المدير الخاص بك');
    const target = await repo.getUserById(targetId);
    if (!target) throw httpError(404, 'المستخدم غير موجود');
    if (target.role === 'admin') throw httpError(400, 'لا يمكن حظر حساب مدير آخر');

    const isBanned = body.is_banned ? 1 : 0;
    const reason = isBanned ? cleanText(body.reason || 'مخالفة شروط الاستخدام', 200) : null;
    await repo.updateUser(targetId, { is_banned: isBanned, ban_reason: reason });
    if (isBanned) await destroyAllUserSessions(targetId);
    return ctx.sendJson(200, { ok: true, is_banned: Boolean(isBanned) });
  }

  if (method === 'GET' && pathname === '/api/admin/listings') {
    return ctx.sendJson(200, { listings: await repo.listListingsAdmin() });
  }

  const featMatch = pathname.match(/^\/api\/admin\/listings\/([^/]+)\/feature$/);
  if (featMatch && method === 'PATCH') {
    const id = featMatch[1];
    const row = await repo.getRawListing(id);
    if (!row || row.status === 'deleted') throw httpError(404, 'الإعلان غير موجود');
    const next = body.is_featured !== undefined ? Boolean(body.is_featured) : !Boolean(row.is_featured);
    await repo.setListingFeatured(id, next);
    return ctx.sendJson(200, { ok: true, is_featured: next });
  }

  const delMatch = pathname.match(/^\/api\/admin\/listings\/([^/]+)$/);
  if (delMatch && method === 'DELETE') {
    await repo.softDeleteListing(delMatch[1]);
    return ctx.sendJson(200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/admin/reports') {
    return ctx.sendJson(200, { reports: await repo.listReportsAdmin() });
  }

  const repMatch = pathname.match(/^\/api\/admin\/reports\/([^/]+)$/);
  if (repMatch && method === 'PATCH') {
    const status = cleanText(body.status, 20);
    const adminNote = cleanText(body.admin_note || '', 300);
    if (!['open', 'reviewed', 'resolved', 'dismissed'].includes(status)) {
      throw httpError(400, 'حالة البلاغ غير صالحة');
    }
    const resolvedAt = ['resolved', 'dismissed'].includes(status) ? new Date().toISOString() : null;
    await repo.updateReportAdmin(repMatch[1], status, adminNote, resolvedAt);
    return ctx.sendJson(200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/admin/categories') {
    return ctx.sendJson(200, { categories: await repo.listCategoriesAdmin() });
  }

  if (method === 'POST' && pathname === '/api/admin/categories') {
    const nameAr = cleanText(body.name_ar, 50);
    const slug = cleanText(body.slug, 40).toLowerCase().replace(/[^a-z0-9-]/g, '-') || ('cat-' + Date.now());
    const icon = cleanText(body.icon || 'misc', 30);
    if (nameAr.length < 2) throw httpError(400, 'اسم القسم قصير جداً');
    const id = await repo.createCategoryAdmin(nameAr, slug, icon);
    if (id === null) throw httpError(409, 'المعرّف (slug) مستخدم لقسم آخر');
    return ctx.sendJson(201, { id });
  }

  const catMatch = pathname.match(/^\/api\/admin\/categories\/(\d+)$/);
  if (catMatch && method === 'PATCH') {
    const id = Number(catMatch[1]);
    const cat = await repo.getCategoryById(id);
    if (!cat) throw httpError(404, 'القسم غير موجود');
    const nameAr = body.name_ar !== undefined ? cleanText(body.name_ar, 50) : cat.name_ar;
    const isActive = body.is_active !== undefined ? Boolean(body.is_active) : Boolean(cat.is_active);
    await repo.updateCategoryAdmin(id, nameAr, isActive);
    return ctx.sendJson(200, { ok: true });
  }

  throw httpError(404, 'نقطة الإدارة غير موجودة');
}

module.exports = handleAdminRoutes;
