const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

let db = null;

const REFERENCE_REGIONS = [
  { name: 'عين الملح - وسط المدينة', wilaya: 'المسيلة', sort_order: 1 },
  { name: 'عين الملح - حي المستقبل', wilaya: 'المسيلة', sort_order: 2 },
  { name: 'عين الملح - حي أول نوفمبر', wilaya: 'المسيلة', sort_order: 3 },
  { name: 'عين الملح - حي الرياض', wilaya: 'المسيلة', sort_order: 4 },
  { name: 'عين الملح - حي 5 جويلية', wilaya: 'المسيلة', sort_order: 5 },
  { name: 'عين الملح - طريق بوسعادة', wilaya: 'المسيلة', sort_order: 6 },
  { name: 'عين الملح - الحي الغربي', wilaya: 'المسيلة', sort_order: 7 },
  { name: 'عين الملح - حي بن باديس', wilaya: 'المسيلة', sort_order: 8 },
  { name: 'عين الملح - مناطق أخرى', wilaya: 'المسيلة', sort_order: 9 }
];

// All 10 requested categories with exact subcategories
const REFERENCE_CATEGORIES = [
  {
    slug: 'women',
    name_ar: 'النساء',
    icon: 'women',
    sort_order: 1,
    subs: [
      { slug: 'women-clothes', name_ar: 'الملابس النسائية' },
      { slug: 'women-shoes', name_ar: 'الأحذية' },
      { slug: 'women-bags', name_ar: 'الحقائب' },
      { slug: 'women-accessories', name_ar: 'الإكسسوارات' },
      { slug: 'women-beauty', name_ar: 'مستحضرات التجميل' },
      { slug: 'women-other', name_ar: 'أغراض أخرى خاصة بالنساء' }
    ]
  },
  {
    slug: 'men',
    name_ar: 'الرجال',
    icon: 'men',
    sort_order: 2,
    subs: [
      { slug: 'men-clothes', name_ar: 'الملابس الرجالية' },
      { slug: 'men-shoes', name_ar: 'الأحذية' },
      { slug: 'men-watches', name_ar: 'الساعات' },
      { slug: 'men-accessories', name_ar: 'الإكسسوارات' },
      { slug: 'men-other', name_ar: 'أغراض أخرى خاصة بالرجال' }
    ]
  },
  {
    slug: 'kids',
    name_ar: 'الأطفال',
    icon: 'kids',
    sort_order: 3,
    subs: [
      { slug: 'kids-clothes', name_ar: 'ملابس الأطفال' },
      { slug: 'kids-shoes', name_ar: 'أحذية الأطفال' },
      { slug: 'kids-toys', name_ar: 'الألعاب' },
      { slug: 'kids-strollers', name_ar: 'عربات الأطفال' },
      { slug: 'kids-supplies', name_ar: 'مستلزمات الأطفال' }
    ]
  },
  {
    slug: 'home',
    name_ar: 'المنزل والأثاث',
    icon: 'home',
    sort_order: 4,
    subs: [
      { slug: 'home-furniture', name_ar: 'الأثاث' },
      { slug: 'home-appliances', name_ar: 'الأجهزة المنزلية' },
      { slug: 'home-kitchen', name_ar: 'أدوات المطبخ' },
      { slug: 'home-decor', name_ar: 'الديكور' },
      { slug: 'home-tools', name_ar: 'الأدوات المنزلية' }
    ]
  },
  {
    slug: 'electronics',
    name_ar: 'الإلكترونيات',
    icon: 'electronics',
    sort_order: 5,
    subs: [
      { slug: 'elec-phones', name_ar: 'الهواتف' },
      { slug: 'elec-computers', name_ar: 'الحواسيب' },
      { slug: 'elec-tv', name_ar: 'أجهزة التلفاز' },
      { slug: 'elec-gaming', name_ar: 'أجهزة الألعاب' },
      { slug: 'elec-accessories', name_ar: 'الملحقات الإلكترونية' }
    ]
  },
  {
    slug: 'vehicles',
    name_ar: 'السيارات والدراجات',
    icon: 'vehicles',
    sort_order: 6,
    subs: [
      { slug: 'veh-cars', name_ar: 'سيارات وقطع غيار' },
      { slug: 'veh-bikes', name_ar: 'دراجات نارية وهوائية' }
    ]
  },
  {
    slug: 'sports',
    name_ar: 'الرياضة',
    icon: 'sports',
    sort_order: 7,
    subs: [
      { slug: 'sports-equipment', name_ar: 'معدات رياضية' },
      { slug: 'sports-wear', name_ar: 'ملابس وأحذية رياضية' }
    ]
  },
  {
    slug: 'books',
    name_ar: 'الكتب',
    icon: 'books',
    sort_order: 8,
    subs: [
      { slug: 'books-school', name_ar: 'كتب مدرسية وجامعية' },
      { slug: 'books-general', name_ar: 'روايات وكتب عامة' }
    ]
  },
  {
    slug: 'pro-tools',
    name_ar: 'الأدوات المهنية',
    icon: 'tools',
    sort_order: 9,
    subs: [
      { slug: 'pro-workshop', name_ar: 'معدات الورش والبناء' },
      { slug: 'pro-business', name_ar: 'تجهيزات المحلات والمكاتب' }
    ]
  },
  {
    slug: 'misc',
    name_ar: 'المتنوع',
    icon: 'misc',
    sort_order: 10,
    subs: [
      { slug: 'misc-general', name_ar: 'أغراض متنوعة' }
    ]
  }
];

function uid(prefix = '') {
  return (prefix ? prefix + '_' : '') + crypto.randomUUID();
}

function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(config.DB_PATH), { recursive: true });
  db = new DatabaseSync(config.DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);
  seedReferenceData(db);
  return db;
}

function migrate(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS regions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      wilaya TEXT NOT NULL DEFAULT 'المسيلة',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      avatar_url TEXT,
      email TEXT UNIQUE,
      phone TEXT UNIQUE,
      show_phone INTEGER NOT NULL DEFAULT 0,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      region TEXT NOT NULL DEFAULT 'عين الملح - وسط المدينة',
      bio TEXT NOT NULL DEFAULT '',
      is_banned INTEGER NOT NULL DEFAULT 0,
      ban_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'misc',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS subcategories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      slug TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      subcategory_id INTEGER REFERENCES subcategories(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      price_dzd INTEGER NOT NULL CHECK (price_dzd >= 0),
      condition TEXT NOT NULL CHECK (condition IN ('new', 'good', 'used')),
      region TEXT NOT NULL,
      extra_details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reserved', 'sold', 'deleted')),
      listing_type TEXT NOT NULL DEFAULT 'sale' CHECK (listing_type IN ('sale', 'free', 'barter')),
      is_featured INTEGER NOT NULL DEFAULT 0,
      views_count INTEGER NOT NULL DEFAULT 0,
      buyer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS listing_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, listing_id)
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (listing_id, buyer_id, seller_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ratings (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (buyer_id, listing_id)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('listing', 'user')),
      target_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'resolved', 'dismissed')),
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS blocks (
      blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (blocker_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_listings_status_created ON listings(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_listings_cat ON listings(category_id, subcategory_id);
    CREATE INDEX IF NOT EXISTS idx_listings_user ON listings(user_id);
    CREATE INDEX IF NOT EXISTS idx_listings_featured ON listings(is_featured, status);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(conversation_id, is_read, sender_id);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read, created_at DESC);
  `);
}

function seedReferenceData(database) {
  const insRegion = database.prepare(`
    INSERT OR IGNORE INTO regions (name, wilaya, sort_order) VALUES (?, ?, ?)
  `);
  for (const r of REFERENCE_REGIONS) {
    insRegion.run(r.name, r.wilaya, r.sort_order);
  }

  const insCat = database.prepare(`
    INSERT OR IGNORE INTO categories (slug, name_ar, icon, sort_order) VALUES (?, ?, ?, ?)
  `);
  const getCat = database.prepare(`SELECT id FROM categories WHERE slug = ?`);
  const insSub = database.prepare(`
    INSERT OR IGNORE INTO subcategories (category_id, slug, name_ar, sort_order) VALUES (?, ?, ?, ?)
  `);

  for (const c of REFERENCE_CATEGORIES) {
    insCat.run(c.slug, c.name_ar, c.icon, c.sort_order);
    const row = getCat.get(c.slug);
    if (row && c.subs) {
      c.subs.forEach((s, idx) => {
        insSub.run(row.id, s.slug, s.name_ar, idx + 1);
      });
    }
  }
}

module.exports = { getDb, uid };
