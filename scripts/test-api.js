/**
 * اختبار شامل (End-to-End) لجميع وظائف سوق عين الملح على قاعدة بيانات اختبار مؤقتة
 * يتم حذف قاعدة بيانات الاختبار تلقائياً بعد الانتهاء حتى تبقى قاعدة البيانات الفعلية نظيفة.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const TEST_PORT = 3457;
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB = path.join(__dirname, '..', 'data', 'test_souq.db');
const TEST_UPLOADS = path.join(__dirname, '..', 'uploads', '_test_tmp');

// Tiny valid 1x1 PNG
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function req(method, urlPath, body = null, token = null) {
  const headers = {};
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE + urlPath, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  let data = {};
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

function cleanupFiles() {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(TEST_DB + suffix); } catch {}
  }
  try { fs.rmSync(TEST_UPLOADS, { recursive: true, force: true }); } catch {}
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(BASE + '/api/meta');
      if (r.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Server did not start in time');
}

async function run() {
  cleanupFiles();
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB,
      UPLOADS_DIR: TEST_UPLOADS,
      ADMIN_NAME: 'مدير الاختبار',
      ADMIN_IDENTIFIER: 'admin@test.dz',
      ADMIN_PASSWORD: 'StrongAdminPassword123'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    await waitForServer();
    console.log('1) Checking /api/meta (10 categories + Ain El Melh regions)...');
    const meta = await req('GET', '/api/meta');
    assert.equal(meta.status, 200);
    assert.equal(meta.data.categories.length, 10, 'Expected 10 main categories');
    assert.ok(meta.data.regions.length >= 8, 'Expected Ain El Melh regions');
    const elec = meta.data.categories.find(c => c.slug === 'electronics');
    const phoneSub = elec.subcategories.find(s => s.slug === 'elec-phones');
    assert.ok(elec && phoneSub);

    console.log('2) Testing auth: register seller, buyer, intruder + privacy...');
    const sellerReg = await req('POST', '/api/auth/register', {
      name: 'بائع اختبار',
      identifier: '0661112233',
      password: 'Password123',
      region: 'عين الملح - حي المستقبل',
      show_phone: false
    });
    assert.equal(sellerReg.status, 201);
    const sellerToken = sellerReg.data.token;
    const sellerId = sellerReg.data.user.id;

    // Duplicate phone rejected
    const dupPhone = await req('POST', '/api/auth/register', {
      name: 'مكرر', identifier: '0661112233', password: 'Password123'
    });
    assert.equal(dupPhone.status, 409);

    const buyerReg = await req('POST', '/api/auth/register', {
      name: 'مشتري اختبار',
      identifier: 'buyer@test.dz',
      password: 'Password123',
      region: 'عين الملح - وسط المدينة'
    });
    assert.equal(buyerReg.status, 201);
    const buyerToken = buyerReg.data.token;

    const intruderReg = await req('POST', '/api/auth/register', {
      name: 'طرف ثالث',
      identifier: 'third@test.dz',
      password: 'Password123'
    });
    assert.equal(intruderReg.status, 201);
    const intruderToken = intruderReg.data.token;

    // Wrong password rejected
    const badLogin = await req('POST', '/api/auth/login', {
      identifier: 'buyer@test.dz', password: 'WrongPassword'
    });
    assert.equal(badLogin.status, 401);

    console.log('3) Testing listing creation with real image upload...');
    const created = await req('POST', '/api/listings', {
      title: 'هاتف مستعمل نظيف للاختبار',
      description: 'وصف تفصيلي للهاتف مع الشاحن الأصلي والعلبة في عين الملح',
      price_dzd: 25000,
      condition: 'good',
      category_id: elec.id,
      subcategory_id: phoneSub.id,
      region: 'عين الملح - حي المستقبل',
      images: [TINY_PNG]
    }, sellerToken);
    assert.equal(created.status, 201);
    const listingId = created.data.listing.id;
    assert.equal(created.data.listing.images.length, 1);

    // Check uploaded image is served
    const imgRes = await fetch(BASE + created.data.listing.images[0].url);
    assert.equal(imgRes.status, 200);
    assert.ok(imgRes.headers.get('content-type').includes('image/png'));

    console.log('4) Testing search, filters, view count & phone privacy...');
    const search = await req('GET', '/api/listings?q=هاتف&min_price=10000&max_price=30000&category=electronics');
    assert.equal(search.status, 200);
    assert.equal(search.data.listings.length, 1);

    const detail = await req('GET', `/api/listings/${listingId}`, null, buyerToken);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.listing.views_count, 1);
    assert.equal(detail.data.listing.seller.phone, null, 'Phone must stay hidden when show_phone is false');

    console.log('5) Testing favorites...');
    const favOn = await req('POST', `/api/listings/${listingId}/favorite`, null, buyerToken);
    assert.equal(favOn.data.is_favorite, true);
    const favList = await req('GET', '/api/favorites', null, buyerToken);
    assert.equal(favList.data.listings.length, 1);

    console.log('6) Testing private chat + privacy enforcement + image message...');
    const convRes = await req('POST', '/api/conversations', { listing_id: listingId }, buyerToken);
    assert.equal(convRes.status, 200);
    const convId = convRes.data.conversation.id;

    const sendMsg = await req('POST', `/api/conversations/${convId}/messages`, {
      text: 'السلام عليكم، هل الهاتف متوفر؟',
      image: TINY_PNG
    }, buyerToken);
    assert.equal(sendMsg.status, 201);
    assert.ok(sendMsg.data.message.image_url);

    // Intruder MUST be blocked from reading or sending to private chat
    const spyRead = await req('GET', `/api/conversations/${convId}/messages`, null, intruderToken);
    assert.equal(spyRead.status, 403, 'Private chat must reject 3rd-party reads');
    const spySend = await req('POST', `/api/conversations/${convId}/messages`, { text: 'تطفل' }, intruderToken);
    assert.equal(spySend.status, 403, 'Private chat must reject 3rd-party writes');

    // Seller sees unread count and reads thread
    const sellerMe = await req('GET', '/api/auth/me', null, sellerToken);
    assert.equal(sellerMe.data.unread_messages, 1);
    const sellerRead = await req('GET', `/api/conversations/${convId}/messages`, null, sellerToken);
    assert.equal(sellerRead.status, 200);
    assert.equal(sellerRead.data.messages.length, 1);

    console.log('7) Testing status change (sold) & verified post-sale rating...');
    const markSold = await req('PATCH', `/api/listings/${listingId}`, { status: 'sold' }, sellerToken);
    assert.equal(markSold.status, 200);
    assert.equal(markSold.data.listing.status, 'sold');

    // Non-buyer (intruder) CANNOT rate
    const fakeRate = await req('POST', '/api/ratings', { listing_id: listingId, score: 5 }, intruderToken);
    assert.equal(fakeRate.status, 403);

    // Real buyer CAN rate once
    const goodRate = await req('POST', '/api/ratings', {
      listing_id: listingId, score: 5, comment: 'تعامل صادق في عين الملح'
    }, buyerToken);
    assert.equal(goodRate.status, 201);
    const dupRate = await req('POST', '/api/ratings', { listing_id: listingId, score: 4 }, buyerToken);
    assert.equal(dupRate.status, 409);

    const sellerProfile = await req('GET', `/api/users/${sellerId}`);
    assert.equal(sellerProfile.data.seller.sold_count, 1);
    assert.equal(sellerProfile.data.seller.avg_rating, 5);

    console.log('8) Testing reports & Admin RBAC...');
    const reportRes = await req('POST', '/api/reports', {
      target_type: 'listing', target_id: listingId, reason: 'سبب آخر', details: 'بلاغ اختباري'
    }, buyerToken);
    assert.equal(reportRes.status, 201);

    // Normal user gets 403 on admin endpoints
    const nonAdmin = await req('GET', '/api/admin/stats', null, buyerToken);
    assert.equal(nonAdmin.status, 403, 'Non-admin must be blocked from admin API');

    const adminLogin = await req('POST', '/api/auth/login', {
      identifier: 'admin@test.dz', password: 'StrongAdminPassword123'
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    const admStats = await req('GET', '/api/admin/stats', null, adminToken);
    assert.equal(admStats.status, 200);
    assert.equal(admStats.data.stats.reports_open, 1);

    const feat = await req('PATCH', `/api/admin/listings/${listingId}/feature`, { is_featured: true }, adminToken);
    assert.equal(feat.data.is_featured, true);

    const resolveRep = await req('PATCH', `/api/admin/reports/${reportRes.data.id}`, { status: 'resolved' }, adminToken);
    assert.equal(resolveRep.status, 200);

    // Ban intruder -> sessions revoked immediately
    const banRes = await req('PATCH', `/api/admin/users/${intruderReg.data.user.id}/ban`, {
      is_banned: true, reason: 'حساب مخالف للاختبار'
    }, adminToken);
    assert.equal(banRes.data.is_banned, true);
    const bannedCheck = await req('GET', '/api/favorites', null, intruderToken);
    assert.equal(bannedCheck.status, 401, 'Banned user session must be revoked');

    console.log('\nALL E2E TESTS PASSED SUCCESSFULLY!');
  } finally {
    proc.kill('SIGTERM');
    await new Promise(r => setTimeout(r, 200));
    cleanupFiles();
  }
}

run().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
