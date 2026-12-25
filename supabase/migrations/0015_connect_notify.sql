-- v1.3.5 — Aviso al administrador cuando un usuario se conecta (sólo nombre y hora de Chile, nunca ubicación).
-- Aditiva: tablas y funciones nuevas, sin borrar nada.
--   mode 'daily' (por defecto): un aviso por usuario al día (hora de Chile); 'every': cada vez que vuelve tras
--   30 min sin abrir la app; 'off': apagado. Los administradores no generan avisos.
--   El envío lo hace la Edge Function "admin-notify" con Resend (secreto RESEND_API_KEY). Sin la clave, los avisos
--   quedan en cola ('pending') y se envían cuando se agregue.

create table if not exists public.admin_notify_config (
  id boolean primary key default true check (id),
  email text,
  mode text not null default 'daily' check (mode in ('off', 'daily', 'every')),
  updated_at timestamptz not null default now()
);
alter table public.admin_notify_config enable row level security; -- sin políticas: sólo funciones security definer

create table if not exists public.admin_email_outbox (
  id bigserial primary key,
  to_email text not null,
  subject text not null,
  body text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.admin_email_outbox enable row level security;
create index if not exists admin_email_outbox_pending_idx on public.admin_email_outbox (created_at) where status = 'pending';

create table if not exists public.connect_notices (
  user_id uuid not null,
  day date not null,
  last_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.connect_notices enable row level security;

-- Disparador: el latido de la app actualiza profiles.last_seen_at; si es la primera vez del día (o tras 30 min,
-- según el modo), deja un correo en la cola.
create or replace function public.kayak_connect_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare cfg public.admin_notify_config; d date := (now() at time zone 'America/Santiago')::date; nm text;
begin
  if new.last_seen_at is null then return new; end if;
  if old.last_seen_at is not null and old.last_seen_at > now() - interval '30 minutes' then return new; end if;
  select * into cfg from public.admin_notify_config where id;
  if not found or cfg.mode = 'off' or cfg.email is null then return new; end if;
  if exists (select 1 from public.kayak_admins a where a.user_id = new.id) then return new; end if;
  if cfg.mode = 'daily' then
    insert into public.connect_notices (user_id, day) values (new.id, d) on conflict do nothing;
    if not found then return new; end if;
  else
    insert into public.connect_notices (user_id, day) values (new.id, d)
    on conflict (user_id, day) do update set last_at = now();
  end if;
  nm := coalesce(nullif(trim(new.name), ''), 'Un usuario');
  insert into public.admin_email_outbox (to_email, subject, body)
  values (cfg.email,
          'Kayak Seguro: ' || nm || ' se conectó',
          nm || ' abrió Kayak Seguro a las ' || to_char(now() at time zone 'America/Santiago', 'HH24:MI') ||
          ' del ' || to_char(now() at time zone 'America/Santiago', 'DD-MM-YYYY') || ' (hora de Chile).' || chr(10) || chr(10) ||
          'Aviso automático del modo administrador. Para cambiarlo: Kayak Seguro → Modo administrador → Aviso por correo.');
  return new;
end;
$$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'profiles_connect_notify' and tgrelid = 'public.profiles'::regclass) then
    create trigger profiles_connect_notify after update of last_seen_at on public.profiles
      for each row execute function public.kayak_connect_notify();
  end if;
end $$;

-- Administrador: ver y cambiar el aviso
create or replace function public.admin_notify_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cfg public.admin_notify_config;
begin
  if not public.kayak_is_admin() then raise exception 'Sólo para administradores.' using errcode = 'PT403'; end if;
  select * into cfg from public.admin_notify_config where id;
  return jsonb_build_object(
    'email', cfg.email,
    'mode', coalesce(cfg.mode, 'off'),
    'pending', (select count(*) from public.admin_email_outbox where status = 'pending'),
    'sentToday', (select count(*) from public.admin_email_outbox where status = 'sent'
                   and sent_at >= (date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago')),
    'lastError', (select o.error from public.admin_email_outbox o where o.error is not null order by o.id desc limit 1),
    'lastSentAt', (select public._iso(max(sent_at)) from public.admin_email_outbox where status = 'sent'));
end;
$$;
revoke all on function public.admin_notify_get() from public, anon;
grant execute on function public.admin_notify_get() to authenticated;

create or replace function public.admin_notify_set(p_email text, p_mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(p_email, '')));
begin
  if not public.kayak_is_admin() then raise exception 'Sólo para administradores.' using errcode = 'PT403'; end if;
  if p_mode not in ('off', 'daily', 'every') then raise exception 'Modo no válido.' using errcode = 'PT400'; end if;
  if e <> '' and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'El correo no es válido.' using errcode = 'PT400'; end if;
  insert into public.admin_notify_config (id, email, mode, updated_at) values (true, nullif(e, ''), p_mode, now())
  on conflict (id) do update set email = excluded.email, mode = excluded.mode, updated_at = now();
  return public.admin_notify_get();
end;
$$;
revoke all on function public.admin_notify_set(text, text) from public, anon;
grant execute on function public.admin_notify_set(text, text) to authenticated;

-- Para la Edge Function (service_role): tomar correos pendientes y marcar el resultado
create or replace function public.admin_email_claim(p_limit integer default 20)
returns setof public.admin_email_outbox language sql security definer set search_path = '' as $$
  update public.admin_email_outbox o set attempts = o.attempts + 1
  where o.id in (select x.id from public.admin_email_outbox x where x.status = 'pending' and x.attempts < 20
                 order by x.id limit greatest(1, least(coalesce(p_limit, 20), 50)) for update skip locked)
  returning o.*;
$$;
revoke all on function public.admin_email_claim(integer) from public, anon, authenticated;
grant execute on function public.admin_email_claim(integer) to service_role;

create or replace function public.admin_email_finish(p_id bigint, p_ok boolean, p_error text default null, p_final boolean default false)
returns void language sql security definer set search_path = '' as $$
  update public.admin_email_outbox
  set status = case when p_ok then 'sent' when p_final then 'failed' else status end,
      sent_at = case when p_ok then now() else sent_at end,
      error = case when p_ok then null else left(p_error, 300) end
  where id = p_id;
$$;
revoke all on function public.admin_email_finish(bigint, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_email_finish(bigint, boolean, text, boolean) to service_role;

-- Cada 2 min, si hay correos en cola, llama a la Edge Function (mismo esquema que la limpieza del chat)
create or replace function public.kayak_admin_notify_dispatch()
returns void language plpgsql security definer set search_path = '' as $$
declare url text; secret text;
begin
  if not exists (select 1 from public.admin_email_outbox where status = 'pending' and attempts < 20) then return; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'kayak_functions_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'kayak_cron_secret';
  if url is null or secret is null then return; end if;
  perform net.http_post(
    url := rtrim(url, '/') || '/admin-notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-kayak-cron-secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000);
end;
$$;
revoke all on function public.kayak_admin_notify_dispatch() from public, anon, authenticated;
select cron.schedule('kayak-admin-notify', '*/2 * * * *', 'select public.kayak_admin_notify_dispatch()');
