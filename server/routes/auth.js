const { getDb, uid } = require('../db');
const {
  hashPassword, verifyPassword, createSession, destroySession,
  extractToken, setSessionCookie, clearSessionCookie, sanitizeUser,
  getAuthUser, requireAuth
} = require('../auth');
const {
  cleanText, detectIdentifierType, isValidEmail, isValidPhone, normalizePhone, httpError
} = require('../validation');
const { saveDataUrlImage, deleteLocalUpload } = require('../uploads');
const { checkRateLimit } = require('../ratelimit');

async function handleAuthRoutes(ctx) {
  const { method, pathname, req, res, body, clientIp } = ctx;
  const db = getDb();

  // POST /api/auth/register
  if (method === 'POST' && pathname === '/api/auth/register') {
    const rl = checkRateLimit(`reg:${clientIp}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) throw httpError(429, 'محاولات كثيرة، يرجى الانتظار قليلاً');

    const name = cleanText(body.name, 50);
    const password = String(body.password || '');
    const region = cleanText(body.region, 80) || 'عين الملح - وسط المدينة';
    const rawIdentifier = cleanText(body.identifier || body.email || body.phone, 120);
    const showPhone = body.show_phone ? 1 : 0;

    if (name.length < 2) throw httpError(400, 'يرجى إدخال اسم أو لقب لا يقل عن حرفين');
    if (password.length < 6) throw httpError(400, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');

    const det = detectIdentifierType(rawIdentifier);
    if (!det.type) {
      throw httpError(400, 'يرجى إدخال بريد إلكتروني صحيح أو رقم هاتف جزائري صحيح (مثال: 0661234567)');
    }

    let email = det.type === 'email' ? det.value : null;
    let phone = det.type === 'phone' ? det.value : null;

    if (body.email && !email) {
      const e = cleanText(body.email, 120).toLowerCase();
      if (!isValidEmail(e)) throw httpError(400, 'صيغة البريد الإلكتروني غير صحيحة');
      email = e;
    }
    if (body.phone && !phone) {
      const p = normalizePhone(body.phone);
      if (!isValidPhone(p)) throw httpError(400, 'صيغة رقم الهاتف غير صحيحة');
      phone = p;
    }

    if (email && db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      throw httpError(409, 'هذا البريد الإلكتروني مسجل مسبقاً');
    }
    if (phone && db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)) {
      throw httpError(409, 'رقم الهاتف هذا مسجل مسبقاً');
    }

    let avatarUrl = null;
    if (body.avatar && typeof body.avatar === 'string' && body.avatar.startsWith('data:image/')) {
      avatarUrl = saveDataUrlImage(body.avatar, 'avatars');
    }

    const userId = uid('usr');
    const { hash, salt } = hashPassword(password);
    db.prepare(`
      INSERT INTO users (id, name, avatar_url, email, phone, show_phone, password_hash, password_salt, role, region)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)
    `).run(userId, name, avatarUrl, email, phone, showPhone, hash, salt, region);

    const session = createSession(userId);
    setSessionCookie(res, session.token);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return ctx.sendJson(201, { user: sanitizeUser(user, true), token: session.token });
  }

  // POST /api/auth/login
  if (method === 'POST' && pathname === '/api/auth/login') {
    const rl = checkRateLimit(`login:${clientIp}`, 15, 5 * 60 * 1000);
    if (!rl.allowed) throw httpError(429, 'محاولات دخول كثيرة، يرجى المحاولة بعد دقائق');

    const det = detectIdentifierType(body.identifier || body.email || body.phone);
    const password = String(body.password || '');
    if (!det.type || !password) {
      throw httpError(400, 'يرجى إدخال البريد الإلكتروني أو رقم الهاتف مع كلمة المرور');
    }

    const col = det.type === 'email' ? 'email' : 'phone';
    const user = db.prepare(`SELECT * FROM users WHERE ${col} = ?`).get(det.value);
    if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
      throw httpError(401, 'بيانات الدخول غير صحيحة');
    }
    if (user.is_banned) {
      throw httpError(403, user.ban_reason ? `تم حظر حسابك: ${user.ban_reason}` : 'تم حظر هذا الحساب من قِبل الإدارة');
    }

    const session = createSession(user.id);
    setSessionCookie(res, session.token);
    return ctx.sendJson(200, { user: sanitizeUser(user, true), token: session.token });
  }

  // POST /api/auth/logout
  if (method === 'POST' && pathname === '/api/auth/logout') {
    destroySession(extractToken(req));
    clearSessionCookie(res);
    return ctx.sendJson(200, { ok: true });
  }

  // GET /api/auth/me
  if (method === 'GET' && pathname === '/api/auth/me') {
    const auth = getAuthUser(req);
    if (!auth) return ctx.sendJson(200, { user: null });
    const unreadRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM messages m
      JOIN conversations c ON c.id = m.conversation_id
      WHERE (c.buyer_id = ? OR c.seller_id = ?) AND m.sender_id != ? AND m.is_read = 0
    `).get(auth.user.id, auth.user.id, auth.user.id);
    const notifRow = db.prepare(`
      SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0
    `).get(auth.user.id);
    return ctx.sendJson(200, {
      user: sanitizeUser(auth.user, true),
      unread_messages: unreadRow ? unreadRow.cnt : 0,
      unread_notifications: notifRow ? notifRow.cnt : 0
    });
  }

  // PATCH /api/auth/me
  if (method === 'PATCH' && pathname === '/api/auth/me') {
    const user = requireAuth(req);
    const name = body.name !== undefined ? cleanText(body.name, 50) : user.name;
    const region = body.region !== undefined ? cleanText(body.region, 80) : user.region;
    const bio = body.bio !== undefined ? cleanText(body.bio, 300) : user.bio;
    const showPhone = body.show_phone !== undefined ? (body.show_phone ? 1 : 0) : user.show_phone;

    if (name.length < 2) throw httpError(400, 'الاسم يجب أن يكون حرفين على الأقل');

    let phone = user.phone;
    if (body.phone !== undefined) {
      const cleaned = cleanText(body.phone, 30);
      if (!cleaned) {
        if (!user.email) throw httpError(400, 'لا يمكن حذف الهاتف بدون وجود بريد إلكتروني مرتبط بالحساب');
        phone = null;
      } else {
        const norm = normalizePhone(cleaned);
        if (!isValidPhone(norm)) throw httpError(400, 'رقم الهاتف غير صالح');
        const exists = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(norm, user.id);
        if (exists) throw httpError(409, 'رقم الهاتف مستخدم في حساب آخر');
        phone = norm;
      }
    }

    let email = user.email;
    if (body.email !== undefined) {
      const cleaned = cleanText(body.email, 120).toLowerCase();
      if (!cleaned) {
        if (!phone) throw httpError(400, 'لا يمكن حذف البريد الإلكتروني بدون وجود رقم هاتف مرتبط بالحساب');
        email = null;
      } else {
        if (!isValidEmail(cleaned)) throw httpError(400, 'البريد الإلكتروني غير صالح');
        const exists = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(cleaned, user.id);
        if (exists) throw httpError(409, 'البريد الإلكتروني مستخدم في حساب آخر');
        email = cleaned;
      }
    }

    let avatarUrl = user.avatar_url;
    if (body.remove_avatar) {
      deleteLocalUpload(user.avatar_url);
      avatarUrl = null;
    } else if (body.avatar && typeof body.avatar === 'string' && body.avatar.startsWith('data:image/')) {
      const saved = saveDataUrlImage(body.avatar, 'avatars');
      deleteLocalUpload(user.avatar_url);
      avatarUrl = saved;
    }

    db.prepare(`
      UPDATE users SET name = ?, region = ?, bio = ?, phone = ?, email = ?, show_phone = ?, avatar_url = ?
      WHERE id = ?
    `).run(name, region, bio, phone, email, showPhone, avatarUrl, user.id);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    return ctx.sendJson(200, { user: sanitizeUser(updated, true) });
  }

  // POST /api/auth/change-password
  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const user = requireAuth(req);
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');
    if (!verifyPassword(currentPassword, user.password_hash, user.password_salt)) {
      throw httpError(400, 'كلمة المرور الحالية غير صحيحة');
    }
    if (newPassword.length < 6) {
      throw httpError(400, 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
    }
    const { hash, salt } = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, user.id);
    return ctx.sendJson(200, { ok: true });
  }

  return false;
}

module.exports = handleAuthRoutes;
