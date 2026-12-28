-- =====================================================================
-- سوق عين الملح (Souk Ain El Melh) — Supabase / PostgreSQL Schema
-- مخطط اختياري جاهز للترحيل إلى Supabase مستقبلاً مع سياسات أمان RLS
-- النسخة الحالية تعمل مباشرة على SQLite مدمج في server/db.js
-- =====================================================================

create extension if not exists "pgcrypto";

create table if not exists public.regions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  wilaya text not null default 'المسيلة',
  is_active boolean not null default true,
  sort_order integer not null default 0
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  avatar_url text,
  phone text,
  show_phone boolean not null default false,
  region text not null default 'عين الملح - وسط المدينة',
  bio text default '',
  role text not null default 'user' check (role in ('user', 'admin')),
  is_banned boolean not null default false,
  ban_reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null,
  icon text not null default 'tag',
  sort_order integer not null default 0,
  is_active boolean not null default true
);

create table if not exists public.subcategories (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete cascade,
  slug text not null unique,
  name_ar text not null,
  sort_order integer not null default 0
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category_id uuid not null references public.categories(id),
  subcategory_id uuid references public.subcategories(id),
  title text not null,
  description text not null,
  price_dzd integer not null check (price_dzd >= 0),
  condition text not null check (condition in ('new', 'good', 'used')),
  region text not null,
  extra_details text default '',
  status text not null default 'active' check (status in ('active', 'reserved', 'sold', 'deleted')),
  listing_type text not null default 'sale' check (listing_type in ('sale', 'free', 'barter')),
  is_featured boolean not null default false,
  views_count integer not null default 0,
  buyer_id uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.listing_images (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  url text not null,
  sort_order integer not null default 0
);

create table if not exists public.favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (listing_id, buyer_id, seller_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  text text default '',
  image_url text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  score integer not null check (score between 1 and 5),
  comment text default '',
  created_at timestamptz not null default now(),
  unique (buyer_id, listing_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('listing', 'user')),
  target_id uuid not null,
  reason text not null,
  details text default '',
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved', 'dismissed')),
  admin_note text default '',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link text default '',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- Row Level Security (RLS)
-- =====================================================================
alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.listing_images enable row level security;
alter table public.favorites enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.ratings enable row level security;
alter table public.reports enable row level security;
alter table public.blocks enable row level security;
alter table public.notifications enable row level security;

create policy "Public read active listings" on public.listings
  for select using (status in ('active', 'reserved', 'sold') or auth.uid() = user_id);

create policy "Users insert own listings" on public.listings
  for insert with check (auth.uid() = user_id);

create policy "Users update own listings" on public.listings
  for update using (auth.uid() = user_id);

create policy "Private conversations only participants" on public.conversations
  for select using (auth.uid() = buyer_id or auth.uid() = seller_id);

create policy "Private messages only participants" on public.messages
  for select using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and (c.buyer_id = auth.uid() or c.seller_id = auth.uid())
    )
  );

create policy "Users manage own favorites" on public.favorites
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users read own notifications" on public.notifications
  for select using (auth.uid() = user_id);
