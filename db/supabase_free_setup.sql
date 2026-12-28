-- =====================================================================
-- سوق عين الملح (Souk Ain El Melh) — إعداد Supabase المجاني الكامل
-- انسخ هذا الملف بالكامل والصقه في: Supabase -> SQL Editor -> Run
-- ينشئ: كل الجداول + الفهارس + الأقسام الـ 10 + أحياء عين الملح + مخزن الصور
-- =====================================================================

-- 1) مخزن الصور الدائم (Public Storage Bucket: souq-uploads)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'souq-uploads',
  'souq-uploads',
  true,
  4194304,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set public = true;

-- 2) الجداول الأساسية (تُدار عبر الخادم الآمن باستخدام service_role key فقط)
create table if not exists public.regions (
  id serial primary key,
  name text not null unique,
  wilaya text not null default 'المسيلة',
  is_active integer not null default 1,
  sort_order integer not null default 0
);

create table if not exists public.users (
  id text primary key,
  name text not null,
  avatar_url text,
  email text unique,
  phone text unique,
  show_phone integer not null default 0,
  password_hash text not null,
  password_salt text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  region text not null default 'عين الملح - وسط المدينة',
  bio text not null default '',
  is_banned integer not null default 0,
  ban_reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.sessions (
  token_hash text primary key,
  user_id text not null references public.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id serial primary key,
  slug text not null unique,
  name_ar text not null,
  icon text not null default 'misc',
  sort_order integer not null default 0,
  is_active integer not null default 1
);

create table if not exists public.subcategories (
  id serial primary key,
  category_id integer not null references public.categories(id) on delete cascade,
  slug text not null unique,
  name_ar text not null,
  sort_order integer not null default 0
);

create table if not exists public.listings (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  category_id integer not null references public.categories(id),
  subcategory_id integer references public.subcategories(id) on delete set null,
  title text not null,
  description text not null,
  price_dzd integer not null check (price_dzd >= 0),
  condition text not null check (condition in ('new', 'good', 'used')),
  region text not null,
  extra_details text not null default '',
  status text not null default 'active' check (status in ('active', 'reserved', 'sold', 'deleted')),
  listing_type text not null default 'sale' check (listing_type in ('sale', 'free', 'barter')),
  is_featured integer not null default 0,
  views_count integer not null default 0,
  buyer_id text references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.listing_images (
  id serial primary key,
  listing_id text not null references public.listings(id) on delete cascade,
  url text not null,
  sort_order integer not null default 0
);

create table if not exists public.favorites (
  user_id text not null references public.users(id) on delete cascade,
  listing_id text not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create table if not exists public.conversations (
  id text primary key,
  listing_id text not null references public.listings(id) on delete cascade,
  buyer_id text not null references public.users(id) on delete cascade,
  seller_id text not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (listing_id, buyer_id, seller_id)
);

create table if not exists public.messages (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  sender_id text not null references public.users(id) on delete cascade,
  text text not null default '',
  image_url text,
  is_read integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.ratings (
  id text primary key,
  seller_id text not null references public.users(id) on delete cascade,
  buyer_id text not null references public.users(id) on delete cascade,
  listing_id text not null references public.listings(id) on delete cascade,
  score integer not null check (score between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  unique (buyer_id, listing_id)
);

create table if not exists public.reports (
  id text primary key,
  reporter_id text not null references public.users(id) on delete cascade,
  target_type text not null check (target_type in ('listing', 'user')),
  target_id text not null,
  reason text not null,
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved', 'dismissed')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.blocks (
  blocker_id text not null references public.users(id) on delete cascade,
  blocked_id text not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table if not exists public.notifications (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link text not null default '',
  is_read integer not null default 0,
  created_at timestamptz not null default now()
);

-- 3) فهارس الأداء
create index if not exists idx_listings_status_created on public.listings(status, created_at desc);
create index if not exists idx_listings_cat on public.listings(category_id, subcategory_id);
create index if not exists idx_listings_user on public.listings(user_id);
create index if not exists idx_listings_featured on public.listings(is_featured, status);
create index if not exists idx_messages_conv on public.messages(conversation_id, created_at);
create index if not exists idx_notif_user on public.notifications(user_id, is_read, created_at desc);

-- 4) تفعيل RLS لمنع أي وصول مباشر من المتصفح (الخادم يستخدم service_role فقط)
alter table public.regions enable row level security;
alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.categories enable row level security;
alter table public.subcategories enable row level security;
alter table public.listings enable row level security;
alter table public.listing_images enable row level security;
alter table public.favorites enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.ratings enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;
alter table public.notifications enable row level security;

-- 5) أحياء بلدية عين الملح، ولاية المسيلة
insert into public.regions (name, wilaya, sort_order) values
  ('عين الملح - وسط المدينة', 'المسيلة', 1),
  ('عين الملح - حي المستقبل', 'المسيلة', 2),
  ('عين الملح - حي أول نوفمبر', 'المسيلة', 3),
  ('عين الملح - حي الرياض', 'المسيلة', 4),
  ('عين الملح - حي 5 جويلية', 'المسيلة', 5),
  ('عين الملح - طريق بوسعادة', 'المسيلة', 6),
  ('عين الملح - الحي الغربي', 'المسيلة', 7),
  ('عين الملح - حي بن باديس', 'المسيلة', 8),
  ('عين الملح - مناطق أخرى', 'المسيلة', 9)
on conflict (name) do nothing;

-- 6) الأقسام الـ 10 والفئات الفرعية
insert into public.categories (slug, name_ar, icon, sort_order) values
  ('women', 'النساء', 'women', 1),
  ('men', 'الرجال', 'men', 2),
  ('kids', 'الأطفال', 'kids', 3),
  ('home', 'المنزل والأثاث', 'home', 4),
  ('electronics', 'الإلكترونيات', 'electronics', 5),
  ('vehicles', 'السيارات والدراجات', 'vehicles', 6),
  ('sports', 'الرياضة', 'sports', 7),
  ('books', 'الكتب', 'books', 8),
  ('pro-tools', 'الأدوات المهنية', 'tools', 9),
  ('misc', 'المتنوع', 'misc', 10)
on conflict (slug) do nothing;

insert into public.subcategories (category_id, slug, name_ar, sort_order)
select c.id, v.slug, v.name_ar, v.sort_order
from (values
  ('women', 'women-clothes', 'الملابس النسائية', 1),
  ('women', 'women-shoes', 'الأحذية', 2),
  ('women', 'women-bags', 'الحقائب', 3),
  ('women', 'women-accessories', 'الإكسسوارات', 4),
  ('women', 'women-beauty', 'مستحضرات التجميل', 5),
  ('women', 'women-other', 'أغراض أخرى خاصة بالنساء', 6),
  ('men', 'men-clothes', 'الملابس الرجالية', 1),
  ('men', 'men-shoes', 'الأحذية', 2),
  ('men', 'men-watches', 'الساعات', 3),
  ('men', 'men-accessories', 'الإكسسوارات', 4),
  ('men', 'men-other', 'أغراض أخرى خاصة بالرجال', 5),
  ('kids', 'kids-clothes', 'ملابس الأطفال', 1),
  ('kids', 'kids-shoes', 'أحذية الأطفال', 2),
  ('kids', 'kids-toys', 'الألعاب', 3),
  ('kids', 'kids-strollers', 'عربات الأطفال', 4),
  ('kids', 'kids-supplies', 'مستلزمات الأطفال', 5),
  ('home', 'home-furniture', 'الأثاث', 1),
  ('home', 'home-appliances', 'الأجهزة المنزلية', 2),
  ('home', 'home-kitchen', 'أدوات المطبخ', 3),
  ('home', 'home-decor', 'الديكور', 4),
  ('home', 'home-tools', 'الأدوات المنزلية', 5),
  ('electronics', 'elec-phones', 'الهواتف', 1),
  ('electronics', 'elec-computers', 'الحواسيب', 2),
  ('electronics', 'elec-tv', 'أجهزة التلفاز', 3),
  ('electronics', 'elec-gaming', 'أجهزة الألعاب', 4),
  ('electronics', 'elec-accessories', 'الملحقات الإلكترونية', 5),
  ('vehicles', 'veh-cars', 'سيارات وقطع غيار', 1),
  ('vehicles', 'veh-bikes', 'دراجات نارية وهوائية', 2),
  ('sports', 'sports-equipment', 'معدات رياضية', 1),
  ('sports', 'sports-wear', 'ملابس وأحذية رياضية', 2),
  ('books', 'books-school', 'كتب مدرسية وجامعية', 1),
  ('books', 'books-general', 'روايات وكتب عامة', 2),
  ('pro-tools', 'pro-workshop', 'معدات الورش والبناء', 1),
  ('pro-tools', 'pro-business', 'تجهيزات المحلات والمكاتب', 2),
  ('misc', 'misc-general', 'أغراض متنوعة', 1)
) as v(cat_slug, slug, name_ar, sort_order)
join public.categories c on c.slug = v.cat_slug
on conflict (slug) do nothing;
