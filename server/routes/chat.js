const { getDb, uid } = require('../db');
const { requireAuth } = require('../auth');
const { cleanText, httpError } = require('../validation');
const { saveDataUrlImage } = require('../uploads');
const { checkRateLimit } = require('../ratelimit');
const { pushToUser } = require('../realtime');

async function handleChatRoutes(ctx) {
  const { method, pathname, req, body } = ctx;
  const db = getDb();

  // GET /api/conversations — list user's private conversations only
  if (method === 'GET' && pathname === '/api/conversations') {
    const user = requireAuth(req);
    const rows = db.prepare(`
      SELECT c.*,
        l.title as listing_title, l.price_dzd as listing_price, l.status as listing_status,
        (SELECT url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC LIMIT 1) as listing_image,
        CASE WHEN c.buyer_id = ? THEN s.id ELSE b.id END as other_id,
        CASE WHEN c.buyer_id = ? THEN s.name ELSE b.name END as other_name,
        CASE WHEN c.buyer_id = ? THEN s.avatar_url ELSE b.avatar_url END as other_avatar,
        CASE WHEN c.buyer_id = ? THEN s.region ELSE b.region END as other_region,
        (SELECT text FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_text,
        (SELECT image_url FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_image,
        (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_time,
        (SELECT sender_id FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) as last_sender_id,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.is_read = 0) as unread_count
      FROM conversations c
      JOIN listings l ON l.id = c.listing_id
      JOIN users b ON b.id = c.buyer_id
      JOIN users s ON s.id = c.seller_id
      WHERE c.buyer_id = ? OR c.seller_id = ?
      ORDER BY COALESCE(last_time, c.updated_at) DESC
    `).all(user.id, user.id, user.id, user.id, user.id, user.id, user.id);

    return ctx.sendJson(200, { conversations: rows });
  }

  // POST /api/conversations — start or open existing conversation for a listing
  if (method === 'POST' && pathname === '/api/conversations') {
    const user = requireAuth(req);
    const listingId = cleanText(body.listing_id, 80);
    const listing = db.prepare("SELECT * FROM listings WHERE id = ? AND status != 'deleted'").get(listingId);
    if (!listing) throw httpError(404, 'الإعلان غير موجود');
    if (listing.user_id === user.id) {
      throw httpError(400, 'لا يمكنك مراسلة نفسك على إعلانك');
    }

    const seller = db.prepare('SELECT id, is_banned FROM users WHERE id = ?').get(listing.user_id);
    if (!seller || seller.is_banned) throw httpError(403, 'حساب البائع غير متاح حالياً');

    // Check blocks either direction
    const blocked = db.prepare(`
      SELECT 1 FROM blocks
      WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
    `).get(user.id, seller.id, seller.id, user.id);
    if (blocked) throw httpError(403, 'لا يمكن التواصل مع هذا المستخدم بسبب الحظر');

    let conv = db.prepare(`
      SELECT * FROM conversations WHERE listing_id = ? AND buyer_id = ? AND seller_id = ?
    `).get(listing.id, user.id, seller.id);

    if (!conv) {
      const id = uid('cnv');
      db.prepare(`
        INSERT INTO conversations (id, listing_id, buyer_id, seller_id) VALUES (?, ?, ?, ?)
      `).run(id, listing.id, user.id, seller.id);
      conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    }

    return ctx.sendJson(200, { conversation: conv });
  }

  // Match /api/conversations/:id/messages
  const msgMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (msgMatch) {
    const convId = msgMatch[1];
    const user = requireAuth(req);

    // STRICT PRIVACY: Only buyer_id or seller_id can ever read or send messages
    const conv = db.prepare(`
      SELECT c.*,
        l.title as listing_title, l.price_dzd as listing_price, l.status as listing_status,
        (SELECT url FROM listing_images li WHERE li.listing_id = l.id ORDER BY li.sort_order ASC LIMIT 1) as listing_image
      FROM conversations c
      JOIN listings l ON l.id = c.listing_id
      WHERE c.id = ?
    `).get(convId);

    if (!conv) throw httpError(404, 'المحادثة غير موجودة');
    if (conv.buyer_id !== user.id && conv.seller_id !== user.id) {
      throw httpError(403, 'غير مسموح لك بالوصول إلى هذه المحادثة');
    }

    const otherId = conv.buyer_id === user.id ? conv.seller_id : conv.buyer_id;

    // GET messages & mark incoming as read
    if (method === 'GET') {
      db.prepare(`
        UPDATE messages SET is_read = 1
        WHERE conversation_id = ? AND sender_id != ? AND is_read = 0
      `).run(convId, user.id);

      const other = db.prepare('SELECT id, name, avatar_url, region, is_banned FROM users WHERE id = ?').get(otherId);
      const messages = db.prepare(`
        SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC
      `).all(convId);

      const blockedByMe = Boolean(db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(user.id, otherId));
      const blockedByOther = Boolean(db.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').get(otherId, user.id));

      return ctx.sendJson(200, {
        conversation: {
          ...conv,
          other: other ? { ...other, is_banned: Boolean(other.is_banned) } : null,
          blocked_by_me: blockedByMe,
          blocked_by_other: blockedByOther
        },
        messages: messages.map(m => ({ ...m, is_read: Boolean(m.is_read) }))
      });
    }

    // POST send message (text and/or image)
    if (method === 'POST') {
      const rl = checkRateLimit(`msg:${user.id}`, 25, 60 * 1000);
      if (!rl.allowed) throw httpError(429, 'أرسلت رسائل كثيرة بسرعة، يرجى الانتظار بضع ثوانٍ');

      const blocked = db.prepare(`
        SELECT 1 FROM blocks
        WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
      `).get(user.id, otherId, otherId, user.id);
      if (blocked) throw httpError(403, 'لا يمكنك إرسال رسائل في هذه المحادثة بسبب الحظر');

      const text = cleanText(body.text || '', 1500);
      let imageUrl = null;
      if (body.image && typeof body.image === 'string' && body.image.startsWith('data:image/')) {
        imageUrl = saveDataUrlImage(body.image, 'chat');
      }

      if (!text && !imageUrl) {
        throw httpError(400, 'يرجى كتابة رسالة أو إرفاق صورة');
      }

      const msgId = uid('msg');
      db.prepare(`
        INSERT INTO messages (id, conversation_id, sender_id, text, image_url, is_read)
        VALUES (?, ?, ?, ?, ?, 0)
      `).run(msgId, convId, user.id, text, imageUrl);

      db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(convId);

      // Create notification for recipient
      const notifId = uid('ntf');
      const preview = text ? text.slice(0, 70) : 'أرسل صورة';
      db.prepare(`
        INSERT INTO notifications (id, user_id, type, title, body, link)
        VALUES (?, ?, 'message', ?, ?, ?)
      `).run(notifId, otherId, `رسالة جديدة من ${user.name}`, preview, `#/chat/${convId}`);

      const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
      const formatted = { ...msg, is_read: false };

      // Live push to recipient & other tabs of sender
      pushToUser(otherId, 'new_message', {
        conversation_id: convId,
        message: formatted,
        from_name: user.name,
        listing_title: conv.listing_title
      });
      pushToUser(user.id, 'new_message', {
        conversation_id: convId,
        message: formatted
      });

      return ctx.sendJson(201, { message: formatted });
    }
  }

  return false;
}

module.exports = handleChatRoutes;
