-- Wassalni Egypt: Supabase/PostgreSQL initial schema
-- Apply in Supabase SQL Editor after creating a project.
create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('customer','merchant','courier','admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.order_status as enum ('pending','accepted','preparing','ready_for_pickup','picked_up','on_the_way','delivered','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.payment_method as enum ('cash_on_delivery');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text unique,
  role public.app_role not null default 'customer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null default 'المنزل',
  address_text text not null,
  city text not null,
  latitude double precision,
  longitude double precision,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  constraint valid_lat check (latitude is null or latitude between -90 and 90),
  constraint valid_lon check (longitude is null or longitude between -180 and 180)
);
create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null,
  name text not null,
  description text,
  category text not null,
  phone text,
  address_text text,
  city text not null,
  latitude double precision,
  longitude double precision,
  image_url text,
  source text not null default 'merchant_submitted',
  source_place_id text,
  verified boolean not null default false,
  is_active boolean not null default true,
  opening_hours jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(source, source_place_id)
);
create index if not exists stores_city_category_idx on public.stores(city, category) where is_active;
create index if not exists stores_geo_idx on public.stores(latitude, longitude);
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  description text,
  price numeric(10,2) not null check (price >= 0),
  image_url text,
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_store_idx on public.products(store_id);
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint generated always as identity unique,
  customer_id uuid not null references public.profiles(id),
  store_id uuid not null references public.stores(id),
  address_id uuid references public.addresses(id) on delete set null,
  delivery_address text not null,
  delivery_latitude double precision,
  delivery_longitude double precision,
  subtotal numeric(10,2) not null check (subtotal >= 0),
  delivery_fee numeric(10,2) not null default 0 check (delivery_fee >= 0),
  total numeric(10,2) not null check (total >= 0),
  payment_method public.payment_method not null default 'cash_on_delivery',
  status public.order_status not null default 'pending',
  customer_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_customer_created_idx on public.orders(customer_id, created_at desc);
create index if not exists orders_store_status_idx on public.orders(store_id, status);
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  unit_price numeric(10,2) not null check (unit_price >= 0),
  quantity integer not null check (quantity > 0),
  line_total numeric(10,2) not null check (line_total >= 0)
);
create table if not exists public.delivery_assignments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  courier_id uuid not null references public.profiles(id),
  assigned_at timestamptz not null default now(),
  completed_at timestamptz
);
create table if not exists public.courier_locations (
  id bigint generated always as identity primary key,
  courier_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  recorded_at timestamptz not null default now()
);
create index if not exists courier_locations_latest_idx on public.courier_locations(courier_id, recorded_at desc);

create or replace function public.current_app_role()
returns public.app_role language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

alter table public.profiles enable row level security;
alter table public.addresses enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.delivery_assignments enable row level security;
alter table public.courier_locations enable row level security;

drop policy if exists "profiles read self or admin" on public.profiles;
create policy "profiles read self or admin" on public.profiles for select using (id = auth.uid() or public.current_app_role() = 'admin');
drop policy if exists "profiles update self" on public.profiles;
create policy "profiles update self" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid() and role = (select p.role from public.profiles p where p.id = auth.uid()));
drop policy if exists "addresses owner access" on public.addresses;
create policy "addresses owner access" on public.addresses for all using (user_id = auth.uid() or public.current_app_role() = 'admin') with check (user_id = auth.uid() or public.current_app_role() = 'admin');
drop policy if exists "public read active stores" on public.stores;
create policy "public read active stores" on public.stores for select using (is_active = true or owner_id = auth.uid() or public.current_app_role() = 'admin');
drop policy if exists "store owners manage stores" on public.stores;
create policy "store owners manage stores" on public.stores for all using (owner_id = auth.uid() or public.current_app_role() = 'admin') with check (owner_id = auth.uid() or public.current_app_role() = 'admin');
drop policy if exists "public read available products" on public.products;
create policy "public read available products" on public.products for select using (is_available = true or exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()) or public.current_app_role() = 'admin');
drop policy if exists "store owners manage products" on public.products;
create policy "store owners manage products" on public.products for all using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()) or public.current_app_role() = 'admin') with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()) or public.current_app_role() = 'admin');
drop policy if exists "orders participants read" on public.orders;
create policy "orders participants read" on public.orders for select using (customer_id = auth.uid() or exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()) or exists (select 1 from public.delivery_assignments d where d.order_id = id and d.courier_id = auth.uid()) or public.current_app_role() = 'admin');
drop policy if exists "customers create own orders" on public.orders;
create policy "customers create own orders" on public.orders for insert with check (customer_id = auth.uid() and public.current_app_role() = 'customer' and payment_method = 'cash_on_delivery');
drop policy if exists "orders updates by store or courier admin" on public.orders;
create policy "orders updates by store or courier admin" on public.orders for update using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()) or exists (select 1 from public.delivery_assignments d where d.order_id = id and d.courier_id = auth.uid()) or public.current_app_role() = 'admin') with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid()) or exists (select 1 from public.delivery_assignments d where d.order_id = id and d.courier_id = auth.uid()) or public.current_app_role() = 'admin');
drop policy if exists "order items participant read" on public.order_items;
create policy "order items participant read" on public.order_items for select using (exists (select 1 from public.orders o where o.id = order_id and (o.customer_id = auth.uid() or exists (select 1 from public.stores s where s.id = o.store_id and s.owner_id = auth.uid()) or public.current_app_role() = 'admin')));
drop policy if exists "order items customer insert" on public.order_items;
create policy "order items customer insert" on public.order_items for insert with check (exists (select 1 from public.orders o where o.id = order_id and o.customer_id = auth.uid()));
drop policy if exists "delivery assignment participants" on public.delivery_assignments;
create policy "delivery assignment participants" on public.delivery_assignments for select using (courier_id = auth.uid() or exists (select 1 from public.orders o join public.stores s on s.id = o.store_id where o.id = order_id and s.owner_id = auth.uid()) or public.current_app_role() = 'admin');
drop policy if exists "admins assign couriers" on public.delivery_assignments;
create policy "admins assign couriers" on public.delivery_assignments for all using (public.current_app_role() = 'admin') with check (public.current_app_role() = 'admin');
drop policy if exists "courier location participants" on public.courier_locations;
create policy "courier location participants" on public.courier_locations for select using (courier_id = auth.uid() or public.current_app_role() = 'admin' or exists (select 1 from public.delivery_assignments d where d.order_id = order_id and d.courier_id = auth.uid()));
drop policy if exists "couriers publish own location" on public.courier_locations;
create policy "couriers publish own location" on public.courier_locations for insert with check (courier_id = auth.uid() and public.current_app_role() = 'courier');

-- Create a public Storage bucket named store-assets in Supabase Storage for product/store images.
-- IMPORTANT: never put the Supabase service-role key in the mobile app.
