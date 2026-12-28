// Minimal zero-dependency Supabase PostgREST + Storage client (Node 22 built-in fetch)
const config = require('./config');
const { httpError } = require('./validation');

function baseHeaders(extra = {}) {
  const key = config.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, ...extra };
  // New Supabase secret keys (sb_secret_*) are not JWTs and must only be sent in `apikey`
  if (!key.startsWith('sb_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

function buildQuery(table, query = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    sp.append(k, String(v));
  }
  const qs = sp.toString();
  return `${config.SUPABASE_URL}/rest/v1/${table}${qs ? '?' + qs : ''}`;
}

async function sbRequest(method, table, { query, body, prefer, headers } = {}) {
  const url = buildQuery(table, query);
  const h = baseHeaders({
    Accept: 'application/json',
    ...headers
  });
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (prefer) h.Prefer = prefer;

  const res = await fetch(url, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  if (res.status === 204) return null;
  const text = await res.text();
  let json = null;
  if (text) {
    try { json = JSON.parse(text); } catch { json = text; }
  }
  if (!res.ok) {
    const msg = json && typeof json === 'object' ? (json.message || json.error || JSON.stringify(json)) : text;
    if (res.status === 409 || (json && json.code === '23505')) {
      throw httpError(409, 'البيانات مسجلة مسبقاً');
    }
    console.error('[SUPABASE REST ERROR]', method, table, res.status, msg);
    throw httpError(500, 'تعذر الوصول إلى قاعدة البيانات السحابية');
  }
  return json;
}

async function select(table, query = {}) {
  return (await sbRequest('GET', table, { query })) || [];
}

async function selectOne(table, query = {}) {
  const rows = await select(table, { ...query, limit: 1 });
  return rows[0] || null;
}

async function count(table, query = {}) {
  const url = buildQuery(table, { ...query, select: '*' });
  const res = await fetch(url, {
    method: 'HEAD',
    headers: baseHeaders({ Prefer: 'count=exact' })
  });
  if (!res.ok) {
    console.error('[SUPABASE COUNT ERROR]', table, res.status);
    return 0;
  }
  const range = res.headers.get('content-range') || '';
  const slash = range.indexOf('/');
  const total = slash !== -1 ? Number(range.slice(slash + 1)) : 0;
  return Number.isFinite(total) ? total : 0;
}

async function insert(table, data) {
  const rows = await sbRequest('POST', table, {
    body: data,
    prefer: 'return=representation'
  });
  return Array.isArray(rows) ? (Array.isArray(data) ? rows : rows[0]) : rows;
}

async function update(table, query, data) {
  const rows = await sbRequest('PATCH', table, {
    query,
    body: data,
    prefer: 'return=representation'
  });
  return rows || [];
}

async function remove(table, query) {
  await sbRequest('DELETE', table, { query });
  return true;
}

async function uploadStorage(objectPath, buffer, contentType) {
  const url = `${config.SUPABASE_URL}/storage/v1/object/${encodeURIComponent(config.SUPABASE_BUCKET)}/${objectPath}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: baseHeaders({
      'Content-Type': contentType,
      'x-upsert': 'false'
    }),
    body: buffer
  });
  if (!res.ok) {
    const errText = await res.text();
    console.error('[SUPABASE STORAGE UPLOAD ERROR]', res.status, errText);
    throw httpError(500, 'تعذر حفظ الصورة في التخزين السحابي');
  }
  return `${config.SUPABASE_URL}/storage/v1/object/public/${encodeURIComponent(config.SUPABASE_BUCKET)}/${objectPath}`;
}

async function deleteStorageByUrl(publicUrl) {
  if (!publicUrl || !config.USE_SUPABASE) return;
  const prefix = `${config.SUPABASE_URL}/storage/v1/object/public/${encodeURIComponent(config.SUPABASE_BUCKET)}/`;
  if (!publicUrl.startsWith(prefix)) return;
  const objectPath = publicUrl.slice(prefix.length);
  const url = `${config.SUPABASE_URL}/storage/v1/object/${encodeURIComponent(config.SUPABASE_BUCKET)}/${objectPath}`;
  try {
    await fetch(url, { method: 'DELETE', headers: baseHeaders() });
  } catch {}
}

function encodeIn(ids) {
  const clean = ids.filter(Boolean).map(x => String(x).replace(/[(),]/g, ''));
  return `in.(${clean.join(',')})`;
}

module.exports = {
  select,
  selectOne,
  count,
  insert,
  update,
  remove,
  uploadStorage,
  deleteStorageByUrl,
  encodeIn
};
