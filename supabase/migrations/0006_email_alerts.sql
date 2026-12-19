-- =====================================================================================
-- Kayak Seguro — 0006: avisos por CORREO a los contactos de emergencia (Resend)
--   * contacts.email (opcional, con revisión de formato) — set_contacts y kayak_me lo aceptan/entregan
--   * public.email_outbox: un correo por contacto con correo (mismo patrón que public.outbox de WhatsApp)
--   * Los correos se crean en el mismo lugar que los WhatsApp (_queue_whatsapp): emergencia (vigilante o SOS),
--     "estoy a salvo" (falsa alarma) y "llegó bien". Un error en el correo NUNCA impide el aviso por WhatsApp.
--   * settings.email_mode: 'off' (por defecto: los correos quedan 'simulated', no se envía nada) o 'resend'
--     (quedan 'pending' y pg_cron llama cada 30 s a la Edge Function send-email).
-- Requiere 0001 (y 0002 para pg_cron/pg_net/Vault). Idempotente: se puede volver a ejecutar.
-- Si pg_cron no existe (base local de pruebas) se omite sólo el agendamiento.
-- =====================================================================================

-- ---------------------------------------------------------------------------------
-- 1. Columnas y tablas
-- ---------------------------------------------------------------------------------
alter table public.contacts add column if not exists email text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contacts_email_format' and conrelid = 'public.contacts'::regclass) then
    alter table public.contacts add constraint contacts_email_format check (
      email is null or (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));
  end if;
end
$$;

alter table public.settings add column if not exists email_mode text not null default 'off';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'settings_email_mode_check' and conrelid = 'public.settings'::regclass) then
    alter table public.settings add constraint settings_email_mode_check check (email_mode in ('off', 'resend'));
  end if;
end
$$;

create table if not exists public.email_outbox (
  id bigserial primary key,
  trip_id uuid references public.trips (id) on delete cascade,
  kind text not null check (kind in ('emergency', 'safe', 'followup')),
  reason text,
  to_name text not null,
  to_email text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  status text not null default 'simulated' check (status in ('simulated', 'pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  error text,
  sent_at timestamptz,
  provider_id text
);
create index if not exists email_outbox_trip_idx on public.email_outbox (trip_id, id);
create index if not exists email_outbox_pending_idx on public.email_outbox (id) where status in ('pending', 'sending');

-- ---------------------------------------------------------------------------------
-- 2. Correo de los contactos: normalización (minúsculas, sin espacios; vacío = null)
-- ---------------------------------------------------------------------------------
create or replace function public._normalize_email(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(lower(btrim(coalesce(p, ''))), '')
$$;

create or replace function public._email_valid(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and char_length(p) <= 254 and p ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
$$;

create or replace function public._contacts_email_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.email := public._normalize_email(new.email);
  if new.email is not null and not public._email_valid(new.email) then
    raise exception using message = format('El correo de %s no es válido.', new.name), errcode = 'PT400';
  end if;
  return new;
end;
$$;
drop trigger if exists kayak_contacts_email_before_write on public.contacts;
create trigger kayak_contacts_email_before_write before insert or update on public.contacts
  for each row execute function public._contacts_email_before_write();

-- = 0001 + 'email' en cada contacto que lo tenga (sin correo la respuesta es idéntica a 0001)
create or replace function public.kayak_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public._uid(); t public.trips;
begin
  select * into t from public.trips where user_id = u and status <> 'arrived' order by departed_at desc limit 1;
  return jsonb_build_object(
    'user', (select jsonb_build_object('id', au.id, 'name', coalesce(p.name, ''), 'email', au.email,
              'provider', coalesce(au.raw_app_meta_data ->> 'provider', 'email'), 'createdAt', public._iso(au.created_at))
             from auth.users au left join public.profiles p on p.id = au.id where au.id = u),
    'contacts', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', c.name, 'phone', c.phone, 'email', c.email)) order by c.position, c.created_at)
                          from public.contacts c where c.user_id = u), '[]'::jsonb),
    'activeTrip', public._trip_json(t));
end;
$$;

-- = 0001 + correo opcional por contacto ({name, phone, email})
create or replace function public.set_contacts(p_contacts jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid(); e jsonb; i integer := 0; nm text; ph text; seen text[] := '{}'; em text;
begin
  if p_contacts is null or jsonb_typeof(p_contacts) <> 'array' then
    raise exception using message = 'Envía los contactos como {contacts:[{name, phone}]}.', errcode = 'PT400';
  end if;
  if jsonb_array_length(p_contacts) > 10 then
    raise exception using message = 'Máximo 10 contactos de emergencia.', errcode = 'PT400';
  end if;
  delete from public.contacts where user_id = u;
  for e in select value from jsonb_array_elements(p_contacts) loop
    i := i + 1;
    nm := btrim(coalesce(case when jsonb_typeof(e) = 'object' then e ->> 'name' end, ''));
    if nm = '' then raise exception using message = format('Falta el nombre del contacto %s.', i), errcode = 'PT400'; end if;
    if char_length(nm) > 80 then raise exception using message = format('El nombre del contacto %s es demasiado largo.', i), errcode = 'PT400'; end if;
    ph := public.normalize_phone(e ->> 'phone');
    if ph is null then
      raise exception using message = format('El teléfono de %s no es válido. Usa formato internacional, ej. +56912345678 (o 912345678 para celulares de Chile).', nm), errcode = 'PT400';
    end if;
    em := public._normalize_email(case when jsonb_typeof(e -> 'email') = 'string' then e ->> 'email' end);
    if em is not null and not public._email_valid(em) then
      raise exception using message = format('El correo de %s no es válido. Ejemplo: nombre@gmail.com', nm), errcode = 'PT400';
    end if;
    if ph = any (seen) then continue; end if;
    seen := seen || ph;
    insert into public.contacts (user_id, name, phone, position, email) values (u, nm, ph, i, em);
  end loop;
  return coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', c.name, 'phone', c.phone, 'email', c.email)) order by c.position)
                   from public.contacts c where c.user_id = u), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------
-- 3. Textos del correo
-- ---------------------------------------------------------------------------------
create or replace function public._email_subject(t public.trips, p_kind text) returns text
language sql stable set search_path = '' as $$
  select case
    when p_kind = 'safe' then format('Falsa alarma: %s está a salvo — Kayak Seguro', t.user_name)
    when p_kind = 'followup' then format('%s llegó bien a tierra — Kayak Seguro', t.user_name)
    when t.emergency_reason = 'sos' then format('ALERTA SOS: %s pide ayuda en el mar — Kayak Seguro', t.user_name)
    when t.emergency_reason = 'vuelco' then format('ALERTA: posible vuelco de %s — Kayak Seguro', t.user_name)
    when t.emergency_reason = 'no_llego' then format('ALERTA: %s no ha llegado a tierra — Kayak Seguro', t.user_name)
    else format('ALERTA: %s no confirmó su regreso del mar — Kayak Seguro', t.user_name)
  end
$$;

-- Texto del WhatsApp + link de Google Maps a la última posición (o al zarpe) + informe y ruta GPX
create or replace function public._email_body(t public.trips, p_kind text, p_body text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  url text := public._report_url(t.id, t.report_key);
  lat double precision := coalesce(t.last_lat, t.start_lat);
  lon double precision := case when t.last_lat is null then t.start_lon else t.last_lon end;
  b text := p_body;
begin
  if p_kind <> 'emergency' then
    return b || E'\n\nInforme del zarpe: ' || url || E'\n\nMensaje automático de Kayak Seguro.';
  end if;
  b := b || E'\n';
  if lat is not null then
    b := b || E'\n' || case when t.last_lat is null then 'Punto de zarpe' else 'Última posición' end
      || ' (UTM): ' || public.utm_text(lat, lon)
      || E'\nLat/Lon: ' || public._fmt_coord(lat) || ', ' || public._fmt_coord(lon)
      || E'\nVer en Google Maps: https://maps.google.com/?q=' || round(lat::numeric, 6)::text || ',' || round(lon::numeric, 6)::text;
  end if;
  b := b || E'\nInforme del zarpe (ruta completa): ' || url
    || E'\nRuta en GPX (Google Earth, OruxMaps, etc.): ' || url || '&format=gpx'
    || E'\nHora de la alerta: ' || public._fmt_time(coalesce(t.emergency_at, now())) || ' (hora de Chile)'
    || E'\n\nEmergencias marítimas: Armada de Chile 137.'
    || E'\nMensaje automático de Kayak Seguro.';
  return b;
end;
$$;

-- ---------------------------------------------------------------------------------
-- 4. _queue_whatsapp (= 0001) + un correo por contacto con correo
-- ---------------------------------------------------------------------------------
-- Un mensaje por contacto de emergencia. 'simulated' (por defecto) o 'pending' si whatsapp_mode = 'cloud'.
create or replace function public._queue_whatsapp(t public.trips, p_kind text, p_body text, p_params jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; st text := case when (public._settings()).whatsapp_mode = 'cloud' then 'pending' else 'simulated' end;
begin
  insert into public.outbox (trip_id, kind, reason, to_name, to_phone, body, template_params, status)
  select t.id, p_kind, case when p_kind = 'emergency' then coalesce(t.emergency_reason, 'no_confirmo') end,
         c.name, c.phone, p_body, p_params, st
  from public.contacts c where c.user_id = t.user_id order by c.position, c.created_at;
  get diagnostics n = row_count;
  -- 0006: correo a cada contacto que tenga correo ('simulated' o 'pending' si email_mode = 'resend')
  begin
    insert into public.email_outbox (trip_id, kind, reason, to_name, to_email, subject, body, status)
    select t.id, p_kind, case when p_kind = 'emergency' then coalesce(t.emergency_reason, 'no_confirmo') end,
           c.name, c.email, public._email_subject(t, p_kind), public._email_body(t, p_kind, p_body),
           case when (public._settings()).email_mode = 'resend' then 'pending' else 'simulated' end
    from public.contacts c where c.user_id = t.user_id and c.email is not null order by c.position, c.created_at;
  exception when others then
    raise warning '[Kayak] No se pudieron crear los correos del zarpe %: %', t.id, sqlerrm;
  end;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------------
-- 5. Cola para la Edge Function send-email (máximo 3 intentos por correo)
-- ---------------------------------------------------------------------------------
create or replace function public.kayak_claim_email_outbox(p_limit integer default 20) returns setof public.email_outbox
language plpgsql security definer set search_path = '' as $$
begin
  -- 'sending' por más de 5 min sin resultado y sin intentos restantes => fallido
  update public.email_outbox set status = 'failed', error = coalesce(error, 'Sin respuesta del envío después de 3 intentos.')
  where status = 'sending' and claimed_at < now() - interval '5 minutes' and attempts >= 3;
  return query
  update public.email_outbox o set status = 'sending', attempts = o.attempts + 1, claimed_at = now()
  where o.id in (
    select x.id from public.email_outbox x
    where x.attempts < 3 and (x.status = 'pending' or (x.status = 'sending' and x.claimed_at < now() - interval '5 minutes'))
    order by x.id limit greatest(1, least(p_limit, 100)) for update skip locked)
  returning o.*;
end;
$$;

-- Datos para adjuntar la ruta GPX (sólo service role)
create or replace function public.kayak_email_trip(p_trip uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._trip_json(t, true) from public.trips t where t.id = p_trip
$$;

-- pg_cron: sólo llama a send-email si email_mode = 'resend' y hay correos por enviar
create or replace function public.kayak_dispatch_email() returns bigint
language plpgsql security definer set search_path = '' as $$
declare url text; secret text;
begin
  if coalesce((select s.email_mode from public.settings s where s.id), 'off') <> 'resend' then return null; end if;
  if not exists (select 1 from public.email_outbox
                 where attempts < 3 and (status = 'pending' or (status = 'sending' and claimed_at < now() - interval '5 minutes'))) then
    return null;
  end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'kayak_functions_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'kayak_cron_secret' limit 1;
  if coalesce(url, '') = '' or coalesce(secret, '') = '' then
    raise warning '[Kayak] email_mode=resend pero faltan los secretos kayak_functions_url / kayak_cron_secret en Vault';
    return null;
  end if;
  return net.http_post(
    url := rtrim(url, '/') || '/send-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-kayak-cron-secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000);
end;
$$;

-- ---------------------------------------------------------------------------------
-- 6. Seguridad: RLS + permisos
-- ---------------------------------------------------------------------------------
alter table public.email_outbox enable row level security;
revoke all on table public.email_outbox from anon, authenticated;
revoke all on sequence public.email_outbox_id_seq from anon, authenticated;
grant select on public.email_outbox to authenticated;

-- El dueño ve los correos de SUS zarpes; nadie más (service role aparte)
drop policy if exists email_outbox_owner_select on public.email_outbox;
create policy email_outbox_owner_select on public.email_outbox for select to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid())));

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      '_normalize_email', '_email_valid', '_contacts_email_before_write', '_email_subject', '_email_body',
      'kayak_claim_email_outbox', 'kayak_email_trip', 'kayak_dispatch_email', 'kayak_me', 'set_contacts', '_queue_whatsapp')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('kayak_me', 'set_contacts') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------------
-- 7. pg_cron (cron.schedule con el mismo nombre reemplaza el trabajo: idempotente)
-- ---------------------------------------------------------------------------------
do $$
begin
  if to_regproc('cron.schedule') is not null then
    perform cron.schedule('kayak-send-email', '30 seconds', 'select public.kayak_dispatch_email()');
  else
    raise notice 'pg_cron no está instalado (base local de pruebas): no se agenda kayak-send-email.';
  end if;
end
$$;
