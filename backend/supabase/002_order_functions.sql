-- Apply after schema.sql. Secure account provisioning and atomic COD order creation.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    nullif(new.phone, ''),
    'customer'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- The client cannot choose order totals or write order rows directly.
drop policy if exists "customers create own orders" on public.orders;
drop policy if exists "order items customer insert" on public.order_items;

create or replace function public.create_cod_order(
  p_store_id uuid,
  p_delivery_address text,
  p_delivery_latitude double precision,
  p_delivery_longitude double precision,
  p_items jsonb,
  p_customer_note text default null,
  p_address_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer uuid := auth.uid();
  v_order_id uuid;
  v_subtotal numeric(10,2) := 0;
  v_delivery_fee numeric(10,2) := 0;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
begin
  if v_customer is null then
    raise exception 'يجب تسجيل الدخول أولاً';
  end if;
  if public.current_app_role() <> 'customer' then
    raise exception 'هذا الحساب غير مسموح له بإنشاء طلب عميل';
  end if;
  if coalesce(trim(p_delivery_address), '') = '' then
    raise exception 'عنوان التوصيل مطلوب';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'السلة فارغة';
  end if;
  if (select count(*) from jsonb_array_elements(p_items)) <>
     (select count(distinct value->>'product_id') from jsonb_array_elements(p_items)) then
    raise exception 'لا تكرر المنتج في أكثر من سطر بالسلة';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id and is_active = true) then
    raise exception 'المتجر غير متاح';
  end if;
  if p_address_id is not null and not exists (
    select 1 from public.addresses where id = p_address_id and user_id = v_customer
  ) then
    raise exception 'عنوان التوصيل غير صحيح';
  end if;

  -- Lock and validate every product before calculating the trusted total.
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty is null or v_qty < 1 or v_qty > 50 then
      raise exception 'كمية المنتج غير صحيحة';
    end if;
    select * into v_product
      from public.products
      where id = (v_item->>'product_id')::uuid
        and store_id = p_store_id
        and is_available = true
      for update;
    if not found then raise exception 'أحد المنتجات غير متاح'; end if;
    if v_product.stock_quantity < v_qty then
      raise exception 'الكمية المطلوبة غير متوفرة في المخزون';
    end if;
    v_subtotal := v_subtotal + (v_product.price * v_qty);
  end loop;

  insert into public.orders (
    customer_id, store_id, address_id, delivery_address,
    delivery_latitude, delivery_longitude, subtotal, delivery_fee,
    total, payment_method, customer_note
  ) values (
    v_customer, p_store_id, p_address_id, p_delivery_address,
    p_delivery_latitude, p_delivery_longitude, v_subtotal, v_delivery_fee,
    v_subtotal + v_delivery_fee, 'cash_on_delivery', p_customer_note
  ) returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products
      where id = (v_item->>'product_id')::uuid and store_id = p_store_id
      for update;
    insert into public.order_items (
      order_id, product_id, product_name, unit_price, quantity, line_total
    ) values (
      v_order_id, v_product.id, v_product.name, v_product.price,
      v_qty, v_product.price * v_qty
    );
    update public.products
      set stock_quantity = stock_quantity - v_qty,
          is_available = (stock_quantity - v_qty) > 0,
          updated_at = now()
      where id = v_product.id;
  end loop;
  return v_order_id;
end;
$$;

revoke all on function public.create_cod_order(uuid,text,double precision,double precision,jsonb,text,uuid) from public;
grant execute on function public.create_cod_order(uuid,text,double precision,double precision,jsonb,text,uuid) to authenticated;
