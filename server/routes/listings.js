const repo = require('../repo');
const config = require('../config');
const { getAuthUser, requireAuth } = require('../auth');
const { cleanText, isValidPrice, VALID_CONDITIONS, httpError } = require('../validation');
const { saveDataUrlImage, deleteLocalUpload } = require('../uploads');
const { checkRateLimit } = require('../ratelimit');

async function handleListingsRoutes(ctx) {
  const { method, pathname, req, query, body } = ctx;
  const auth = await getAuthUser(req);
  const viewerId = auth ? auth.user.id : null;

  if (method === 'GET' && pathname === '/api/listings/home') {
    const region = cleanText(query.get('region') || '', 80);
    const data = await repo.getHomeListings(region, viewerId);
    return ctx.sendJson(200, data);
  }

  if (method === 'GET' && pathname === '/api/favorites') {
    const user = await requireAuth(req);
    const listings = await repo.getFavoriteListings(user.id);
    return ctx.sendJson(200, { listings });
  }

  if (method === 'GET' && pathname === '/api/listings/mine') {
    const user = await requireAuth(req);
    const listings = await repo.getUserListings(user.id, user.id, ['active', 'reserved', 'sold']);
    return ctx.sendJson(200, { listings });
  }

  if (method === 'GET' && pathname === '/api/listings') {
    const minPriceRaw = query.get('min_price');
    const maxPriceRaw = query.get('max_price');
    const condRaw = cleanText(query.get('condition') || '', 20);
    const filters = {
      q: cleanText(query.get('q') || '', 100),
      category: cleanText(query.get('category') || '', 60),
      subcategory: cleanText(query.get('subcategory') || '', 60),
      condition: VALID_CONDITIONS.has(condRaw) ? condRaw : null,
      region: cleanText(query.get('region') || '', 80),
      minPrice: minPriceRaw !== null && minPriceRaw !== '' && Number.isFinite(Number(minPriceRaw)) ? Math.max(0, Number(minPriceRaw)) : null,
      maxPrice: maxPriceRaw !== null && maxPriceRaw !== '' && Number.isFinite(Number(maxPriceRaw)) ? Math.max(0, Number(maxPriceRaw)) : null,
      sort: query.get('sort') || 'newest',
      featuredOnly: query.get('featured') === '1',
      limit: Math.min(60, Math.max(1, Number(query.get('limit')) || 24)),
      offset: Math.max(0, Number(query.get('offset')) || 0)
    };
    const { listings, total } = await repo.searchListings(filters, viewerId);
    return ctx.sendJson(200, { listings, total, limit: filters.limit, offset: filters.offset });
  }

  if (method === 'POST' && pathname === '/api/listings') {
    const user = await requireAuth(req);
    const rl = checkRateLimit(`post_listing:${user.id}`, 12, 10 * 60 * 1000);
    if (!rl.allowed) throw httpError(429, 'لقد نشرت عدداً كبيراً من الإعلانات مؤخراً، يرجى الانتظار قليلاً');

    const title = cleanText(body.title, 100);
    const description = cleanText(body.description, 2000);
    const extraDetails = cleanText(body.extra_details || '', 600);
    const condition = cleanText(body.condition, 20);
    const region = cleanText(body.region, 80) || user.region;
    const categoryId = Number(body.category_id);
    const subcategoryId = body.subcategory_id ? Number(body.subcategory_id) : null;
    const listingType = ['sale', 'free', 'barter'].includes(body.listing_type) ? body.listing_type : 'sale';
    const priceDzd = listingType === 'free' ? 0 : Math.round(Number(body.price_dzd));

    if (title.length < 3) throw httpError(400, 'عنوان الإعلان يجب أن يكون 3 أحرف على الأقل');
    if (description.length < 10) throw httpError(400, 'يرجى كتابة وصف مفصل للمنتج (10 أحرف على الأقل)');
    if (!isValidPrice(priceDzd)) throw httpError(400, 'يرجى إدخال سعر صحيح بالدينار الجزائري');
    if (!VALID_CONDITIONS.has(condition)) throw httpError(400, 'يرجى اختيار حالة المنتج');

    const cat = await repo.getCategoryById(categoryId);
    if (!cat || !cat.is_active) throw httpError(400, 'القسم المختار غير صالح');
    if (subcategoryId && !(await repo.getSubcategory(subcategoryId, categoryId))) {
      throw httpError(400, 'الفئة الفرعية لا تنتمي لهذا القسم');
    }

    const rawImages = Array.isArray(body.images) ? body.images : [];
    if (rawImages.length > config.MAX_IMAGES_PER_LISTING) {
      throw httpError(400, `الحد الأقصى للصور هو ${config.MAX_IMAGES_PER_LISTING} صور لكل إعلان`);
    }

    const savedUrls = [];
    try {
      for (const dataUrl of rawImages) {
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
          savedUrls.push(await saveDataUrlImage(dataUrl, 'listings'));
        }
      }
    } catch (err) {
      for (const u of savedUrls) await deleteLocalUpload(u);
      throw err;
    }

    const listing = await repo.createListing({
      id: repo.uid('lst'),
      user_id: user.id,
      category_id: categoryId,
      subcategory_id: subcategoryId,
      title,
      description,
      price_dzd: priceDzd,
      condition,
      region,
      extra_details: extraDetails,
      listing_type: listingType
    }, savedUrls);

    return ctx.sendJson(201, { listing });
  }

  const favMatch = pathname.match(/^\/api\/listings\/([^/]+)\/favorite$/);
  if (favMatch && method === 'POST') {
    const user = await requireAuth(req);
    const listingId = favMatch[1];
    const exists = await repo.getRawListing(listingId);
    if (!exists || exists.status === 'deleted') throw httpError(404, 'الإعلان غير موجود');
    const is_favorite = await repo.toggleFavorite(user.id, listingId);
    return ctx.sendJson(200, { is_favorite });
  }

  const itemMatch = pathname.match(/^\/api\/listings\/([^/]+)$/);
  if (itemMatch) {
    const listingId = itemMatch[1];

    if (method === 'GET') {
      const listing = await repo.getHydratedListing(listingId, viewerId, true);
      if (!listing || (listing.status === 'deleted' && (!auth || (auth.user.id !== listing.seller.id && auth.user.role !== 'admin')))) {
        throw httpError(404, 'الإعلان غير موجود أو تم حذفه');
      }
      const sellerStats = await repo.getSellerStats(listing.seller.id);
      Object.assign(listing.seller, sellerStats);

      let canRate = false;
      if (viewerId && viewerId !== listing.seller.id && listing.status === 'sold') {
        const hadChat = await repo.hasConversationOnListing(listingId, viewerId, listing.seller.id);
        const alreadyRated = await repo.hasRating(viewerId, listingId);
        canRate = Boolean(hadChat && !alreadyRated);
      }

      const isBlocked = viewerId && viewerId !== listing.seller.id
        ? await repo.isBlockedBy(viewerId, listing.seller.id)
        : false;
      const related = await repo.getRelatedListings(listing.category_id, listingId, viewerId);

      return ctx.sendJson(200, { listing, can_rate: canRate, is_blocked: isBlocked, related });
    }

    if (method === 'PATCH') {
      const user = await requireAuth(req);
      const existing = await repo.getRawListing(listingId);
      if (!existing || existing.status === 'deleted') throw httpError(404, 'الإعلان غير موجود');
      if (existing.user_id !== user.id && user.role !== 'admin') {
        throw httpError(403, 'لا تملك صلاحية تعديل هذا الإعلان');
      }

      const patch = {
        title: body.title !== undefined ? cleanText(body.title, 100) : existing.title,
        description: body.description !== undefined ? cleanText(body.description, 2000) : existing.description,
        extra_details: body.extra_details !== undefined ? cleanText(body.extra_details, 600) : existing.extra_details,
        price_dzd: body.price_dzd !== undefined ? Math.round(Number(body.price_dzd)) : existing.price_dzd,
        condition: body.condition !== undefined ? cleanText(body.condition, 20) : existing.condition,
        region: body.region !== undefined ? cleanText(body.region, 80) : existing.region,
        category_id: body.category_id !== undefined ? Number(body.category_id) : existing.category_id,
        subcategory_id: body.subcategory_id !== undefined ? (body.subcategory_id ? Number(body.subcategory_id) : null) : existing.subcategory_id,
        status: body.status !== undefined ? cleanText(body.status, 20) : existing.status
      };

      if (patch.title.length < 3) throw httpError(400, 'العنوان قصير جداً');
      if (patch.description.length < 10) throw httpError(400, 'الوصف قصير جداً');
      if (!isValidPrice(patch.price_dzd)) throw httpError(400, 'السعر غير صالح');
      if (!VALID_CONDITIONS.has(patch.condition)) throw httpError(400, 'حالة المنتج غير صالحة');
      if (!['active', 'reserved', 'sold'].includes(patch.status)) throw httpError(400, 'حالة الإعلان غير صالحة');

      if (!(await repo.getCategoryById(patch.category_id))) throw httpError(400, 'القسم غير صالح');
      if (patch.subcategory_id && !(await repo.getSubcategory(patch.subcategory_id, patch.category_id))) {
        throw httpError(400, 'الفئة الفرعية غير صالحة');
      }

      let imageChanges = null;
      if (Array.isArray(body.keep_image_ids) || Array.isArray(body.new_images)) {
        const currentImgs = await repo.getListingImages(listingId);
        const keepIds = Array.isArray(body.keep_image_ids) ? body.keep_image_ids.map(Number) : currentImgs.map(i => i.id);
        const newRaw = Array.isArray(body.new_images) ? body.new_images : [];
        if (keepIds.length + newRaw.length > config.MAX_IMAGES_PER_LISTING) {
          throw httpError(400, `الحد الأقصى للصور هو ${config.MAX_IMAGES_PER_LISTING} صور`);
        }
        const newUrls = [];
        for (const d of newRaw) {
          if (typeof d === 'string' && d.startsWith('data:image/')) {
            newUrls.push(await saveDataUrlImage(d, 'listings'));
          }
        }
        imageChanges = { keepIds, newUrls };
      }

      const listing = await repo.updateListing(listingId, patch, imageChanges, user.id);
      return ctx.sendJson(200, { listing });
    }

    if (method === 'DELETE') {
      const user = await requireAuth(req);
      const existing = await repo.getRawListing(listingId);
      if (!existing || existing.status === 'deleted') throw httpError(404, 'الإعلان غير موجود');
      if (existing.user_id !== user.id && user.role !== 'admin') {
        throw httpError(403, 'لا تملك صلاحية حذف هذا الإعلان');
      }
      await repo.softDeleteListing(listingId);
      return ctx.sendJson(200, { ok: true });
    }
  }

  return false;
}

module.exports = { handleListingsRoutes };
