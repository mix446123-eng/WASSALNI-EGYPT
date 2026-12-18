-- Keep order transitions role-scoped in PostgreSQL, not only in the mobile UI.
create or replace function private.enforce_order_workflow()
returns trigger language plpgsql security invoker
set search_path = public, private
as $$
declare
  v_role public.app_role := private.current_app_role();
  v_allowed boolean := false;
begin
  if v_role = 'admin' then return new; end if;

  if v_role = 'merchant' then
    select exists(select 1 from public.stores s where s.id=old.store_id and s.owner_id=auth.uid()) into v_allowed;
    if not v_allowed then raise exception 'غير مصرح بتعديل هذا الطلب'; end if;
    if (to_jsonb(new)-'status'-'updated_at') is distinct from (to_jsonb(old)-'status'-'updated_at') then
      raise exception 'التاجر مسموح له بتحديث حالة الطلب فقط';
    end if;
    if not ((old.status='pending' and new.status='accepted') or
            (old.status='accepted' and new.status='preparing') or
            (old.status='preparing' and new.status='ready_for_pickup')) then
      raise exception 'انتقال حالة الطلب غير مسموح للتاجر';
    end if;
    return new;
  end if;

  if v_role = 'courier' then
    select exists(select 1 from public.delivery_assignments d where d.order_id=old.id and d.courier_id=auth.uid()) into v_allowed;
    if not v_allowed then raise exception 'الطلب غير مسند إليك'; end if;
    if (to_jsonb(new)-'status'-'updated_at') is distinct from (to_jsonb(old)-'status'-'updated_at') then
      raise exception 'المندوب مسموح له بتحديث حالة الطلب فقط';
    end if;
    if not ((old.status='ready_for_pickup' and new.status='picked_up') or
            (old.status='picked_up' and new.status='on_the_way') or
            (old.status='on_the_way' and new.status='delivered')) then
      raise exception 'انتقال حالة الطلب غير مسموح للمندوب';
    end if;
    return new;
  end if;

  raise exception 'هذا الحساب غير مخول لتعديل الطلبات';
end;
$$;
revoke all on function private.enforce_order_workflow() from public, anon, authenticated;
drop trigger if exists enforce_order_workflow on public.orders;
create trigger enforce_order_workflow before update on public.orders
for each row execute function private.enforce_order_workflow();

-- Do not allow a customer to bypass the store verification gate by calling the RPC directly.
create or replace function private.create_cod_order(
  p_store_id uuid, p_delivery_address text, p_delivery_latitude double precision,
  p_delivery_longitude double precision, p_items jsonb,
  p_customer_note text default null, p_address_id uuid default null
)
returns uuid language plpgsql security definer
set search_path = public, private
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
  if v_customer is null then raise exception 'يجب تسجيل الدخول أولاً'; end if;
  if private.current_app_role() <> 'customer' then raise exception 'هذا الحساب غير مسموح له بإنشاء طلب عميل'; end if;
  if coalesce(trim(p_delivery_address), '') = '' then raise exception 'عنوان التوصيل مطلوب'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'السلة فارغة'; end if;
  if (select count(*) from jsonb_array_elements(p_items)) <>
     (select count(distinct value->>'product_id') from jsonb_array_elements(p_items)) then
    raise exception 'لا تكرر المنتج في أكثر من سطر بالسلة';
  end if;
  if not exists(select 1 from public.stores where id=p_store_id and is_active=true and verified=true) then
    raise exception 'المتجر غير متاح أو لم يتم توثيقه بعد';
  end if;
  if p_address_id is not null and not exists(select 1 from public.addresses where id=p_address_id and user_id=v_customer) then
    raise exception 'عنوان التوصيل غير صحيح';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty is null or v_qty<1 or v_qty>50 then raise exception 'كمية المنتج غير صحيحة'; end if;
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and store_id=p_store_id and is_available=true for update;
    if not found then raise exception 'أحد المنتجات غير متاح'; end if;
    if v_product.stock_quantity<v_qty then raise exception 'الكمية المطلوبة غير متوفرة في المخزون'; end if;
    v_subtotal := v_subtotal + v_product.price*v_qty;
  end loop;
  insert into public.orders(customer_id,store_id,address_id,delivery_address,delivery_latitude,delivery_longitude,
    subtotal,delivery_fee,total,payment_method,customer_note)
  values(v_customer,p_store_id,p_address_id,p_delivery_address,p_delivery_latitude,p_delivery_longitude,
    v_subtotal,v_delivery_fee,v_subtotal+v_delivery_fee,'cash_on_delivery',p_customer_note)
  returning id into v_order_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products where id=(v_item->>'product_id')::uuid and store_id=p_store_id for update;
    insert into public.order_items(order_id,product_id,product_name,unit_price,quantity,line_total)
    values(v_order_id,v_product.id,v_product.name,v_product.price,v_qty,v_product.price*v_qty);
    update public.products set stock_quantity=stock_quantity-v_qty,
      is_available=(stock_quantity-v_qty)>0,updated_at=now() where id=v_product.id;
  end loop;
  return v_order_id;
end;
$$;
revoke all on function private.create_cod_order(uuid,text,double precision,double precision,jsonb,text,uuid) from public, anon;
grant execute on function private.create_cod_order(uuid,text,double precision,double precision,jsonb,text,uuid) to authenticated;
