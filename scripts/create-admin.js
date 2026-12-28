/**
 * أداة إنشاء أو ترقية حساب مدير (Admin) بأمان من سطر الأوامر:
 * node scripts/create-admin.js "اسم المدير" "admin@example.com" "StrongPass123"
 */
const { getDb, uid } = require('../server/db');
const { hashPassword } = require('../server/auth');
const { detectIdentifierType } = require('../server/validation');

const [, , nameArg, idArg, passArg] = process.argv;

if (!nameArg || !idArg || !passArg) {
  console.error('الاستخدام: node scripts/create-admin.js "اسم المدير" "البريد أو الهاتف" "كلمة المرور"');
  process.exit(1);
}
if (passArg.length < 8) {
  console.error('كلمة المرور يجب أن تكون 8 أحرف على الأقل لحساب المدير');
  process.exit(1);
}

const det = detectIdentifierType(idArg);
if (!det.type) {
  console.error('يرجى إدخال بريد إلكتروني صحيح أو رقم هاتف جزائري صحيح');
  process.exit(1);
}

const db = getDb();
const col = det.type === 'email' ? 'email' : 'phone';
const existing = db.prepare(`SELECT id FROM users WHERE ${col} = ?`).get(det.value);

if (existing) {
  const { hash, salt } = hashPassword(passArg);
  db.prepare(`UPDATE users SET role = 'admin', is_banned = 0, name = ?, password_hash = ?, password_salt = ? WHERE id = ?`)
    .run(nameArg.trim(), hash, salt, existing.id);
  console.log(`تمت ترقية الحساب (${det.value}) إلى مدير بنجاح.`);
} else {
  const { hash, salt } = hashPassword(passArg);
  db.prepare(`
    INSERT INTO users (id, name, ${col}, password_hash, password_salt, role, region)
    VALUES (?, ?, ?, ?, ?, 'admin', 'عين الملح - وسط المدينة')
  `).run(uid('usr'), nameArg.trim(), det.value, hash, salt);
  console.log(`تم إنشاء حساب المدير (${det.value}) بنجاح.`);
}
