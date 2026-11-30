-- This script seeds legacy grants in an isolated CI database before applying the migration.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end;
$$;

grant execute on function public.replace_user_password(uuid, text) to public, anon, authenticated;
grant select on public.users to anon;
grant select (name) on public.users to authenticated;
-- Plain PostgreSQL lacks Supabase's default table grant to the service role.
grant select on public.users to service_role;

\ir ../migrations/20261130_lock_down_server_only_database_access.sql

do $$
begin
  if has_table_privilege('anon', 'public.users', 'SELECT')
    or has_column_privilege('authenticated', 'public.users', 'name', 'SELECT') then
    raise exception 'API roles still have access to the users table';
  end if;

  if exists (
    select 1
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      )
      and not exists (
        select 1 from pg_depend d
        where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
      )
  ) then
    raise exception 'An app security-definer function is still executable by an API role';
  end if;

  if not has_table_privilege('service_role', 'public.users', 'SELECT')
    or not has_function_privilege('service_role', 'public.reserve_event(uuid, uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.replace_user_password(uuid, text)', 'EXECUTE') then
    raise exception 'The server lost required privileges';
  end if;
end;
$$;
