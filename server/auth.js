const crypto = require('node:crypto');
const config = require('./config');
const { getDb } = require('./db');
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

function createSession(userId) {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`)
    .run(tokenHash, userId, expiresAt);
  return { token: rawToken, expiresAt };
}

function destroySession(rawToken) {
  if (!rawToken) return;
  const db = getDb();
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(sha256(rawToken));
}

function destroyAllUserSessions(userId) {
  const db = getDb();
  db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
}

function parseCookies(header) {
  const result = {};
  if (!header || typeof header !== 'string') return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

function extractToken(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[config.COOKIE_NAME] || null;
}

function setSessionCookie(res, token) {
  const maxAge = config.SESSION_TTL_DAYS * 24 * 60 * 60;
  const parts = [
    `${config.COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`
  ];
  if (config.COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  const parts = [
    `${config.COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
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

function getAuthUser(req) {
  const token = extractToken(req);
  if (!token) return null;
  const db = getDb();
  const row = db.prepare(`
    SELECT u.*, s.expires_at, s.token_hash
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(sha256(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(row.token_hash);
    return null;
  }
  if (row.is_banned) return null;
  return { user: row, token };
}

function requireAuth(req) {
  const auth = getAuthUser(req);
  if (!auth) throw httpError(401, 'يرجى تسجيل الدخول للمتابعة');
  return auth.user;
}

function requireAdmin(req) {
  const user = requireAuth(req);
  if (user.role !== 'admin') throw httpError(403, 'هذه الصفحة مخصصة لإدارة التطبيق فقط');
  return user;
}

function ensureAdminFromEnv() {
  const { name, identifier, password } = config.ADMIN_BOOTSTRAP;
  if (!identifier || !password) return;
  const { detectIdentifierType } = require('./validation');
  const { uid } = require('./db');
  const det = detectIdentifierType(identifier);
  if (!det.type || password.length < 8) return;
  const db = getDb();
  const col = det.type === 'email' ? 'email' : 'phone';
  const existing = db.prepare(`SELECT id, role FROM users WHERE ${col} = ?`).get(det.value);
  if (existing) {
    if (existing.role !== 'admin') {
      db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(existing.id);
    }
    return;
  }
  const { hash, salt } = hashPassword(password);
  db.prepare(`
    INSERT INTO users (id, name, ${col}, password_hash, password_salt, role, region)
    VALUES (?, ?, ?, ?, ?, 'admin', 'عين الملح - وسط المدينة')
  `).run(uid('usr'), name || 'مدير سوق عين الملح', det.value, hash, salt);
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
