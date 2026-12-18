-- Allow customers to see only the courier location attached to their own order.
drop policy if exists "customers track own delivery" on public.courier_locations;
create policy "customers track own delivery"
on public.courier_locations
for select
to authenticated
using (
  exists (
    select 1 from public.orders o
    where o.id = courier_locations.order_id
      and o.customer_id = auth.uid()
  )
);
