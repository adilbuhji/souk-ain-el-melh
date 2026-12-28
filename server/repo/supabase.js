const crypto = require('node:crypto');
const sb = require('../supabase');
const { deleteLocalUpload } = require('../uploads');

function uid(prefix = '') {
  return (prefix ? prefix + '_' : '') + crypto.randomUUID();
}

function nowIso() {
  return new Date().toISOString();
}

async function hydrate(rows, viewerId = null) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const catIds = [...new Set(rows.map(r => r.category_id))];
  const subIds = [...new Set(rows.map(r => r.subcategory_id).filter(Boolean))];
  const sellerIds = [...new Set(rows.map(r => r.user_id))];

  const [imgs, cats, subs, sellers, favs] = await Promise.all([
    sb.select('listing_images', { listing_id: sb.encodeIn(ids), order: 'sort_order.asc,id.asc' }),
    catIds.length ? sb.select('categories', { id: sb.encodeIn(catIds) }) : [],
    subIds.length ? sb.select('subcategories', { id: sb.encodeIn(subIds) }) : [],
    sellerIds.length ? sb.select('users', { id: sb.encodeIn(sellerIds), select: 'id,name,avatar_url,region,created_at,show_phone,phone,is_banned' }) : [],
    viewerId ? sb.select('favorites', { user_id: `eq.${viewerId}`, listing_id: sb.encodeIn(ids), select: 'listing_id' }) : []
  ]);

  const imgMap = new Map();
  for (const img of imgs) {
    if (!imgMap.has(img.listing_id)) imgMap.set(img.listing_id, []);
    imgMap.get(img.listing_id).push({ id: img.id, url: img.url, sort_order: img.sort_order });
  }
  const catMap = new Map(cats.map(c => [c.id, c]));
  const subMap = new Map(subs.map(s => [s.id, s]));
  const sellerMap = new Map(sellers.map(s => [s.id, s]));
  const favSet = new Set(favs.map(f => f.listing_id));

  return rows.map(r => {
    const c = catMap.get(r.category_id) || {};
    const sc = r.subcategory_id ? subMap.get(r.subcategory_id) : null;
    const s = sellerMap.get(r.user_id) || {};
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      price_dzd: r.price_dzd,
      condition: r.condition,
      region: r.region,
      extra_details: r.extra_details || '',
      status: r.status,
      listing_type: r.listing_type || 'sale',
      is_featured: Boolean(r.is_featured),
      views_count: r.views_count,
      created_at: r.created_at,
      updated_at: r.updated_at,
      category_id: r.category_id,
      category_name: c.name_ar || '',
      category_slug: c.slug || '',
      subcategory_id: r.subcategory_id,
      subcategory_name: sc ? sc.name_ar : null,
      images: imgMap.get(r.id) || [],
      is_favorite: favSet.has(r.id),
      seller: {
        id: s.id || r.user_id,
        name: s.name || '',
        avatar_url: s.avatar_url || null,
        region: s.region || '',
        created_at: s.created_at || r.created_at,
        show_phone: Boolean(s.show_phone),
        phone: s.show_phone && s.phone ? s.phone : null
      }
    };
  });
}

async function getActiveSellerIds() {
  const users = await sb.select('users', { is_banned: 'eq.0', select: 'id' });
  return users.map(u => u.id);
}

module.exports = {
  init() {
    console.log('[DB] Using permanent Supabase PostgreSQL + Storage backend');
  },
  uid,

  // Users
  async getUserById(id) {
    return sb.selectOne('users', { id: `eq.${id}` });
  },
  async getUserByIdentifier(col, val) {
    return sb.selectOne('users', { [col]: `eq.${val}` });
  },
  async createUser(u) {
    return sb.insert('users', {
      id: u.id,
      name: u.name,
      avatar_url: u.avatar_url || null,
      email: u.email || null,
      phone: u.phone || null,
      show_phone: u.show_phone ? 1 : 0,
      password_hash: u.password_hash,
      password_salt: u.password_salt,
      role: u.role || 'user',
      region: u.region
    });
  },
  async updateUser(id, patch) {
    const rows = await sb.update('users', { id: `eq.${id}` }, patch);
    return rows[0] || this.getUserById(id);
  },

  // Sessions
  async createSession(tokenHash, userId, expiresAt) {
    await sb.insert('sessions', { token_hash: tokenHash, user_id: userId, expires_at: expiresAt });
  },
  async getSessionWithUser(tokenHash) {
    const sess = await sb.selectOne('sessions', { token_hash: `eq.${tokenHash}` });
    if (!sess) return null;
    const user = await this.getUserById(sess.user_id);
    if (!user) return null;
    return { ...user, expires_at: sess.expires_at, token_hash: sess.token_hash };
  },
  async deleteSession(tokenHash) {
    await sb.remove('sessions', { token_hash: `eq.${tokenHash}` });
  },
  async deleteUserSessions(userId) {
    await sb.remove('sessions', { user_id: `eq.${userId}` });
  },

  // Meta
  async getMeta() {
    const [cats, subs, regions, activeListings, soldListings, usersCount] = await Promise.all([
      sb.select('categories', { is_active: 'eq.1', order: 'sort_order.asc,id.asc' }),
      sb.select('subcategories', { order: 'sort_order.asc,id.asc' }),
      sb.select('regions', { is_active: 'eq.1', order: 'sort_order.asc,id.asc' }),
      sb.select('listings', { status: 'eq.active', select: 'category_id' }),
      sb.count('listings', { status: 'eq.sold' }),
      sb.count('users', { is_banned: 'eq.0' })
    ]);
    const catCountMap = new Map();
    for (const l of activeListings) {
      catCountMap.set(l.category_id, (catCountMap.get(l.category_id) || 0) + 1);
    }
    return {
      categories: cats.map(c => ({
        ...c,
        is_active: Boolean(c.is_active),
        active_count: catCountMap.get(c.id) || 0,
        subcategories: subs.filter(s => s.category_id === c.id)
      })),
      regions: regions.map(r => ({ ...r, is_active: Boolean(r.is_active) })),
      stats: {
        active_listings: activeListings.length,
        sold_listings: soldListings,
        users_count: usersCount
      }
    };
  },
  async getCategoryById(id) {
    return sb.selectOne('categories', { id: `eq.${id}` });
  },
  async getSubcategory(subId, catId) {
    return sb.selectOne('subcategories', { id: `eq.${subId}`, category_id: `eq.${catId}` });
  },

  // Listings
  async getHomeListings(region, viewerId) {
    const activeIds = await getActiveSellerIds();
    if (!activeIds.length) return { featured: [], most_viewed: [], latest: [] };
    const base = { user_id: sb.encodeIn(activeIds) };
    if (region && region !== 'all') base.region = `eq.${region}`;
    const [featured, mostViewed, latest] = await Promise.all([
      sb.select('listings', { ...base, status: 'eq.active', is_featured: 'eq.1', order: 'created_at.desc', limit: 8 }),
      sb.select('listings', { ...base, status: 'eq.active', order: 'views_count.desc,created_at.desc', limit: 8 }),
      sb.select('listings', { ...base, status: 'in.(active,reserved)', order: 'created_at.desc', limit: 12 })
    ]);
    const [hf, hm, hl] = await Promise.all([
      hydrate(featured, viewerId),
      hydrate(mostViewed, viewerId),
      hydrate(latest, viewerId)
    ]);
    return { featured: hf, most_viewed: hm, latest: hl };
  },
  async searchListings(f, viewerId) {
    const activeIds = await getActiveSellerIds();
    if (!activeIds.length) return { listings: [], total: 0 };
    const q = {
      status: 'in.(active,reserved)',
      user_id: sb.encodeIn(activeIds)
    };
    if (f.category && f.category !== 'all') {
      if (/^\d+$/.test(f.category)) q.category_id = `eq.${f.category}`;
      else {
        const c = await sb.selectOne('categories', { slug: `eq.${f.category}` });
        if (!c) return { listings: [], total: 0 };
        q.category_id = `eq.${c.id}`;
      }
    }
    if (f.subcategory && f.subcategory !== 'all') {
      if (/^\d+$/.test(f.subcategory)) q.subcategory_id = `eq.${f.subcategory}`;
      else {
        const sc = await sb.selectOne('subcategories', { slug: `eq.${f.subcategory}` });
        if (!sc) return { listings: [], total: 0 };
        q.subcategory_id = `eq.${sc.id}`;
      }
    }
    if (f.condition) q.condition = `eq.${f.condition}`;
    if (f.region && f.region !== 'all') q.region = `eq.${f.region}`;
    if (f.minPrice !== null) q.price_dzd = `gte.${f.minPrice}`;
    if (f.maxPrice !== null) {
      // Combine min & max safely via PostgREST `and` filter
      if (f.minPrice !== null) {
        delete q.price_dzd;
        q.and = `(price_dzd.gte.${f.minPrice},price_dzd.lte.${f.maxPrice})`;
      } else {
        q.price_dzd = `lte.${f.maxPrice}`;
      }
    }
    if (f.featuredOnly) q.is_featured = 'eq.1';
    if (f.q) {
      const safe = f.q.replace(/[(),*]/g, ' ').trim();
      if (safe) q.or = `(title.ilike.*${safe}*,description.ilike.*${safe}*)`;
    }

    let order = 'created_at.desc';
    if (f.sort === 'price_asc') order = 'price_dzd.asc,created_at.desc';
    if (f.sort === 'price_desc') order = 'price_dzd.desc,created_at.desc';
    if (f.sort === 'most_viewed') order = 'views_count.desc,created_at.desc';

    const [total, rows] = await Promise.all([
      sb.count('listings', q),
      sb.select('listings', { ...q, order, limit: f.limit, offset: f.offset })
    ]);
    return { listings: await hydrate(rows, viewerId), total };
  },
  async getFavoriteListings(userId) {
    const favs = await sb.select('favorites', { user_id: `eq.${userId}`, order: 'created_at.desc' });
    if (!favs.length) return [];
    const ids = favs.map(f => f.listing_id);
    const activeIds = await getActiveSellerIds();
    if (!activeIds.length) return [];
    const rows = await sb.select('listings', { id: sb.encodeIn(ids), user_id: sb.encodeIn(activeIds), status: 'neq.deleted' });
    const rowMap = new Map(rows.map(r => [r.id, r]));
    const ordered = ids.map(id => rowMap.get(id)).filter(Boolean);
    return hydrate(ordered, userId);
  },
  async getUserListings(userId, viewerId, statuses = ['active', 'reserved', 'sold']) {
    const rows = await sb.select('listings', { user_id: `eq.${userId}`, status: sb.encodeIn(statuses), order: 'created_at.desc' });
    return hydrate(rows, viewerId);
  },
  async getRawListing(id) {
    return sb.selectOne('listings', { id: `eq.${id}` });
  },
  async getHydratedListing(id, viewerId, incrementView = false) {
    const row = await sb.selectOne('listings', { id: `eq.${id}` });
    if (!row) return null;
    if (incrementView && (!viewerId || viewerId !== row.user_id)) {
      row.views_count = (row.views_count || 0) + 1;
      await sb.update('listings', { id: `eq.${id}` }, { views_count: row.views_count });
    }
    const [h] = await hydrate([row], viewerId);
    return h;
  },
  async getRelatedListings(categoryId, excludeId, viewerId) {
    const activeIds = await getActiveSellerIds();
    if (!activeIds.length) return [];
    const rows = await sb.select('listings', {
      category_id: `eq.${categoryId}`,
      id: `neq.${excludeId}`,
      user_id: sb.encodeIn(activeIds),
      status: 'eq.active',
      order: 'created_at.desc',
      limit: 4
    });
    return hydrate(rows, viewerId);
  },
  async createListing(data, imageUrls) {
    await sb.insert('listings', {
      id: data.id,
      user_id: data.user_id,
      category_id: data.category_id,
      subcategory_id: data.subcategory_id,
      title: data.title,
      description: data.description,
      price_dzd: data.price_dzd,
      condition: data.condition,
      region: data.region,
      extra_details: data.extra_details,
      status: 'active',
      listing_type: data.listing_type
    });
    if (imageUrls.length) {
      await sb.insert('listing_images', imageUrls.map((url, idx) => ({
        listing_id: data.id, url, sort_order: idx
      })));
    }
    return this.getHydratedListing(data.id, data.user_id, false);
  },
  async updateListing(id, patch, imageChanges = null, viewerId = null) {
    if (Object.keys(patch).length) {
      await sb.update('listings', { id: `eq.${id}` }, { ...patch, updated_at: nowIso() });
    }
    if (imageChanges) {
      const currentImgs = await sb.select('listing_images', { listing_id: `eq.${id}`, order: 'sort_order.asc,id.asc' });
      const keepIds = imageChanges.keepIds ? new Set(imageChanges.keepIds) : new Set(currentImgs.map(i => i.id));
      const kept = currentImgs.filter(i => keepIds.has(i.id));
      const removed = currentImgs.filter(i => !keepIds.has(i.id));
      for (const img of removed) {
        await sb.remove('listing_images', { id: `eq.${img.id}` });
        await deleteLocalUpload(img.url);
      }
      let order = 0;
      for (const img of kept) {
        await sb.update('listing_images', { id: `eq.${img.id}` }, { sort_order: order++ });
      }
      if (imageChanges.newUrls && imageChanges.newUrls.length) {
        await sb.insert('listing_images', imageChanges.newUrls.map(url => ({
          listing_id: id, url, sort_order: order++
        })));
      }
    }
    return this.getHydratedListing(id, viewerId, false);
  },
  async softDeleteListing(id) {
    await sb.update('listings', { id: `eq.${id}` }, { status: 'deleted', is_featured: 0, updated_at: nowIso() });
  },
  async getListingImages(id) {
    return sb.select('listing_images', { listing_id: `eq.${id}`, order: 'sort_order.asc,id.asc' });
  },
  async toggleFavorite(userId, listingId) {
    const existing = await sb.selectOne('favorites', { user_id: `eq.${userId}`, listing_id: `eq.${listingId}` });
    if (existing) {
      await sb.remove('favorites', { user_id: `eq.${userId}`, listing_id: `eq.${listingId}` });
      return false;
    }
    await sb.insert('favorites', { user_id: userId, listing_id: listingId });
    return true;
  },

  // Chat
  async getConversationsForUser(userId) {
    const convs = await sb.select('conversations', {
      or: `(buyer_id.eq.${userId},seller_id.eq.${userId})`,
      order: 'updated_at.desc'
    });
    if (!convs.length) return [];
    const listingIds = [...new Set(convs.map(c => c.listing_id))];
    const userIds = [...new Set(convs.flatMap(c => [c.buyer_id, c.seller_id]))];
    const convIds = convs.map(c => c.id);

    const [listings, imgs, users, msgs] = await Promise.all([
      sb.select('listings', { id: sb.encodeIn(listingIds), select: 'id,title,price_dzd,status' }),
      sb.select('listing_images', { listing_id: sb.encodeIn(listingIds), order: 'sort_order.asc,id.asc' }),
      sb.select('users', { id: sb.encodeIn(userIds), select: 'id,name,avatar_url,region' }),
      sb.select('messages', { conversation_id: sb.encodeIn(convIds), order: 'created_at.desc' })
    ]);

    const lMap = new Map(listings.map(l => [l.id, l]));
    const uMap = new Map(users.map(u => [u.id, u]));
    const imgMap = new Map();
    for (const im of imgs) if (!imgMap.has(im.listing_id)) imgMap.set(im.listing_id, im.url);

    const result = convs.map(c => {
      const l = lMap.get(c.listing_id) || {};
      const otherId = c.buyer_id === userId ? c.seller_id : c.buyer_id;
      const other = uMap.get(otherId) || {};
      const cMsgs = msgs.filter(m => m.conversation_id === c.id);
      const last = cMsgs[0] || null;
      const unread = cMsgs.filter(m => m.sender_id !== userId && !m.is_read).length;
      return {
        ...c,
        listing_title: l.title || '',
        listing_price: l.price_dzd || 0,
        listing_status: l.status || 'active',
        listing_image: imgMap.get(c.listing_id) || null,
        other_id: otherId,
        other_name: other.name || '',
        other_avatar: other.avatar_url || null,
        other_region: other.region || '',
        last_text: last ? last.text : null,
        last_image: last ? last.image_url : null,
        last_time: last ? last.created_at : null,
        last_sender_id: last ? last.sender_id : null,
        unread_count: unread
      };
    });
    result.sort((a, b) => new Date(b.last_time || b.updated_at) - new Date(a.last_time || a.updated_at));
    return result;
  },
  async getOrCreateConversation(listingId, buyerId, sellerId) {
    const existing = await sb.selectOne('conversations', {
      listing_id: `eq.${listingId}`, buyer_id: `eq.${buyerId}`, seller_id: `eq.${sellerId}`
    });
    if (existing) return existing;
    return sb.insert('conversations', { id: uid('cnv'), listing_id: listingId, buyer_id: buyerId, seller_id: sellerId });
  },
  async getConversationWithListing(convId) {
    const conv = await sb.selectOne('conversations', { id: `eq.${convId}` });
    if (!conv) return null;
    const [l, imgs] = await Promise.all([
      sb.selectOne('listings', { id: `eq.${conv.listing_id}`, select: 'id,title,price_dzd,status' }),
      sb.select('listing_images', { listing_id: `eq.${conv.listing_id}`, order: 'sort_order.asc,id.asc', limit: 1 })
    ]);
    return {
      ...conv,
      listing_title: l ? l.title : '',
      listing_price: l ? l.price_dzd : 0,
      listing_status: l ? l.status : 'active',
      listing_image: imgs[0] ? imgs[0].url : null
    };
  },
  async getMessagesAndMarkRead(convId, viewerId) {
    await sb.update('messages', { conversation_id: `eq.${convId}`, sender_id: `neq.${viewerId}`, is_read: 'eq.0' }, { is_read: 1 });
    const rows = await sb.select('messages', { conversation_id: `eq.${convId}`, order: 'created_at.asc' });
    return rows.map(m => ({ ...m, is_read: Boolean(m.is_read) }));
  },
  async createMessage(convId, senderId, text, imageUrl) {
    const msg = await sb.insert('messages', {
      id: uid('msg'),
      conversation_id: convId,
      sender_id: senderId,
      text,
      image_url: imageUrl,
      is_read: 0
    });
    await sb.update('conversations', { id: `eq.${convId}` }, { updated_at: nowIso() });
    return { ...msg, is_read: false };
  },
  async getUnreadCounts(userId) {
    const [convs, notifications] = await Promise.all([
      sb.select('conversations', { or: `(buyer_id.eq.${userId},seller_id.eq.${userId})`, select: 'id' }),
      sb.count('notifications', { user_id: `eq.${userId}`, is_read: 'eq.0' })
    ]);
    let messages = 0;
    if (convs.length) {
      messages = await sb.count('messages', {
        conversation_id: sb.encodeIn(convs.map(c => c.id)),
        sender_id: `neq.${userId}`,
        is_read: 'eq.0'
      });
    }
    return { messages, notifications };
  },
  async hasConversationOnListing(listingId, buyerId, sellerId) {
    const row = await sb.selectOne('conversations', {
      listing_id: `eq.${listingId}`, buyer_id: `eq.${buyerId}`, seller_id: `eq.${sellerId}`
    });
    return Boolean(row);
  },

  // Blocks
  async isBlockedEither(a, b) {
    const rows = await sb.select('blocks', {
      or: `(and(blocker_id.eq.${a},blocked_id.eq.${b}),and(blocker_id.eq.${b},blocked_id.eq.${a}))`,
      limit: 1
    });
    return rows.length > 0;
  },
  async isBlockedBy(blockerId, blockedId) {
    return Boolean(await sb.selectOne('blocks', { blocker_id: `eq.${blockerId}`, blocked_id: `eq.${blockedId}` }));
  },
  async toggleBlock(blockerId, blockedId) {
    const exists = await sb.selectOne('blocks', { blocker_id: `eq.${blockerId}`, blocked_id: `eq.${blockedId}` });
    if (exists) {
      await sb.remove('blocks', { blocker_id: `eq.${blockerId}`, blocked_id: `eq.${blockedId}` });
      return false;
    }
    await sb.insert('blocks', { blocker_id: blockerId, blocked_id: blockedId });
    return true;
  },
  async listBlocked(userId) {
    const rows = await sb.select('blocks', { blocker_id: `eq.${userId}`, order: 'created_at.desc' });
    if (!rows.length) return [];
    const users = await sb.select('users', { id: sb.encodeIn(rows.map(r => r.blocked_id)), select: 'id,name,avatar_url,region' });
    const uMap = new Map(users.map(u => [u.id, u]));
    return rows.map(r => {
      const u = uMap.get(r.blocked_id) || {};
      return { id: r.blocked_id, name: u.name || '', avatar_url: u.avatar_url || null, region: u.region || '', blocked_at: r.created_at };
    });
  },

  // Ratings
  async hasRating(buyerId, listingId) {
    return Boolean(await sb.selectOne('ratings', { buyer_id: `eq.${buyerId}`, listing_id: `eq.${listingId}` }));
  },
  async createRating(r) {
    const id = uid('rat');
    await sb.insert('ratings', { id, seller_id: r.seller_id, buyer_id: r.buyer_id, listing_id: r.listing_id, score: r.score, comment: r.comment });
    return id;
  },
  async getSellerStats(sellerId) {
    const [active_count, sold_count, ratings] = await Promise.all([
      sb.count('listings', { user_id: `eq.${sellerId}`, status: 'eq.active' }),
      sb.count('listings', { user_id: `eq.${sellerId}`, status: 'eq.sold' }),
      sb.select('ratings', { seller_id: `eq.${sellerId}`, select: 'score' })
    ]);
    const ratings_count = ratings.length;
    const avg_rating = ratings_count
      ? Number((ratings.reduce((sum, r) => sum + Number(r.score), 0) / ratings_count).toFixed(1))
      : null;
    return { active_count, sold_count, avg_rating, ratings_count };
  },
  async getSellerRatings(sellerId) {
    const rows = await sb.select('ratings', { seller_id: `eq.${sellerId}`, order: 'created_at.desc', limit: 30 });
    if (!rows.length) return [];
    const [buyers, listings] = await Promise.all([
      sb.select('users', { id: sb.encodeIn([...new Set(rows.map(r => r.buyer_id))]), select: 'id,name,avatar_url' }),
      sb.select('listings', { id: sb.encodeIn([...new Set(rows.map(r => r.listing_id))]), select: 'id,title' })
    ]);
    const bMap = new Map(buyers.map(b => [b.id, b]));
    const lMap = new Map(listings.map(l => [l.id, l]));
    return rows.map(r => {
      const b = bMap.get(r.buyer_id) || {};
      const l = lMap.get(r.listing_id) || {};
      return {
        id: r.id, score: r.score, comment: r.comment, created_at: r.created_at,
        buyer_name: b.name || '', buyer_avatar: b.avatar_url || null, listing_title: l.title || ''
      };
    });
  },

  // Notifications
  async createNotification(n) {
    await sb.insert('notifications', { id: uid('ntf'), user_id: n.user_id, type: n.type, title: n.title, body: n.body, link: n.link || '', is_read: 0 });
  },
  async listNotifications(userId) {
    const rows = await sb.select('notifications', { user_id: `eq.${userId}`, order: 'created_at.desc', limit: 40 });
    return rows.map(n => ({ ...n, is_read: Boolean(n.is_read) }));
  },
  async markAllNotificationsRead(userId) {
    await sb.update('notifications', { user_id: `eq.${userId}`, is_read: 'eq.0' }, { is_read: 1 });
  },

  // Reports
  async createReport(r) {
    const id = uid('rep');
    await sb.insert('reports', { id, reporter_id: r.reporter_id, target_type: r.target_type, target_id: r.target_id, reason: r.reason, details: r.details || '', status: 'open' });
    return id;
  },

  // Admin
  async getAdminStats() {
    const [
      users_total, users_banned, listings_total, listings_active,
      listings_sold, listings_featured, reports_open, messages_total,
      conversations_total, cats, allListings
    ] = await Promise.all([
      sb.count('users'),
      sb.count('users', { is_banned: 'eq.1' }),
      sb.count('listings', { status: 'neq.deleted' }),
      sb.count('listings', { status: 'eq.active' }),
      sb.count('listings', { status: 'eq.sold' }),
      sb.count('listings', { is_featured: 'eq.1', status: 'neq.deleted' }),
      sb.count('reports', { status: 'eq.open' }),
      sb.count('messages'),
      sb.count('conversations'),
      sb.select('categories', { order: 'sort_order.asc' }),
      sb.select('listings', { status: 'neq.deleted', select: 'category_id' })
    ]);
    const countMap = new Map();
    for (const l of allListings) countMap.set(l.category_id, (countMap.get(l.category_id) || 0) + 1);
    const by_category = cats.map(c => ({ name_ar: c.name_ar, count: countMap.get(c.id) || 0 })).sort((a, b) => b.count - a.count);
    return {
      stats: { users_total, users_banned, listings_total, listings_active, listings_sold, listings_featured, reports_open, messages_total, conversations_total },
      by_category
    };
  },
  async listUsersAdmin() {
    const [users, listings] = await Promise.all([
      sb.select('users', { order: 'created_at.desc' }),
      sb.select('listings', { status: 'neq.deleted', select: 'user_id,status' })
    ]);
    return users.map(u => {
      const ul = listings.filter(l => l.user_id === u.id);
      return { ...u, listings_count: ul.length, sold_count: ul.filter(l => l.status === 'sold').length };
    });
  },
  async listListingsAdmin() {
    const rows = await sb.select('listings', { status: 'neq.deleted', order: 'created_at.desc', limit: 200 });
    if (!rows.length) return [];
    const [cats, users, imgs, reps] = await Promise.all([
      sb.select('categories'),
      sb.select('users', { id: sb.encodeIn([...new Set(rows.map(r => r.user_id))]), select: 'id,name,is_banned' }),
      sb.select('listing_images', { listing_id: sb.encodeIn(rows.map(r => r.id)), order: 'sort_order.asc,id.asc' }),
      sb.select('reports', { target_type: 'eq.listing', status: 'eq.open', select: 'target_id' })
    ]);
    const cMap = new Map(cats.map(c => [c.id, c.name_ar]));
    const uMap = new Map(users.map(u => [u.id, u]));
    const imgMap = new Map();
    for (const im of imgs) if (!imgMap.has(im.listing_id)) imgMap.set(im.listing_id, im.url);
    return rows.map(r => {
      const u = uMap.get(r.user_id) || {};
      return {
        ...r,
        category_name: cMap.get(r.category_id) || '',
        seller_name: u.name || '',
        seller_banned: Boolean(u.is_banned),
        image_url: imgMap.get(r.id) || null,
        open_reports: reps.filter(rp => rp.target_id === r.id).length,
        is_featured: Boolean(r.is_featured)
      };
    });
  },
  async setListingFeatured(id, isFeatured) {
    await sb.update('listings', { id: `eq.${id}` }, { is_featured: isFeatured ? 1 : 0 });
  },
  async listReportsAdmin() {
    const rows = await sb.select('reports', { order: 'created_at.desc', limit: 200 });
    if (!rows.length) return [];
    const userIds = [...new Set([
      ...rows.map(r => r.reporter_id),
      ...rows.filter(r => r.target_type === 'user').map(r => r.target_id)
    ])];
    const listingIds = [...new Set(rows.filter(r => r.target_type === 'listing').map(r => r.target_id))];
    const [users, listings] = await Promise.all([
      userIds.length ? sb.select('users', { id: sb.encodeIn(userIds), select: 'id,name' }) : [],
      listingIds.length ? sb.select('listings', { id: sb.encodeIn(listingIds), select: 'id,title' }) : []
    ]);
    const uMap = new Map(users.map(u => [u.id, u.name]));
    const lMap = new Map(listings.map(l => [l.id, l.title]));
    return rows
      .map(r => ({
        ...r,
        reporter_name: uMap.get(r.reporter_id) || '',
        target_label: r.target_type === 'listing' ? (lMap.get(r.target_id) || r.target_id) : (uMap.get(r.target_id) || r.target_id)
      }))
      .sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1));
  },
  async updateReportAdmin(id, status, adminNote, resolvedAt) {
    await sb.update('reports', { id: `eq.${id}` }, { status, admin_note: adminNote, resolved_at: resolvedAt });
  },
  async listCategoriesAdmin() {
    const [cats, listings] = await Promise.all([
      sb.select('categories', { order: 'sort_order.asc,id.asc' }),
      sb.select('listings', { status: 'neq.deleted', select: 'category_id' })
    ]);
    return cats.map(c => ({
      ...c,
      is_active: Boolean(c.is_active),
      listings_count: listings.filter(l => l.category_id === c.id).length
    }));
  },
  async createCategoryAdmin(nameAr, slug, icon) {
    const exists = await sb.selectOne('categories', { slug: `eq.${slug}` });
    if (exists) return null;
    const all = await sb.select('categories', { select: 'sort_order' });
    const maxSort = all.reduce((m, c) => Math.max(m, c.sort_order || 0), 0);
    const created = await sb.insert('categories', { slug, name_ar: nameAr, icon, sort_order: maxSort + 1 });
    return created.id;
  },
  async updateCategoryAdmin(id, nameAr, isActive) {
    await sb.update('categories', { id: `eq.${id}` }, { name_ar: nameAr, is_active: isActive ? 1 : 0 });
  }
};
