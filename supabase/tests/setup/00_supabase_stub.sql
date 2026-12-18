-- SÓLO PARA PRUEBAS LOCALES: imita lo mínimo de Supabase (roles, auth.users, auth.uid(), Realtime)
-- para poder cargar migrations/0001_kayak.sql en un PostgreSQL normal. No se aplica en Supabase.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
-- Igual que Supabase: privilegios por defecto amplios en public (la migración debe restringirlos)
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  raw_app_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

do $$ begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if;
end $$;

-- Ayudas para las pruebas
create schema if not exists ktest;
grant usage on schema ktest to public;
create or replace function ktest.check(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FALLÓ: %', msg; end if;
end $$;
-- Ejecuta SQL con el rol actual y verifica que falle con el SQLSTATE (y texto) esperado
create or replace function ktest.expect_error(sql text, code text, msg_like text default null) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FALLÓ: se esperaba error % en: %', code, sql;
exception when others then
  if sqlerrm like 'FALLÓ:%' then raise; end if;
  if sqlstate <> code or (msg_like is not null and sqlerrm not like msg_like) then
    raise exception 'FALLÓ: % dio % "%" (esperado % "%")', sql, sqlstate, sqlerrm, code, coalesce(msg_like, '*');
  end if;
end $$;
grant execute on all functions in schema ktest to public;

-- Usuarios de prueba: Ana (A), Beto (B, a <1 km de A), Caro (C, a ~11 km), Dani (D, sin zarpe)
create or replace function ktest.make_users() returns void language plpgsql as $$
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    ('00000000-0000-0000-0000-0000000000a1', 'ana@example.cl', '{"name":"Ana Rojas"}'),
    ('00000000-0000-0000-0000-0000000000b2', 'beto@example.cl', '{"name":"Beto Soto"}'),
    ('00000000-0000-0000-0000-0000000000c3', 'caro@example.cl', '{}'),
    ('00000000-0000-0000-0000-0000000000d4', 'dani@example.cl', '{"full_name":"Dani Vera"}')
  on conflict (id) do nothing;
end $$;
grant execute on all functions in schema ktest to public;

-- Horas en JSON van con milisegundos: compara con tolerancia de 1 ms
create or replace function ktest.near(a timestamptz, b timestamptz) returns boolean language sql as $$
  select abs(extract(epoch from (a - b))) < 0.001
$$;
grant execute on all functions in schema ktest to public;
