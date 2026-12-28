const repo = require('../repo');
const { requireAuth } = require('../auth');
const { cleanText, httpError } = require('../validation');
const { saveDataUrlImage } = require('../uploads');
const { checkRateLimit } = require('../ratelimit');
const { pushToUser } = require('../realtime');

async function handleChatRoutes(ctx) {
  const { method, pathname, req, body } = ctx;

  if (method === 'GET' && pathname === '/api/conversations') {
    const user = await requireAuth(req);
    const conversations = await repo.getConversationsForUser(user.id);
    return ctx.sendJson(200, { conversations });
  }

  if (method === 'POST' && pathname === '/api/conversations') {
    const user = await requireAuth(req);
    const listingId = cleanText(body.listing_id, 80);
    const listing = await repo.getRawListing(listingId);
    if (!listing || listing.status === 'deleted') throw httpError(404, 'الإعلان غير موجود');
    if (listing.user_id === user.id) throw httpError(400, 'لا يمكنك مراسلة نفسك على إعلانك');

    const seller = await repo.getUserById(listing.user_id);
    if (!seller || seller.is_banned) throw httpError(403, 'حساب البائع غير متاح حالياً');
    if (await repo.isBlockedEither(user.id, seller.id)) {
      throw httpError(403, 'لا يمكن التواصل مع هذا المستخدم بسبب الحظر');
    }

    const conversation = await repo.getOrCreateConversation(listing.id, user.id, seller.id);
    return ctx.sendJson(200, { conversation });
  }

  const msgMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (msgMatch) {
    const convId = msgMatch[1];
    const user = await requireAuth(req);
    const conv = await repo.getConversationWithListing(convId);
    if (!conv) throw httpError(404, 'المحادثة غير موجودة');
    if (conv.buyer_id !== user.id && conv.seller_id !== user.id) {
      throw httpError(403, 'غير مسموح لك بالوصول إلى هذه المحادثة');
    }

    const otherId = conv.buyer_id === user.id ? conv.seller_id : conv.buyer_id;

    if (method === 'GET') {
      const messages = await repo.getMessagesAndMarkRead(convId, user.id);
      const otherRaw = await repo.getUserById(otherId);
      const other = otherRaw ? {
        id: otherRaw.id, name: otherRaw.name, avatar_url: otherRaw.avatar_url || null,
        region: otherRaw.region, is_banned: Boolean(otherRaw.is_banned)
      } : null;
      const blockedByMe = await repo.isBlockedBy(user.id, otherId);
      const blockedByOther = await repo.isBlockedBy(otherId, user.id);

      return ctx.sendJson(200, {
        conversation: { ...conv, other, blocked_by_me: blockedByMe, blocked_by_other: blockedByOther },
        messages
      });
    }

    if (method === 'POST') {
      const rl = checkRateLimit(`msg:${user.id}`, 25, 60 * 1000);
      if (!rl.allowed) throw httpError(429, 'أرسلت رسائل كثيرة بسرعة، يرجى الانتظار بضع ثوانٍ');

      if (await repo.isBlockedEither(user.id, otherId)) {
        throw httpError(403, 'لا يمكنك إرسال رسائل في هذه المحادثة بسبب الحظر');
      }

      const text = cleanText(body.text || '', 1500);
      let imageUrl = null;
      if (body.image && typeof body.image === 'string' && body.image.startsWith('data:image/')) {
        imageUrl = await saveDataUrlImage(body.image, 'chat');
      }
      if (!text && !imageUrl) throw httpError(400, 'يرجى كتابة رسالة أو إرفاق صورة');

      const message = await repo.createMessage(convId, user.id, text, imageUrl);
      await repo.createNotification({
        user_id: otherId,
        type: 'message',
        title: `رسالة جديدة من ${user.name}`,
        body: text ? text.slice(0, 70) : 'أرسل صورة',
        link: `#/chat/${convId}`
      });

      pushToUser(otherId, 'new_message', {
        conversation_id: convId,
        message,
        from_name: user.name,
        listing_title: conv.listing_title
      });
      pushToUser(user.id, 'new_message', { conversation_id: convId, message });

      return ctx.sendJson(201, { message });
    }
  }

  return false;
}

module.exports = handleChatRoutes;
