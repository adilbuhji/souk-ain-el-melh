/**
 * اختبار وضع Supabase (PostgREST + Storage) باستخدام خادم Supabase محاكي محلياً
 * للتأكد من سلامة كل رابط واستعلام وترويسة ورفع صور قبل النشر الفعلي على Render Free.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MOCK_PORT = 3498;
const APP_PORT = 3499;
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`;
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// Minimal in-memory PostgREST + Storage simulator
const tables = {
  regions: [{ id: 1, name: 'عين الملح - وسط المدينة', wilaya: 'المسيلة', is_active: 1, sort_order: 1 }],
  categories: [
    { id: 1, slug: 'women', name_ar: 'النساء', icon: 'women', sort_order: 1, is_active: 1 },
    { id: 2, slug: 'electronics', name_ar: 'الإلكترونيات', icon: 'electronics', sort_order: 5, is_active: 1 }
  ],
  subcategories: [
    { id: 1, category_id: 2, slug: 'elec-phones', name_ar: 'الهواتف', sort_order: 1 }
  ],
  users: [],
  sessions: [],
  listings: [],
  listing_images: [],
  favorites: [],
  conversations: [],
  messages: [],
  ratings: [],
  reports: [],
  blocks: [],
  notifications: []
};
const storageObjects = new Map();
let seqId = 100;

function matchCond(val, cond) {
  if (cond.startsWith('eq.')) return String(val) === cond.slice(3);
  if (cond.startsWith('neq.')) return String(val) !== cond.slice(4);
  if (cond.startsWith('gte.')) return Number(val) >= Number(cond.slice(4));
  if (cond.startsWith('lte.')) return Number(val) <= Number(cond.slice(4));
  if (cond.startsWith('in.(')) {
    const list = cond.slice(4, -1).split(',');
    return list.includes(String(val));
  }
  if (cond.startsWith('ilike.*')) {
    const needle = cond.slice(7, -1).toLowerCase();
    return String(val || '').toLowerCase().includes(needle);
  }
  return true;
}

function splitTopLevel(str) {
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of str) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

function evalExpr(row, expr) {
  if (expr.startsWith('and(')) {
    return splitTopLevel(expr.slice(4, -1)).every(p => evalExpr(row, p));
  }
  const dot = expr.indexOf('.');
  const field = expr.slice(0, dot);
  return matchCond(row[field], expr.slice(dot + 1));
}

function filterRows(rows, sp) {
  return rows.filter(row => {
    for (const [k, v] of sp.entries()) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
      if (k === 'or') {
        const inner = v.slice(1, -1);
        if (!splitTopLevel(inner).some(p => evalExpr(row, p))) return false;
      } else if (k === 'and') {
        const inner = v.slice(1, -1);
        if (!splitTopLevel(inner).every(p => evalExpr(row, p))) return false;
      } else {
        if (!matchCond(row[k], v)) return false;
      }
    }
    return true;
  });
}

function sortRows(rows, orderParam) {
  if (!orderParam) return rows;
  const specs = orderParam.split(',').map(s => s.split('.'));
  return [...rows].sort((a, b) => {
    for (const [col, dir] of specs) {
      const av = a[col] ?? '';
      const bv = b[col] ?? '';
      if (av < bv) return dir === 'desc' ? 1 : -1;
      if (av > bv) return dir === 'desc' ? -1 : 1;
    }
    return 0;
  });
}

function createMockSupabase() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, MOCK_URL);
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      // Verify service role headers
      if (req.headers.apikey !== 'test-service-key' && !url.pathname.startsWith('/storage/v1/object/public/')) {
        res.writeHead(401); res.end('Bad key'); return;
      }
      // Storage public GET
      if (req.method === 'GET' && url.pathname.startsWith('/storage/v1/object/public/')) {
        const key = url.pathname.slice('/storage/v1/object/public/'.length);
        const obj = storageObjects.get(key);
        if (!obj) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': obj.mime });
        res.end(obj.buf); return;
      }
      // Storage POST upload
      if (req.method === 'POST' && url.pathname.startsWith('/storage/v1/object/')) {
        const key = url.pathname.slice('/storage/v1/object/'.length);
        storageObjects.set(key, { buf, mime: req.headers['content-type'] || 'application/octet-stream' });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Key: key })); return;
      }
      // Storage DELETE
      if (req.method === 'DELETE' && url.pathname.startsWith('/storage/v1/object/')) {
        storageObjects.delete(url.pathname.slice('/storage/v1/object/'.length));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}'); return;
      }
      // PostgREST
      const table = url.pathname.replace(/^\/rest\/v1\//, '');
      const rows = tables[table];
      if (!rows) { res.writeHead(404); res.end('No table ' + table); return; }
      const matched = filterRows(rows, url.searchParams);

      if (req.method === 'HEAD') {
        res.writeHead(200, { 'content-range': `0-${Math.max(0, matched.length - 1)}/${matched.length}` });
        res.end(); return;
      }
      if (req.method === 'GET') {
        let out = sortRows(matched, url.searchParams.get('order'));
        const offset = Number(url.searchParams.get('offset') || 0);
        const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : out.length;
        out = out.slice(offset, offset + limit);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out)); return;
      }
      if (req.method === 'POST') {
        const data = JSON.parse(buf.toString('utf8'));
        const items = Array.isArray(data) ? data : [data];
        const inserted = items.map(it => {
          const row = { created_at: new Date().toISOString(), updated_at: new Date().toISOString(), views_count: 0, is_featured: 0, is_banned: 0, is_active: 1, is_read: 0, show_phone: 0, bio: '', extra_details: '', admin_note: '', ...it };
          if (['categories', 'subcategories', 'listing_images', 'regions'].includes(table) && row.id === undefined) row.id = ++seqId;
          rows.push(row);
          return row;
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(inserted)); return;
      }
      if (req.method === 'PATCH') {
        const patch = JSON.parse(buf.toString('utf8'));
        matched.forEach(r => Object.assign(r, patch));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(matched)); return;
      }
      if (req.method === 'DELETE') {
        tables[table] = rows.filter(r => !matched.includes(r));
        res.writeHead(204); res.end(); return;
      }
      res.writeHead(405); res.end();
    });
  });
}

async function api(method, p, body = null, token = null) {
  const headers = {};
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(APP_URL + p, { method, headers, body: body !== null ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

async function run() {
  const mock = createMockSupabase();
  await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      SUPABASE_URL: MOCK_URL,
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      SUPABASE_BUCKET: 'souq-uploads',
      ADMIN_NAME: 'مدير سحابي',
      ADMIN_IDENTIFIER: 'admin@cloud.dz',
      ADMIN_PASSWORD: 'CloudAdminPassword123'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  proc.stderr.on('data', d => { logs += d.toString(); });

  try {
    for (let i = 0; i < 40; i++) {
      try { if ((await fetch(APP_URL + '/api/meta')).ok) break; } catch {}
      await new Promise(r => setTimeout(r, 150));
    }

    const meta = await api('GET', '/api/meta');
    assert.equal(meta.status, 200);
    assert.equal(meta.data.categories.length, 2);

    const seller = await api('POST', '/api/auth/register', { name: 'بائع سحابي', identifier: '0665554433', password: 'Password123', show_phone: false });
    assert.equal(seller.status, 201);
    const buyer = await api('POST', '/api/auth/register', { name: 'مشتري سحابي', identifier: 'buyer@cloud.dz', password: 'Password123' });
    assert.equal(buyer.status, 201);
    const spy = await api('POST', '/api/auth/register', { name: 'متطفل', identifier: 'spy@cloud.dz', password: 'Password123' });
    assert.equal(spy.status, 201);

    // Create listing with image uploaded to Supabase Storage
    const created = await api('POST', '/api/listings', {
      title: 'هاتف في Supabase',
      description: 'منتج محفوظ بشكل دائم في السحابة المجانية مع الصورة',
      price_dzd: 18000,
      condition: 'good',
      category_id: 2,
      subcategory_id: 1,
      region: 'عين الملح - وسط المدينة',
      images: [TINY_PNG]
    }, seller.data.token);
    assert.equal(created.status, 201);
    const lid = created.data.listing.id;
    assert.ok(created.data.listing.images[0].url.includes('/storage/v1/object/public/souq-uploads/listings/'));
    const imgCheck = await fetch(created.data.listing.images[0].url);
    assert.equal(imgCheck.status, 200);

    // Search + price range + home
    const search = await api('GET', '/api/listings?q=Supabase&min_price=10000&max_price=20000');
    assert.equal(search.data.listings.length, 1);
    const home = await api('GET', '/api/listings/home');
    assert.equal(home.data.latest.length, 1);

    // Favorite + Chat + Privacy
    const fav = await api('POST', `/api/listings/${lid}/favorite`, null, buyer.data.token);
    assert.equal(fav.data.is_favorite, true);
    const conv = await api('POST', '/api/conversations', { listing_id: lid }, buyer.data.token);
    const cid = conv.data.conversation.id;
    const msg = await api('POST', `/api/conversations/${cid}/messages`, { text: 'مرحباً عبر Supabase', image: TINY_PNG }, buyer.data.token);
    assert.equal(msg.status, 201);
    assert.ok(msg.data.message.image_url.includes('/chat/'));
    const spyCheck = await api('GET', `/api/conversations/${cid}/messages`, null, spy.data.token);
    assert.equal(spyCheck.status, 403);

    // Unread count + Sold + Rating + Admin RBAC
    const sellerMe = await api('GET', '/api/auth/me', null, seller.data.token);
    assert.equal(sellerMe.data.unread_messages, 1);
    await api('PATCH', `/api/listings/${lid}`, { status: 'sold' }, seller.data.token);
    const rate = await api('POST', '/api/ratings', { listing_id: lid, score: 5, comment: 'ممتاز' }, buyer.data.token);
    assert.equal(rate.status, 201);

    const nonAdm = await api('GET', '/api/admin/stats', null, buyer.data.token);
    assert.equal(nonAdm.status, 403);
    const admLogin = await api('POST', '/api/auth/login', { identifier: 'admin@cloud.dz', password: 'CloudAdminPassword123' });
    assert.equal(admLogin.status, 200);
    const admStats = await api('GET', '/api/admin/stats', null, admLogin.data.token);
    assert.equal(admStats.data.stats.listings_sold, 1);
    assert.equal(admStats.data.stats.messages_total, 1);

    console.log('SUPABASE MODE E2E TESTS PASSED SUCCESSFULLY!');
  } finally {
    proc.kill('SIGTERM');
    mock.close();
    if (logs.trim()) console.error('SERVER STDERR:', logs);
  }
}

run().catch(err => { console.error('SUPABASE TEST FAILED:', err); process.exit(1); });
