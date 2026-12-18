-- Tighten role provisioning and exposed SECURITY DEFINER RPC permissions.
create or replace function public.prevent_self_role_change()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and public.current_app_role() is distinct from 'admin'::public.app_role then
    raise exception 'لا يمكن تغيير صلاحية الحساب من داخل الملف الشخصي';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
before update on public.profiles
for each row execute function public.prevent_self_role_change();

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.current_app_role() from public, anon;
grant execute on function public.current_app_role() to authenticated;
revoke all on function public.create_cod_order(uuid,text,double precision,double precision,jsonb,text,uuid) from public, anon;
grant execute on function public.create_cod_order(uuid,text,double precision,double precision,jsonb,text,uuid) to authenticated;

-- The auth trigger continues to invoke handle_new_user as its trigger owner.
