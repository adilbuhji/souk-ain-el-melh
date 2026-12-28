const repo = require('../repo');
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

    if (email && await repo.getUserByIdentifier('email', email)) {
      throw httpError(409, 'هذا البريد الإلكتروني مسجل مسبقاً');
    }
    if (phone && await repo.getUserByIdentifier('phone', phone)) {
      throw httpError(409, 'رقم الهاتف هذا مسجل مسبقاً');
    }

    let avatarUrl = null;
    if (body.avatar && typeof body.avatar === 'string' && body.avatar.startsWith('data:image/')) {
      avatarUrl = await saveDataUrlImage(body.avatar, 'avatars');
    }

    const userId = repo.uid('usr');
    const { hash, salt } = hashPassword(password);
    const user = await repo.createUser({
      id: userId, name, avatar_url: avatarUrl, email, phone,
      show_phone: showPhone, password_hash: hash, password_salt: salt, role: 'user', region
    });

    const session = await createSession(userId);
    setSessionCookie(res, session.token);
    return ctx.sendJson(201, { user: sanitizeUser(user, true), token: session.token });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const rl = checkRateLimit(`login:${clientIp}`, 15, 5 * 60 * 1000);
    if (!rl.allowed) throw httpError(429, 'محاولات دخول كثيرة، يرجى المحاولة بعد دقائق');

    const det = detectIdentifierType(body.identifier || body.email || body.phone);
    const password = String(body.password || '');
    if (!det.type || !password) {
      throw httpError(400, 'يرجى إدخال البريد الإلكتروني أو رقم الهاتف مع كلمة المرور');
    }

    const col = det.type === 'email' ? 'email' : 'phone';
    const user = await repo.getUserByIdentifier(col, det.value);
    if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
      throw httpError(401, 'بيانات الدخول غير صحيحة');
    }
    if (user.is_banned) {
      throw httpError(403, user.ban_reason ? `تم حظر حسابك: ${user.ban_reason}` : 'تم حظر هذا الحساب من قِبل الإدارة');
    }

    const session = await createSession(user.id);
    setSessionCookie(res, session.token);
    return ctx.sendJson(200, { user: sanitizeUser(user, true), token: session.token });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    await destroySession(extractToken(req));
    clearSessionCookie(res);
    return ctx.sendJson(200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const auth = await getAuthUser(req);
    if (!auth) return ctx.sendJson(200, { user: null });
    const unread = await repo.getUnreadCounts(auth.user.id);
    return ctx.sendJson(200, {
      user: sanitizeUser(auth.user, true),
      unread_messages: unread.messages,
      unread_notifications: unread.notifications
    });
  }

  if (method === 'PATCH' && pathname === '/api/auth/me') {
    const user = await requireAuth(req);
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
        const exists = await repo.getUserByIdentifier('phone', norm);
        if (exists && exists.id !== user.id) throw httpError(409, 'رقم الهاتف مستخدم في حساب آخر');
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
        const exists = await repo.getUserByIdentifier('email', cleaned);
        if (exists && exists.id !== user.id) throw httpError(409, 'البريد الإلكتروني مستخدم في حساب آخر');
        email = cleaned;
      }
    }

    let avatarUrl = user.avatar_url;
    if (body.remove_avatar) {
      await deleteLocalUpload(user.avatar_url);
      avatarUrl = null;
    } else if (body.avatar && typeof body.avatar === 'string' && body.avatar.startsWith('data:image/')) {
      const saved = await saveDataUrlImage(body.avatar, 'avatars');
      await deleteLocalUpload(user.avatar_url);
      avatarUrl = saved;
    }

    const updated = await repo.updateUser(user.id, {
      name, region, bio, phone, email, show_phone: showPhone, avatar_url: avatarUrl
    });
    return ctx.sendJson(200, { user: sanitizeUser(updated, true) });
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const user = await requireAuth(req);
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');
    if (!verifyPassword(currentPassword, user.password_hash, user.password_salt)) {
      throw httpError(400, 'كلمة المرور الحالية غير صحيحة');
    }
    if (newPassword.length < 6) {
      throw httpError(400, 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
    }
    const { hash, salt } = hashPassword(newPassword);
    await repo.updateUser(user.id, { password_hash: hash, password_salt: salt });
    return ctx.sendJson(200, { ok: true });
  }

  return false;
}

module.exports = handleAuthRoutes;
