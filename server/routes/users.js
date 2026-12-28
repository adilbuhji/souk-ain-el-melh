const repo = require('../repo');
const { getAuthUser, requireAuth, sanitizeUser } = require('../auth');
const { cleanText, httpError } = require('../validation');

async function handleUsersRoutes(ctx) {
  const { method, pathname, req, body } = ctx;
  const auth = await getAuthUser(req);
  const viewerId = auth ? auth.user.id : null;

  if (method === 'GET' && pathname === '/api/blocks') {
    const user = await requireAuth(req);
    const blocked = await repo.listBlocked(user.id);
    return ctx.sendJson(200, { blocked });
  }

  const blockMatch = pathname.match(/^\/api\/users\/([^/]+)\/block$/);
  if (blockMatch && method === 'POST') {
    const user = await requireAuth(req);
    const targetId = blockMatch[1];
    if (targetId === user.id) throw httpError(400, 'لا يمكنك حظر نفسك');
    if (!(await repo.getUserById(targetId))) throw httpError(404, 'المستخدم غير موجود');
    const blocked = await repo.toggleBlock(user.id, targetId);
    return ctx.sendJson(200, { blocked });
  }

  if (method === 'POST' && pathname === '/api/ratings') {
    const user = await requireAuth(req);
    const listingId = cleanText(body.listing_id, 80);
    const score = Number(body.score);
    const comment = cleanText(body.comment || '', 400);

    if (!Number.isInteger(score) || score < 1 || score > 5) {
      throw httpError(400, 'يرجى اختيار تقييم من 1 إلى 5 نجوم');
    }

    const listing = await repo.getRawListing(listingId);
    if (!listing) throw httpError(404, 'الإعلان غير موجود');
    if (listing.status !== 'sold') throw httpError(400, 'يمكن التقييم فقط بعد تحديد الإعلان كـ «تم البيع»');
    if (listing.user_id === user.id) throw httpError(400, 'لا يمكنك تقييم نفسك');

    if (!(await repo.hasConversationOnListing(listingId, user.id, listing.user_id))) {
      throw httpError(403, 'لا يمكن التقييم إلا لمن تواصل مع البائع حول هذا الإعلان');
    }
    if (await repo.hasRating(user.id, listingId)) {
      throw httpError(409, 'لقد قمت بتقييم هذه المعاملة مسبقاً');
    }

    const id = await repo.createRating({
      seller_id: listing.user_id, buyer_id: user.id, listing_id: listingId, score, comment
    });
    return ctx.sendJson(201, { ok: true, id });
  }

  const userMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userMatch && method === 'GET') {
    const targetId = userMatch[1];
    const row = await repo.getUserById(targetId);
    if (!row || row.is_banned) throw httpError(404, 'المستخدم غير موجود أو موقوف');

    const [stats, listings, ratings] = await Promise.all([
      repo.getSellerStats(targetId),
      repo.getUserListings(targetId, viewerId, ['active', 'reserved', 'sold']),
      repo.getSellerRatings(targetId)
    ]);
    const isBlocked = viewerId ? await repo.isBlockedBy(viewerId, targetId) : false;

    return ctx.sendJson(200, {
      seller: { ...sanitizeUser(row, false), ...stats },
      is_blocked: isBlocked,
      listings,
      ratings
    });
  }

  return false;
}

module.exports = handleUsersRoutes;
