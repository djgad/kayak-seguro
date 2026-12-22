-- v1.1 — El administrador puede ayudar a un usuario que olvidó su contraseña desde Modo administrador:
--   (a) enviarle un link para que elija una contraseña nueva, o
--   (b) ponerle una clave temporal que el usuario debe cambiar al entrar (user_metadata.must_change_password).
-- Lo hace la Edge Function "admin-password" (service role), que primero verifica que quien llama sea administrador.
-- Nunca se guarda ni se muestra ninguna contraseña: aquí sólo queda el registro de quién hizo qué y cuándo.

create table if not exists public.admin_password_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  target_id uuid not null,
  target_email text not null,
  action text not null check (action in ('reset_link', 'temp_password')),
  created_at timestamptz not null default now()
);
alter table public.admin_password_log enable row level security;
revoke all on public.admin_password_log from anon, authenticated;
grant select on public.admin_password_log to authenticated;
drop policy if exists admin_password_log_admin_read on public.admin_password_log;
create policy admin_password_log_admin_read on public.admin_password_log
  for select to authenticated using (public.kayak_is_admin());

-- Busca una cuenta por correo (sólo para la Edge Function, con service role)
create or replace function public.admin_find_user(p_email text)
returns table (id uuid, email text, name text, is_admin boolean)
language sql
security definer
set search_path = public, auth
as $$
  select u.id, u.email::text, coalesce(p.name, u.raw_user_meta_data->>'name', '')::text,
         exists (select 1 from public.kayak_admins a where a.user_id = u.id)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where lower(u.email) = lower(trim(p_email))
  limit 1;
$$;
revoke all on function public.admin_find_user(text) from public, anon, authenticated;
grant execute on function public.admin_find_user(text) to service_role;
