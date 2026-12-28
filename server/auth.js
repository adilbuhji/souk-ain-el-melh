const crypto = require('node:crypto');
const config = require('./config');
const repo = require('./repo');
const { httpError } = require('./validation');

function hashPassword(password, salt = null) {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { hash: derived, salt: usedSalt };
}

function verifyPassword(password, storedHash, storedSalt) {
  if (!password || !storedHash || !storedSalt) return false;
  const derived = crypto.scryptSync(password, storedSalt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

async function createSession(userId) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await repo.createSession(tokenHash, userId, expiresAt);
  return { token: rawToken, expiresAt };
}

async function destroySession(rawToken) {
  if (!rawToken) return;
  await repo.deleteSession(sha256(rawToken));
}

async function destroyAllUserSessions(userId) {
  await repo.deleteUserSessions(userId);
}

function parseCookies(header) {
  const result = {};
  if (!header || typeof header !== 'string') return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    result[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return result;
}

function extractToken(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req.headers.cookie);
  return cookies[config.COOKIE_NAME] || null;
}

function setSessionCookie(res, token) {
  const maxAge = config.SESSION_TTL_DAYS * 24 * 60 * 60;
  const parts = [`${config.COOKIE_NAME}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (config.COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  const parts = [`${config.COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (config.COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function sanitizeUser(row, includePrivate = false) {
  if (!row) return null;
  const base = {
    id: row.id,
    name: row.name,
    avatar_url: row.avatar_url || null,
    region: row.region,
    bio: row.bio || '',
    role: row.role,
    is_banned: Boolean(row.is_banned),
    created_at: row.created_at
  };
  if (includePrivate) {
    base.email = row.email || null;
    base.phone = row.phone || null;
    base.show_phone = Boolean(row.show_phone);
    base.ban_reason = row.ban_reason || null;
  } else if (row.show_phone && row.phone) {
    base.phone = row.phone;
    base.show_phone = true;
  } else {
    base.show_phone = false;
  }
  return base;
}

async function getAuthUser(req) {
  const token = extractToken(req);
  if (!token) return null;
  const row = await repo.getSessionWithUser(sha256(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await repo.deleteSession(row.token_hash);
    return null;
  }
  if (row.is_banned) return null;
  return { user: row, token };
}

async function requireAuth(req) {
  const auth = await getAuthUser(req);
  if (!auth) throw httpError(401, 'يرجى تسجيل الدخول للمتابعة');
  return auth.user;
}

async function requireAdmin(req) {
  const user = await requireAuth(req);
  if (user.role !== 'admin') throw httpError(403, 'هذه الصفحة مخصصة لإدارة التطبيق فقط');
  return user;
}

async function ensureAdminFromEnv() {
  const { name, identifier, password } = config.ADMIN_BOOTSTRAP;
  if (!identifier || !password) return;
  const { detectIdentifierType } = require('./validation');
  const det = detectIdentifierType(identifier);
  if (!det.type || password.length < 8) return;
  const col = det.type === 'email' ? 'email' : 'phone';
  const existing = await repo.getUserByIdentifier(col, det.value);
  if (existing) {
    if (existing.role !== 'admin') await repo.updateUser(existing.id, { role: 'admin' });
    return;
  }
  const { hash, salt } = hashPassword(password);
  await repo.createUser({
    id: repo.uid('usr'),
    name: name || 'مدير سوق عين الملح',
    [col]: det.value,
    password_hash: hash,
    password_salt: salt,
    role: 'admin',
    region: 'عين الملح - وسط المدينة'
  });
  console.log('[ADMIN] Initial admin account created from environment variables.');
}

module.exports = {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  destroyAllUserSessions,
  extractToken,
  setSessionCookie,
  clearSessionCookie,
  sanitizeUser,
  getAuthUser,
  requireAuth,
  requireAdmin,
  ensureAdminFromEnv
};
