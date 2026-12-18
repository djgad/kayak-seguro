-- =====================================================================================
-- Kayak Seguro — esquema Supabase (v1 + v2 de CONTRACT.md)
-- Reemplaza al servidor Node (server/) para que la app hable sólo con Supabase.
--   * Tablas con RLS: profiles, contacts, trips, positions, catches, alerts, outbox, settings
--   * RPC SECURITY DEFINER con las mismas validaciones y mensajes en español del servidor
--   * Vigilante public.kayak_watchdog(p_now) = reglas de server/src/watchdog.js (lo agenda 0002_cron.sql)
--   * Textos de WhatsApp idénticos a server/src/notify/whatsapp.js (quedan en public.outbox)
-- Idempotente: se puede volver a ejecutar sin perder datos.
-- Errores: SQLSTATE 'PTnnn' => PostgREST responde HTTP nnn con el mensaje en español.
-- =====================================================================================

-- ---------------------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------------------
create table if not exists public.settings (
  id boolean primary key default true check (id),
  alarm_minutes_before integer not null default 20 check (alarm_minutes_before >= 0),
  escalation_grace_minutes integer not null default 0 check (escalation_grace_minutes >= 0),
  return_grace_minutes integer not null default 30 check (return_grace_minutes >= 0),
  return_check_minutes_before integer not null default 10 check (return_check_minutes_before >= 0),
  nearby_radius_km double precision not null default 5 check (nearby_radius_km > 0),
  whatsapp_mode text not null default 'simulate' check (whatsapp_mode in ('simulate', 'cloud')),
  -- URL pública del proyecto (https://<ref>.supabase.co). Se usa para armar el link del informe.
  public_url text,
  -- Opcional: base completa del informe (ej. un dominio propio). Se le agrega ?trip=<id>&k=<clave>.
  report_base_url text,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 80),
  created_at timestamptz not null default now()
);

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, phone)
);
create index if not exists contacts_user_idx on public.contacts (user_id, position);

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  user_name text not null default '',
  status text not null default 'active' check (status in ('active', 'alarm', 'returning', 'emergency', 'arrived')),
  departed_at timestamptz not null default now(),
  eta timestamptz not null,
  alarm_at timestamptz not null,
  alarm_triggered_at timestamptz,           -- cuándo sonó la alarma (también evita repetirla)
  confirmed_at timestamptz,
  return_deadline timestamptz,
  return_check_at timestamptz,
  arrival_check_at timestamptz,             -- cuándo se avisó "¿ya llegaste?" (una vez por plazo)
  arrived_at timestamptz,
  emergency_at timestamptz,
  emergency_reason text check (emergency_reason in ('no_confirmo', 'no_llego', 'sos', 'vuelco')),
  emergency_notified_at timestamptz,        -- avisos de emergencia ya enviados (lo limpia "estoy a salvo")
  followup_sent_at timestamptz,             -- aviso "llegó bien" ya enviado
  nearby_notified uuid[] not null default '{}',       -- todos los kayakistas avisados en este zarpe
  last_nearby_notified uuid[],                        -- los avisados en la última emergencia
  sos jsonb,
  safe_at timestamptz,
  start_lat double precision, start_lon double precision, start_t timestamptz,
  last_lat double precision, last_lon double precision, last_t timestamptz,
  last_accuracy double precision, last_speed double precision, last_heading double precision,
  last_seen_at timestamptz,
  weather_at_departure jsonb,
  report_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
create unique index if not exists trips_one_open_per_user on public.trips (user_id) where status <> 'arrived';
create index if not exists trips_user_departed_idx on public.trips (user_id, departed_at desc);
create index if not exists trips_open_status_idx on public.trips (status) where status <> 'arrived';

create table if not exists public.positions (
  id bigserial primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  accuracy double precision,
  speed double precision,
  heading double precision,
  t timestamptz not null,
  unique (trip_id, t)
);

create table if not exists public.catches (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  species text not null,
  size_cm double precision,
  weight_kg double precision,
  released boolean not null default false,
  note text,
  lat double precision,
  lon double precision,
  t timestamptz not null default now(),
  utm_text text,
  created_at timestamptz not null default now()
);
create index if not exists catches_trip_idx on public.catches (trip_id, t);
create index if not exists catches_user_idx on public.catches (user_id, t desc);

create table if not exists public.alerts (
  id bigserial primary key,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  trip_id uuid references public.trips (id) on delete cascade,
  kind text not null check (kind in ('trip_alarm', 'arrival_check', 'emergency_nearby', 'emergency_resolved')),
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists alerts_recipient_idx on public.alerts (recipient_id, id desc);

create table if not exists public.outbox (
  id bigserial primary key,
  trip_id uuid references public.trips (id) on delete cascade,
  kind text not null check (kind in ('emergency', 'safe', 'followup')),
  reason text,
  to_name text not null,
  to_phone text not null,
  body text not null,
  template_params jsonb not null default '[]',
  created_at timestamptz not null default now(),
  status text not null default 'simulated' check (status in ('simulated', 'pending', 'sending', 'sent', 'failed')),
  error text,
  sent_at timestamptz,
  wa_message_id text
);
create index if not exists outbox_trip_idx on public.outbox (trip_id, id);
create index if not exists outbox_pending_idx on public.outbox (id) where status = 'pending';

-- ---------------------------------------------------------------------------------
-- 2. Funciones auxiliares (puras)
-- ---------------------------------------------------------------------------------
create or replace function public._iso(p timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case when p is null then null else to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$$;

-- "HH:MM" en hora de Chile (como formatTime del servidor); '—' si no hay fecha
create or replace function public._fmt_time(p timestamptz) returns text
language sql stable set search_path = '' as $$
  select case when p is null then '—' else to_char(p at time zone 'America/Santiago', 'HH24:MI') end
$$;

create or replace function public._fmt_coord(p double precision) returns text
language sql immutable set search_path = '' as $$
  select round(p::numeric, 5)::text
$$;

-- Port exacto de shared/utm.js (Snyder, USGS PP 1395)
create or replace function public._utm(p_lat double precision, p_lon double precision,
  out zone integer, out band text, out hemisphere text, out easting double precision, out northing double precision)
language plpgsql immutable set search_path = '' as $$
declare
  a constant double precision := 6378137.0::double precision;
  f constant double precision := 1::double precision / 298.257223563::double precision;
  k0 constant double precision := 0.9996::double precision;
  e2 double precision;
  ep2 double precision;
  lon0 double precision; phi double precision; lam double precision;
  n double precision; tt double precision; c double precision; aa double precision; m double precision;
  letters constant text := 'CDEFGHJKLMNPQRSTUVWXX';
begin
  if p_lat is null or p_lon is null or p_lat = 'NaN'::double precision or p_lon = 'NaN'::double precision then
    raise exception using message = 'lat/lon inválidos', errcode = 'PT400';
  end if;
  e2 := f * (2 - f);
  ep2 := e2 / (1 - e2);
  zone := floor((p_lon + 180) / 6)::integer + 1;
  if p_lat >= 56 and p_lat < 64 and p_lon >= 3 and p_lon < 12 then zone := 32; end if;
  if p_lat >= 72 and p_lat < 84 then
    if p_lon >= 0 and p_lon < 9 then zone := 31;
    elsif p_lon >= 9 and p_lon < 21 then zone := 33;
    elsif p_lon >= 21 and p_lon < 33 then zone := 35;
    elsif p_lon >= 33 and p_lon < 42 then zone := 37;
    end if;
  end if;
  lon0 := ((zone - 1) * 6 - 180 + 3) * pi() / 180;
  phi := p_lat * pi() / 180;
  lam := p_lon * pi() / 180;
  n := a / sqrt(1 - e2 * sin(phi) ^ 2);
  tt := tan(phi) ^ 2;
  c := ep2 * cos(phi) ^ 2;
  aa := cos(phi) * (lam - lon0);
  m := a * (
      (1 - e2 / 4 - 3 * e2 ^ 2 / 64 - 5 * e2 ^ 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 ^ 2 / 32 + 45 * e2 ^ 3 / 1024) * sin(2 * phi)
    + (15 * e2 ^ 2 / 256 + 45 * e2 ^ 3 / 1024) * sin(4 * phi)
    - (35 * e2 ^ 3 / 3072) * sin(6 * phi));
  easting := k0 * n * (aa + (1 - tt + c) * aa ^ 3 / 6
    + (5 - 18 * tt + tt ^ 2 + 72 * c - 58 * ep2) * aa ^ 5 / 120) + 500000;
  northing := k0 * (m + n * tan(phi) * (aa ^ 2 / 2
    + (5 - tt + 9 * c + 4 * c ^ 2) * aa ^ 4 / 24
    + (61 - 58 * tt + tt ^ 2 + 600 * c - 330 * ep2) * aa ^ 6 / 720));
  hemisphere := case when p_lat < 0 then 'S' else 'N' end;
  if p_lat < 0 then northing := northing + 10000000; end if;
  band := case when p_lat < -80 or p_lat > 84 then 'Z' else substr(letters, floor((p_lat + 80) / 8)::integer + 1, 1) end;
end;
$$;

-- "19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)" (= formatUTM de shared/utm.js)
create or replace function public.utm_text(p_lat double precision, p_lon double precision) returns text
language sql immutable set search_path = '' as $$
  select u.zone || u.band || ' ' || round(u.easting::numeric, 2)::text || ' E '
      || round(u.northing::numeric, 2)::text || ' N (WGS84 / UTM ' || u.zone || u.hemisphere || ')'
  from public._utm(p_lat, p_lon) u
$$;

-- = utmInfo del servidor: {zone, band, hemisphere, easting, northing, text}
create or replace function public._utm_json(p_lat double precision, p_lon double precision) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('zone', u.zone, 'band', u.band, 'hemisphere', u.hemisphere,
    'easting', round(u.easting::numeric, 2), 'northing', round(u.northing::numeric, 2),
    'text', public.utm_text(p_lat, p_lon))
  from public._utm(p_lat, p_lon) u
$$;

create or replace function public._haversine_km(lat1 double precision, lon1 double precision, lat2 double precision, lon2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 2 * 6371008.8 * asin(sqrt(
      sin(((lat2 - lat1) * pi() / 180) / 2) ^ 2
    + cos(lat1 * pi() / 180) * cos(lat2 * pi() / 180) * sin(((lon2 - lon1) * pi() / 180) / 2) ^ 2)) / 1000
$$;

-- Port de normalizePhone (server/src/util.js): E.164; Chile 9 dígitos -> +56XXXXXXXXX
create or replace function public.normalize_phone(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare s text; d text;
begin
  if p is null then return null; end if;
  s := regexp_replace(btrim(p), '[[:space:]().-]', '', 'g');
  if s = '' then return null; end if;
  if left(s, 2) = '00' then s := '+' || substr(s, 3); end if;
  if left(s, 1) = '+' then
    d := substr(s, 2);
    if d !~ '^[0-9]{8,15}$' or left(d, 1) = '0' then return null; end if;
    if left(d, 2) = '56' and length(d) <> 11 then return null; end if;
    return '+' || d;
  end if;
  if s !~ '^[0-9]+$' then return null; end if;
  if length(s) = 9 then return '+56' || s; end if;
  if length(s) = 11 and left(s, 2) = '56' then return '+' || s; end if;
  return null;
end;
$$;

-- Número desde jsonb (número o texto numérico); null si no es número finito
create or replace function public._jnum(p jsonb) returns double precision
language plpgsql immutable set search_path = '' as $$
declare v double precision;
begin
  if p is null then return null; end if;
  if jsonb_typeof(p) = 'number' then v := (p #>> '{}')::double precision;
  elsif jsonb_typeof(p) = 'string' and (p #>> '{}') ~ '^\s*[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?\s*$' then
    v := btrim(p #>> '{}')::double precision;
  else return null;
  end if;
  if v in ('Infinity'::double precision, '-Infinity'::double precision) or v = 'NaN'::double precision then return null; end if;
  return v;
end;
$$;

create or replace function public._settings() returns public.settings
language sql stable security definer set search_path = '' as $$
  select s from public.settings s where s.id limit 1
$$;

create or replace function public._uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then
    raise exception using message = 'Sesión inválida o expirada. Vuelve a iniciar sesión.', errcode = 'PT401';
  end if;
  return u;
end;
$$;

create or replace function public._report_url(p_trip_id uuid, p_key text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s public.settings := public._settings(); q text;
begin
  q := 'trip=' || p_trip_id::text || '&k=' || p_key;
  if coalesce(btrim(s.report_base_url), '') <> '' then
    return rtrim(btrim(s.report_base_url), '?&') || case when s.report_base_url like '%?%' then '&' else '?' end || q;
  end if;
  return coalesce(rtrim(btrim(s.public_url), '/'), '') || '/functions/v1/report?' || q;
end;
$$;

-- Objeto trip igual al serialize() del servidor (camelCase, horas ISO UTC)
create or replace function public._trip_json(t public.trips, p_track boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.settings := public._settings(); j jsonb;
begin
  if t.id is null then return null; end if;
  j := jsonb_build_object(
    'id', t.id, 'userId', t.user_id, 'userName', t.user_name, 'status', t.status,
    'departedAt', public._iso(t.departed_at), 'eta', public._iso(t.eta), 'alarmAt', public._iso(t.alarm_at),
    'alarmTriggeredAt', public._iso(t.alarm_triggered_at), 'confirmedAt', public._iso(t.confirmed_at),
    'arrivedAt', public._iso(t.arrived_at), 'emergencyAt', public._iso(t.emergency_at),
    'startPosition', case when t.start_lat is null then null else jsonb_build_object(
        'lat', t.start_lat, 'lon', t.start_lon, 't', public._iso(t.start_t), 'utm', public._utm_json(t.start_lat, t.start_lon)) end,
    'lastPosition', case when t.last_lat is null then null else jsonb_build_object(
        'lat', t.last_lat, 'lon', t.last_lon, 't', public._iso(t.last_t), 'accuracy', t.last_accuracy,
        'speed', t.last_speed, 'heading', t.last_heading, 'utm', public._utm_json(t.last_lat, t.last_lon),
        'utmText', public.utm_text(t.last_lat, t.last_lon)) end,
    'pointCount', (select count(*) from public.positions p where p.trip_id = t.id),
    'reportKey', t.report_key,
    'reportUrl', public._report_url(t.id, t.report_key),
    'alarmMinutesBefore', s.alarm_minutes_before,
    'emergencyReason', t.emergency_reason,
    'returnDeadline', public._iso(t.return_deadline), 'returnCheckAt', public._iso(t.return_check_at),
    'arrivalCheckAt', public._iso(t.arrival_check_at), 'sos', t.sos, 'safeAt', public._iso(t.safe_at),
    'lastSeenAt', public._iso(t.last_seen_at), 'weatherAtDeparture', t.weather_at_departure,
    'catchCount', (select count(*) from public.catches c where c.trip_id = t.id));
  if p_track then
    j := j || jsonb_build_object('track', coalesce((
      select jsonb_agg(jsonb_build_object('lat', p.lat, 'lon', p.lon, 't', public._iso(p.t), 'accuracy', p.accuracy,
                                          'speed', p.speed, 'heading', p.heading) order by p.t)
      from public.positions p where p.trip_id = t.id), '[]'::jsonb));
  end if;
  return j;
end;
$$;

-- Zarpe propio con bloqueo (404 si no existe o no es tuyo)
create or replace function public._own_trip(p_trip uuid) returns public.trips
language plpgsql security definer set search_path = '' as $$
declare t public.trips; u uuid := public._uid();
begin
  select * into t from public.trips where id = p_trip for update;
  if not found or t.user_id <> u then
    raise exception using message = 'Zarpe no encontrado.', errcode = 'PT404';
  end if;
  return t;
end;
$$;

-- Valida una hora de arribo como parseEta del servidor
create or replace function public._check_eta(p_eta timestamptz, p_field text default 'eta') returns timestamptz
language plpgsql stable set search_path = '' as $$
begin
  if p_eta is null then
    raise exception using message = 'Debes indicar la hora estimada de arribo a tierra (eta).', errcode = 'PT400';
  end if;
  if p_eta <= now() then
    raise exception using message = 'La hora estimada de arribo debe ser en el futuro.', errcode = 'PT400';
  end if;
  if p_eta - now() > interval '24 hours' then
    raise exception using message = 'La hora estimada de arribo no puede ser más de 24 horas desde ahora.', errcode = 'PT400';
  end if;
  return p_eta;
end;
$$;

-- ---------------------------------------------------------------------------------
-- 3. Textos de los avisos (idénticos a server/src/notify/whatsapp.js)
-- ---------------------------------------------------------------------------------
create or replace function public._pos_text(t public.trips) returns text
language sql stable set search_path = '' as $$
  select case when t.last_lat is null
    then 'No hay posición GPS registrada (revisar el punto de zarpe en el informe).'
    else 'Última posición: ' || public.utm_text(t.last_lat, t.last_lon) || ' | lat ' || public._fmt_coord(t.last_lat)
      || ', lon ' || public._fmt_coord(t.last_lon) || ' a las ' || public._fmt_time(t.last_t) || '.' end
$$;

-- Variables de la plantilla de alerta: [nombre, zarpe, arribo, utm, latlon, informe]
create or replace function public._emergency_params(t public.trips, p_url text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_array(t.user_name, public._fmt_time(t.departed_at), public._fmt_time(t.eta),
    case when t.last_lat is null then 'sin posición GPS registrada' else public.utm_text(t.last_lat, t.last_lon) end,
    case when t.last_lat is null then 'sin posición GPS registrada'
      else 'lat ' || public._fmt_coord(t.last_lat) || ', lon ' || public._fmt_coord(t.last_lon) || ' a las ' || public._fmt_time(t.last_t) end,
    p_url)
$$;

create or replace function public._emergency_text(t public.trips, p_url text) returns text
language plpgsql stable set search_path = '' as $$
declare
  armada constant text := 'Si no logras comunicarte, llama a la Armada (emergencias marítimas 137).';
  pos text := public._pos_text(t);
  informe text := 'Ruta completa e informe para la Gobernación Marítima: ' || p_url || '.';
  reason text := coalesce(t.emergency_reason, 'no_confirmo');
  head text; note text;
begin
  if reason = 'no_llego' then
    return format('🚨 ALERTA KAYAK SEGURO: %s confirmó a las %s que volvía, debía llegar a las %s (se esperó hasta las %s, hora de Chile) y no ha marcado su llegada a tierra. Zarpó a las %s. %s %s %s',
      t.user_name, public._fmt_time(t.confirmed_at), public._fmt_time(t.eta), public._fmt_time(t.return_deadline),
      public._fmt_time(t.departed_at), pos, informe, armada);
  end if;
  if reason in ('sos', 'vuelco') then
    if reason = 'vuelco' then
      head := format('🆘 ALERTA KAYAK SEGURO: posible vuelco detectado de %s a las %s (hora de Chile).', t.user_name, public._fmt_time((t.sos ->> 'at')::timestamptz));
    else
      head := format('🆘 ALERTA KAYAK SEGURO: %s activó SOS a las %s (hora de Chile).', t.user_name, public._fmt_time((t.sos ->> 'at')::timestamptz));
    end if;
    note := case when coalesce(t.sos ->> 'note', '') <> '' then format(' Mensaje: "%s".', t.sos ->> 'note') else '' end;
    return format('%s%s Zarpó a las %s y su arribo estimado era a las %s. %s %s Llama a la Armada (emergencias marítimas 137) si no logras comunicarte de inmediato.',
      head, note, public._fmt_time(t.departed_at), public._fmt_time(t.eta), pos, informe);
  end if;
  return format('🚨 ALERTA KAYAK SEGURO: %s zarpó a las %s y debía llegar a tierra a las %s (hora de Chile) y no ha confirmado su regreso. %s %s %s',
    t.user_name, public._fmt_time(t.departed_at), public._fmt_time(t.eta), pos, informe, armada);
end;
$$;

create or replace function public._nearby_text(t public.trips, p_url text) returns text
language plpgsql stable set search_path = '' as $$
declare
  pos text := case when t.last_lat is null then 'sin posición registrada'
    else public.utm_text(t.last_lat, t.last_lon) || ' | lat ' || public._fmt_coord(t.last_lat) || ', lon ' || public._fmt_coord(t.last_lon) end;
  reason text := coalesce(t.emergency_reason, 'no_confirmo');
  tail text := 'Última posición: ' || pos || '. Informe: ' || p_url || '. Emergencias marítimas: Armada 137.';
begin
  if reason = 'sos' then return format('🆘 %s activó SOS cerca de ti a las %s. %s', t.user_name, public._fmt_time((t.sos ->> 'at')::timestamptz), tail); end if;
  if reason = 'vuelco' then return format('🆘 Posible vuelco detectado de %s cerca de ti a las %s. %s', t.user_name, public._fmt_time((t.sos ->> 'at')::timestamptz), tail); end if;
  if reason = 'no_llego' then
    return format('⚠️ Kayakista cerca de ti no ha llegado a tierra: %s confirmó a las %s que volvía y debía llegar a las %s. %s',
      t.user_name, public._fmt_time(t.confirmed_at), public._fmt_time(t.eta), tail);
  end if;
  return format('⚠️ Kayakista cerca de ti sin confirmar regreso: %s (debía llegar a las %s). Última posición: %s. Informe: %s',
    t.user_name, public._fmt_time(t.eta), pos, p_url);
end;
$$;

create or replace function public._followup_text(t public.trips) returns text
language sql stable set search_path = '' as $$
  select format('✅ KAYAK SEGURO: %s marcó su llegada a tierra a las %s (hora de Chile). Está todo bien, la alerta anterior queda cancelada. Si ya avisaste a la Armada, infórmales que la persona apareció.',
    t.user_name, public._fmt_time(t.arrived_at))
$$;

create or replace function public._safe_text(t public.trips) returns text
language sql stable set search_path = '' as $$
  select format('✅ KAYAK SEGURO: %s está a salvo (falsa alarma). Avisó a las %s que sigue en el mar; su nueva hora estimada de arribo es %s (hora de Chile). La alerta anterior queda cancelada. Si ya avisaste a la Armada (137), infórmales que fue una falsa alarma.',
    t.user_name, public._fmt_time(t.safe_at), public._fmt_time(t.eta))
$$;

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
  return n;
end;
$$;

-- ---------------------------------------------------------------------------------
-- 4. Lógica interna (sin auth: la llaman las RPC ya validadas y el vigilante)
-- ---------------------------------------------------------------------------------

-- Agrega puntos (dedupe por (trip,t)); actualiza última posición. = addPoints del servidor.
create or replace function public._add_points(p_trip uuid, p_points jsonb, p_now timestamptz default clock_timestamp()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_trip public.trips; e jsonb; v_lat double precision; v_lon double precision; ts timestamptz; tnum double precision;
  accepted integer := 0; rejected integer := 0; n integer; lp record;
begin
  if p_points is null or jsonb_typeof(p_points) <> 'array' then
    raise exception using message = 'Envía los puntos como {points:[{lat, lon, accuracy, speed, heading, t}]}.', errcode = 'PT400';
  end if;
  if jsonb_array_length(p_points) > 10000 then
    raise exception using message = 'Demasiados puntos en un solo envío (máximo 10000).', errcode = 'PT400';
  end if;
  select * into v_trip from public.trips where id = p_trip;
  for e in select value from jsonb_array_elements(p_points) loop
    if jsonb_typeof(e) <> 'object' then rejected := rejected + 1; continue; end if;
    v_lat := public._jnum(e -> 'lat'); v_lon := public._jnum(e -> 'lon');
    if v_lat is null or v_lon is null or v_lat < -90 or v_lat > 90 or v_lon < -180 or v_lon > 180 then rejected := rejected + 1; continue; end if;
    ts := null;
    if e -> 't' is null or jsonb_typeof(e -> 't') = 'null' or (e ->> 't') = '' then ts := p_now;
    elsif jsonb_typeof(e -> 't') = 'number' then
      tnum := public._jnum(e -> 't');
      if tnum is not null then ts := 'epoch'::timestamptz + interval '1 millisecond' * round(tnum); end if;
    elsif jsonb_typeof(e -> 't') = 'string' then
      begin ts := (e ->> 't')::timestamptz; exception when others then ts := null; end;
    end if;
    if ts is null or ts > p_now + interval '10 minutes' then rejected := rejected + 1; continue; end if;
    insert into public.positions (trip_id, user_id, lat, lon, accuracy, speed, heading, t)
    values (v_trip.id, v_trip.user_id, v_lat, v_lon, public._jnum(e -> 'accuracy'), public._jnum(e -> 'speed'), public._jnum(e -> 'heading'), ts)
    on conflict (trip_id, t) do nothing;
    get diagnostics n = row_count;
    accepted := accepted + n;
  end loop;
  if accepted > 0 then
    select p.* into lp from public.positions p where p.trip_id = v_trip.id order by p.t desc limit 1;
    update public.trips set last_lat = lp.lat, last_lon = lp.lon, last_t = lp.t, last_accuracy = lp.accuracy,
      last_speed = lp.speed, last_heading = lp.heading, last_seen_at = lp.t
    where id = v_trip.id returning * into v_trip;
  end if;
  return jsonb_build_object('ok', true, 'accepted', accepted, 'rejected', rejected,
    'lastPosition', public._trip_json(v_trip) -> 'lastPosition');
end;
$$;

-- Plazo de llegada al confirmar: (base) + gracia; si la base ya pasó se cuenta desde ahora
create or replace function public._set_return_deadline(p_trip uuid, p_base timestamptz, p_now timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.settings := public._settings(); dl timestamptz;
begin
  dl := greatest(p_base, p_now) + make_interval(mins => s.return_grace_minutes);
  update public.trips set return_deadline = dl, return_check_at = dl - make_interval(mins => s.return_check_minutes_before),
    arrival_check_at = null where id = p_trip;
end;
$$;

-- Declara emergencia y avisa a cercanos (alerts) + contactos (outbox). Idempotente por emergencia.
create or replace function public._escalate(p_trip uuid, p_reason text, p_now timestamptz default now()) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  s public.settings := public._settings(); t public.trips; url text; clat double precision; clon double precision; ct timestamptz;
  ids uuid[] := '{}'; r record; v_payload jsonb; ntext text;
begin
  select * into t from public.trips where id = p_trip for update;
  if not found or t.emergency_notified_at is not null or t.status = 'arrived' then return false; end if;
  update public.trips set status = 'emergency', emergency_reason = p_reason, emergency_at = p_now, emergency_notified_at = p_now
  where id = p_trip returning * into t;
  url := public._report_url(t.id, t.report_key);
  clat := coalesce(t.last_lat, t.start_lat); clon := case when t.last_lat is null then t.start_lon else t.last_lon end;
  ct := case when t.last_lat is null then t.start_t else t.last_t end;
  ntext := public._nearby_text(t, url);
  v_payload := jsonb_build_object('tripId', t.id, 'userName', t.user_name,
    'lastPosition', case when clat is null then null else jsonb_build_object('lat', clat, 'lon', clon, 't', public._iso(ct),
        'utm', public._utm_json(clat, clon), 'utmText', public.utm_text(clat, clon)) end,
    'reportUrl', url, 'eta', public._iso(t.eta), 'reason', p_reason,
    'sos', case when p_reason in ('sos', 'vuelco') then t.sos end, 'text', ntext);
  if clat is not null then
    for r in
      select o.user_id, round(public._haversine_km(clat, clon, o.last_lat, o.last_lon)::numeric, 3)::double precision as d
      from public.trips o
      where o.status in ('active', 'alarm', 'returning', 'emergency') and o.last_lat is not null and o.user_id <> t.user_id
        and public._haversine_km(clat, clon, o.last_lat, o.last_lon) <= s.nearby_radius_km
      order by 2
    loop
      insert into public.alerts (recipient_id, trip_id, kind, payload, created_at)
      values (r.user_id, t.id, 'emergency_nearby', v_payload || jsonb_build_object('distanceKm', r.d), p_now);
      ids := ids || r.user_id;
    end loop;
  end if;
  update public.trips set
    nearby_notified = array(select distinct x from unnest(t.nearby_notified || ids) x),
    last_nearby_notified = ids
  where id = t.id;
  perform public._queue_whatsapp(t, 'emergency', public._emergency_text(t, url), public._emergency_params(t, url));
  return true;
end;
$$;

-- "Estoy a salvo" (falsa alarma): avisa a contactos y a los cercanos que recibieron la alerta
create or replace function public._resolve_safe(p_trip uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.trips; notified uuid[];
begin
  select * into t from public.trips where id = p_trip for update;
  notified := coalesce(t.last_nearby_notified, t.nearby_notified, '{}');
  update public.trips set emergency_notified_at = null where id = p_trip returning * into t;
  insert into public.alerts (recipient_id, trip_id, kind, payload, created_at)
  select u, t.id, 'emergency_resolved',
         jsonb_build_object('tripId', t.id, 'userName', t.user_name, 'reason', 'safe', 'eta', public._iso(t.eta)), p_now
  from unnest(notified) u;
  perform public._queue_whatsapp(t, 'safe', public._safe_text(t), jsonb_build_array(t.user_name, public._fmt_time(t.eta)));
end;
$$;

-- Llegó a tierra después de una emergencia: "llegó bien" a contactos y cercanos avisados (una vez)
create or replace function public._resolve_emergency(p_trip uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.trips;
begin
  select * into t from public.trips where id = p_trip for update;
  if t.followup_sent_at is not null then return; end if;
  update public.trips set followup_sent_at = p_now where id = p_trip returning * into t;
  insert into public.alerts (recipient_id, trip_id, kind, payload, created_at)
  select u, t.id, 'emergency_resolved',
         jsonb_build_object('tripId', t.id, 'userName', t.user_name, 'arrivedAt', public._iso(t.arrived_at), 'reason', 'arrived'), p_now
  from unnest(t.nearby_notified) u;
  perform public._queue_whatsapp(t, 'followup', public._followup_text(t), jsonb_build_array(t.user_name, public._fmt_time(t.arrived_at)));
end;
$$;

-- ---------------------------------------------------------------------------------
-- 5. Triggers
-- ---------------------------------------------------------------------------------
create or replace function public._on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
                                nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
                                split_part(coalesce(new.email, ''), '@', 1), ''), 80))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists kayak_on_auth_user_created on auth.users;
create trigger kayak_on_auth_user_created after insert on auth.users
  for each row execute function public._on_auth_user_created();

-- Contactos: nombre y teléfono normalizados (mismos mensajes que PUT /api/me/contacts)
create or replace function public._contacts_before_write() returns trigger
language plpgsql set search_path = '' as $$
declare ph text;
begin
  new.name := btrim(coalesce(new.name, ''));
  if new.name = '' then raise exception using message = 'Falta el nombre del contacto.', errcode = 'PT400'; end if;
  if char_length(new.name) > 80 then raise exception using message = format('El nombre de %s es demasiado largo.', left(new.name, 20)), errcode = 'PT400'; end if;
  ph := public.normalize_phone(new.phone);
  if ph is null then
    raise exception using message = format('El teléfono de %s no es válido. Usa formato internacional, ej. +56912345678 (o 912345678 para celulares de Chile).', new.name), errcode = 'PT400';
  end if;
  new.phone := ph;
  if tg_op = 'INSERT' and auth.uid() is not null then new.user_id := auth.uid(); end if;
  return new;
end;
$$;
drop trigger if exists kayak_contacts_before_write on public.contacts;
create trigger kayak_contacts_before_write before insert or update on public.contacts
  for each row execute function public._contacts_before_write();

-- Capturas: validación de catches.js, posición por defecto = última del zarpe, utm_text calculado
create or replace function public._catches_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.trips; u uuid := auth.uid();
begin
  select * into t from public.trips where id = new.trip_id;
  if not found or (u is not null and t.user_id <> u) then
    raise exception using message = 'Zarpe no encontrado.', errcode = 'PT404';
  end if;
  new.user_id := t.user_id;
  new.species := btrim(coalesce(new.species, ''));
  if new.species = '' then raise exception using message = 'Indica la especie (species).', errcode = 'PT400'; end if;
  if char_length(new.species) > 60 then raise exception using message = 'El nombre de la especie es demasiado largo (máximo 60 caracteres).', errcode = 'PT400'; end if;
  if new.size_cm is not null and new.size_cm < 0 then raise exception using message = 'El largo (sizeCm) no puede ser negativo.', errcode = 'PT400'; end if;
  if new.size_cm is not null and new.size_cm > 1000 then raise exception using message = 'El largo (sizeCm) es demasiado grande (máximo 1000).', errcode = 'PT400'; end if;
  if new.weight_kg is not null and new.weight_kg < 0 then raise exception using message = 'El peso (weightKg) no puede ser negativo.', errcode = 'PT400'; end if;
  if new.weight_kg is not null and new.weight_kg > 1000 then raise exception using message = 'El peso (weightKg) es demasiado grande (máximo 1000).', errcode = 'PT400'; end if;
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  if char_length(new.note) > 500 then raise exception using message = 'La nota es demasiado larga (máximo 500 caracteres).', errcode = 'PT400'; end if;
  new.released := coalesce(new.released, false);
  if (new.lat is null) <> (new.lon is null) or new.lat < -90 or new.lat > 90 or new.lon < -180 or new.lon > 180 then
    raise exception using message = 'Las coordenadas de la captura (lat, lon) no son válidas.', errcode = 'PT400';
  end if;
  if new.lat is null and t.last_lat is not null then new.lat := t.last_lat; new.lon := t.last_lon; end if;
  new.t := coalesce(new.t, now());
  if new.t > now() + interval '10 minutes' then raise exception using message = 'La hora de la captura no puede estar en el futuro.', errcode = 'PT400'; end if;
  if (select count(*) from public.catches c where c.trip_id = t.id) >= 500 then
    raise exception using message = 'Máximo 500 capturas por zarpe.', errcode = 'PT400';
  end if;
  new.utm_text := case when new.lat is null then null else public.utm_text(new.lat, new.lon) end;
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists kayak_catches_before_insert on public.catches;
create trigger kayak_catches_before_insert before insert on public.catches
  for each row execute function public._catches_before_insert();

-- ---------------------------------------------------------------------------------
-- 6. RPC para la app (supabase.rpc). Todas verifican auth.uid().
-- ---------------------------------------------------------------------------------
create or replace function public.kayak_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public._uid(); t public.trips;
begin
  select * into t from public.trips where user_id = u and status <> 'arrived' order by departed_at desc limit 1;
  return jsonb_build_object(
    'user', (select jsonb_build_object('id', au.id, 'name', coalesce(p.name, ''), 'email', au.email,
              'provider', coalesce(au.raw_app_meta_data ->> 'provider', 'email'), 'createdAt', public._iso(au.created_at))
             from auth.users au left join public.profiles p on p.id = au.id where au.id = u),
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'phone', c.phone) order by c.position, c.created_at)
                          from public.contacts c where c.user_id = u), '[]'::jsonb),
    'activeTrip', public._trip_json(t));
end;
$$;

-- Reemplaza la lista completa de contactos (como PUT /api/me/contacts)
create or replace function public.set_contacts(p_contacts jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid(); e jsonb; i integer := 0; nm text; ph text; seen text[] := '{}';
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
    if ph = any (seen) then continue; end if;
    seen := seen || ph;
    insert into public.contacts (user_id, name, phone, position) values (u, nm, ph, i);
  end loop;
  return coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'phone', c.phone) order by c.position)
                   from public.contacts c where c.user_id = u), '[]'::jsonb);
end;
$$;

create or replace function public.start_trip(p_eta timestamptz, p_lat double precision default null, p_lon double precision default null,
  p_weather jsonb default null, p_accuracy double precision default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid(); s public.settings := public._settings(); t public.trips; nm text;
begin
  perform pg_advisory_xact_lock(hashtext('kayak_start_trip:' || u::text));
  if exists (select 1 from public.trips where user_id = u and status <> 'arrived') then
    raise exception using message = 'Ya tienes un zarpe activo. Marca tu llegada a tierra antes de iniciar otro.', errcode = 'PT409';
  end if;
  if not exists (select 1 from public.contacts where user_id = u) then
    raise exception using message = 'Agrega al menos un contacto de emergencia antes de zarpar.', errcode = 'PT400';
  end if;
  perform public._check_eta(p_eta);
  if p_weather is not null and jsonb_typeof(p_weather) = 'null' then p_weather := null; end if;
  if p_weather is not null and jsonb_typeof(p_weather) <> 'object' then
    raise exception using message = 'El pronóstico (weather) debe ser un objeto, tal como lo entrega el servicio de pronóstico.', errcode = 'PT400';
  end if;
  if p_weather is not null and octet_length(p_weather::text) > 20000 then
    raise exception using message = 'El pronóstico (weather) es demasiado grande (máximo 20 KB).', errcode = 'PT400';
  end if;
  if (p_lat is null) <> (p_lon is null) or p_lat < -90 or p_lat > 90 or p_lon < -180 or p_lon > 180
     or p_lat = 'NaN'::double precision or p_lon = 'NaN'::double precision then
    raise exception using message = 'Las coordenadas de zarpe (lat, lon) no son válidas.', errcode = 'PT400';
  end if;
  select coalesce(nullif(p.name, ''), split_part(au.email, '@', 1), 'Kayakista') into nm
  from auth.users au left join public.profiles p on p.id = au.id where au.id = u;
  insert into public.trips (user_id, user_name, status, departed_at, eta, alarm_at, weather_at_departure)
  values (u, coalesce(nm, 'Kayakista'), 'active', now(), p_eta, p_eta - make_interval(mins => s.alarm_minutes_before), p_weather)
  returning * into t;
  if p_lat is not null then
    update public.trips set start_lat = p_lat, start_lon = p_lon, start_t = now() where id = t.id;
    perform public._add_points(t.id, jsonb_build_array(jsonb_build_object('lat', p_lat, 'lon', p_lon, 'accuracy', p_accuracy)));
  end if;
  select * into t from public.trips where id = t.id;
  return public._trip_json(t);
end;
$$;

create or replace function public.get_active_trip() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._trip_json(t) from public.trips t
  where t.user_id = public._uid() and t.status <> 'arrived' order by t.departed_at desc limit 1
$$;

create or replace function public.get_trip(p_trip uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.trips; u uuid := public._uid();
begin
  select * into t from public.trips where id = p_trip;
  if not found or t.user_id <> u then raise exception using message = 'Zarpe no encontrado.', errcode = 'PT404'; end if;
  return public._trip_json(t, true);
end;
$$;

create or replace function public.add_positions(p_trip uuid, p_points jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.trips := public._own_trip(p_trip);
begin
  return public._add_points(t.id, p_points);
end;
$$;

-- "Estoy bien, voy de regreso" (v2: siempre queda 'returning')
create or replace function public.confirm_trip(p_trip uuid, p_new_eta timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.trips := public._own_trip(p_trip); s public.settings := public._settings(); was_returning boolean;
begin
  if t.status = 'arrived' then
    raise exception using message = 'Este zarpe ya está cerrado (llegaste a tierra).', errcode = 'PT409';
  end if;
  if t.status = 'emergency' then
    raise exception using message = 'La alerta de emergencia ya se envió a tus contactos. Si estás a salvo y sigues en el mar usa "Estoy a salvo"; cuando estés en tierra marca "Llegué a tierra".', errcode = 'PT409';
  end if;
  if p_new_eta is not null then perform public._check_eta(p_new_eta, 'newEta'); end if;
  was_returning := t.status = 'returning';
  update public.trips set
    confirmed_at = case when was_returning then confirmed_at else now() end,
    eta = coalesce(p_new_eta, eta),
    alarm_at = case when p_new_eta is null then alarm_at else p_new_eta - make_interval(mins => s.alarm_minutes_before) end,
    status = 'returning'
  where id = t.id returning * into t;
  if not was_returning or p_new_eta is not null then
    perform public._set_return_deadline(t.id, coalesce(p_new_eta, t.eta), now());
  end if;
  select * into t from public.trips where id = t.id;
  return public._trip_json(t);
end;
$$;

create or replace function public.arrive_trip(p_trip uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.trips := public._own_trip(p_trip); was_emergency boolean;
begin
  if t.status = 'arrived' then return public._trip_json(t); end if;
  was_emergency := t.status = 'emergency' or t.emergency_at is not null;
  update public.trips set status = 'arrived', arrived_at = now() where id = t.id returning * into t;
  if was_emergency then perform public._resolve_emergency(t.id, now()); end if;
  select * into t from public.trips where id = t.id;
  return public._trip_json(t);
end;
$$;

-- SOS manual o vuelco detectado por la app: emergencia inmediata
create or replace function public.sos_trip(p_trip uuid, p_lat double precision default null, p_lon double precision default null,
  p_kind text default 'manual', p_note text default null, p_accuracy double precision default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.trips := public._own_trip(p_trip); k text := coalesce(nullif(p_kind, ''), 'manual'); nt text; v_sos jsonb;
begin
  if t.status = 'arrived' then
    raise exception using message = 'Este zarpe ya está cerrado (llegaste a tierra). Si tienes una emergencia llama a la Armada al 137.', errcode = 'PT409';
  end if;
  if k not in ('manual', 'vuelco') then
    raise exception using message = 'kind debe ser ''manual'' o ''vuelco''.', errcode = 'PT400';
  end if;
  nt := nullif(btrim(coalesce(p_note, '')), '');
  if char_length(nt) > 300 then
    raise exception using message = 'La nota del SOS es demasiado larga (máximo 300 caracteres).', errcode = 'PT400';
  end if;
  if p_lat is not null or p_lon is not null then
    if p_lat is null or p_lon is null or p_lat < -90 or p_lat > 90 or p_lon < -180 or p_lon > 180 then
      raise exception using message = 'Las coordenadas del SOS (lat, lon) no son válidas.', errcode = 'PT400';
    end if;
    perform public._add_points(t.id, jsonb_build_array(jsonb_build_object('lat', p_lat, 'lon', p_lon, 'accuracy', p_accuracy)));
    select * into t from public.trips where id = t.id;
  end if;
  v_sos := jsonb_build_object('at', public._iso(now()), 'lat', coalesce(p_lat, t.last_lat), 'lon', case when p_lat is null then t.last_lon else p_lon end,
                            'kind', k, 'note', nt);
  if t.status = 'emergency' then
    -- Ya se avisó: no se repiten los envíos. Se guarda el SOS si la emergencia vino por otro motivo.
    if t.sos is null then update public.trips set sos = v_sos where id = t.id returning * into t; end if;
    return public._trip_json(t);
  end if;
  update public.trips set sos = v_sos where id = t.id;
  perform public._escalate(t.id, case when k = 'vuelco' then 'vuelco' else 'sos' end, now());
  select * into t from public.trips where id = t.id;
  return public._trip_json(t);
end;
$$;

-- "Estoy a salvo, sigo en el mar" (falsa alarma): sólo desde 'emergency', con nueva eta obligatoria
create or replace function public.safe_trip(p_trip uuid, p_eta timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.trips := public._own_trip(p_trip); s public.settings := public._settings();
begin
  if t.status <> 'emergency' then
    raise exception using message = 'Solo puedes marcar "Estoy a salvo" cuando hay una emergencia activa.', errcode = 'PT409';
  end if;
  perform public._check_eta(p_eta);
  update public.trips set eta = p_eta, alarm_at = p_eta - make_interval(mins => s.alarm_minutes_before), alarm_triggered_at = null,
    status = case when confirmed_at is not null then 'returning' else 'active' end, safe_at = now()
  where id = t.id returning * into t;
  if t.confirmed_at is not null then perform public._set_return_deadline(t.id, p_eta, now()); end if;
  perform public._resolve_safe(t.id, now());
  select * into t from public.trips where id = t.id;
  return public._trip_json(t);
end;
$$;

-- Kayakistas en el mar cerca (de OTROS usuarios). Nunca devuelve rutas, ids de usuario ni contactos.
-- Sólo para quien tiene un zarpe abierto (protege la ubicación de los kayakistas).
create or replace function public.nearby_kayakers(p_lat double precision, p_lon double precision, p_radius_km double precision default null)
returns table (marker_id text, name text, lat double precision, lon double precision, t timestamptz, status text, distance_km double precision)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public._uid(); r double precision := coalesce(p_radius_km, (public._settings()).nearby_radius_km);
begin
  if p_lat is null or p_lon is null or p_lat < -90 or p_lat > 90 or p_lon < -180 or p_lon > 180 then
    raise exception using message = 'lat/lon no son válidos.', errcode = 'PT400';
  end if;
  if r <= 0 or r > 50 then
    raise exception using message = 'radiusKm debe ser un número entre 0 y 50.', errcode = 'PT400';
  end if;
  if not exists (select 1 from public.trips x where x.user_id = u and x.status <> 'arrived') then
    return;
  end if;
  return query
    select md5(o.id::text || o.report_key), o.user_name, o.last_lat, o.last_lon, o.last_t, o.status,
           round(public._haversine_km(p_lat, p_lon, o.last_lat, o.last_lon)::numeric, 3)::double precision
    from public.trips o
    where o.status in ('active', 'alarm', 'returning', 'emergency') and o.last_lat is not null and o.user_id <> u
      and public._haversine_km(p_lat, p_lon, o.last_lat, o.last_lon) <= r
    order by 7;
end;
$$;

-- Historial propio (más nuevos primero) = GET /api/trips
create or replace function public.my_trip_history(p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public._uid();
begin
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception using message = 'limit debe ser un número entero entre 1 y 200.', errcode = 'PT400';
  end if;
  return coalesce((
    select jsonb_agg(j order by dep desc) from (
      select t.departed_at as dep, jsonb_build_object(
        'id', t.id, 'departedAt', public._iso(t.departed_at), 'arrivedAt', public._iso(t.arrived_at), 'status', t.status,
        'distanceKm', round(coalesce((
            select sum(public._haversine_km(q.plat, q.plon, q.lat, q.lon)) from (
              select p.lat, p.lon, lag(p.lat) over w as plat, lag(p.lon) over w as plon
              from public.positions p where p.trip_id = t.id window w as (order by p.t)) q
            where q.plat is not null), 0)::numeric, 2),
        'durationMin', greatest(0, round(extract(epoch from (coalesce(t.arrived_at, now()) - t.departed_at)) / 60)),
        'catchCount', (select count(*) from public.catches c where c.trip_id = t.id),
        'emergencyReason', t.emergency_reason) as j
      from public.trips t where t.user_id = u order by t.departed_at desc limit p_limit) x), '[]'::jsonb);
end;
$$;

-- Datos para el informe público (lo llama la Edge Function "report" con la service role)
create or replace function public.kayak_report_data(p_trip uuid, p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.trips;
begin
  select * into t from public.trips where id = p_trip;
  if not found or coalesce(p_key, '') = '' or t.report_key <> p_key then return null; end if;
  return jsonb_build_object('trip', public._trip_json(t, true),
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name) order by c.position, c.created_at)
                          from public.contacts c where c.user_id = t.user_id), '[]'::jsonb),
    'now', public._iso(now()));
end;
$$;

-- Toma mensajes pendientes para la Edge Function "send-whatsapp" (service role)
create or replace function public.kayak_claim_outbox(p_limit integer default 20) returns setof public.outbox
language sql security definer set search_path = '' as $$
  update public.outbox o set status = 'sending'
  where o.id in (select id from public.outbox where status = 'pending' order by id limit greatest(1, least(p_limit, 100)) for update skip locked)
  returning o.*
$$;

-- ---------------------------------------------------------------------------------
-- 7. Vigilante (reglas de server/src/watchdog.js). Lo ejecuta pg_cron cada 30 s (0002_cron.sql).
-- ---------------------------------------------------------------------------------
create or replace function public.kayak_watchdog(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.settings := public._settings(); t public.trips;
  n_alarm integer := 0; n_check integer := 0; n_emerg integer := 0; dl timestamptz;
begin
  for t in select * from public.trips where status in ('active', 'alarm', 'returning') order by departed_at for update skip locked loop
    begin
      -- 1. active -> alarm (eta - 20 min)
      if t.status = 'active' and p_now >= t.eta - make_interval(mins => s.alarm_minutes_before) then
        update public.trips set status = 'alarm', alarm_triggered_at = p_now where id = t.id returning * into t;
        insert into public.alerts (recipient_id, trip_id, kind, payload, created_at)
        values (t.user_id, t.id, 'trip_alarm', jsonb_build_object('trip', public._trip_json(t),
          'minutesLeft', greatest(0, ceil(extract(epoch from (t.eta - p_now)) / 60))::integer, 'kind', 'confirm'), p_now);
        n_alarm := n_alarm + 1;
      end if;
      -- 2. alarm -> emergency 'no_confirmo' (eta + gracia)
      if t.status = 'alarm' and p_now >= t.eta + make_interval(mins => s.escalation_grace_minutes) then
        if public._escalate(t.id, 'no_confirmo', p_now) then n_emerg := n_emerg + 1; end if;
        continue;
      end if;
      -- 3. returning sin plazo (confirmado con la versión 1): eta + gracia
      if t.status = 'returning' and t.return_deadline is null then
        dl := t.eta + make_interval(mins => s.return_grace_minutes);
        update public.trips set return_deadline = dl, return_check_at = dl - make_interval(mins => s.return_check_minutes_before)
        where id = t.id returning * into t;
      end if;
      if t.status = 'returning' and t.return_deadline is not null then
        if t.arrival_check_at is null and t.return_check_at is not null and p_now >= t.return_check_at and p_now < t.return_deadline then
          update public.trips set arrival_check_at = p_now where id = t.id returning * into t;
          insert into public.alerts (recipient_id, trip_id, kind, payload, created_at)
          values (t.user_id, t.id, 'arrival_check', jsonb_build_object('trip', public._trip_json(t),
            'minutesLeft', greatest(0, ceil(extract(epoch from (t.return_deadline - p_now)) / 60))::integer, 'kind', 'arrival_check'), p_now);
          n_check := n_check + 1;
        end if;
        if p_now >= t.return_deadline then
          if public._escalate(t.id, 'no_llego', p_now) then n_emerg := n_emerg + 1; end if;
        end if;
      end if;
    exception when others then
      raise warning '[Vigilante] Error revisando zarpe %: %', t.id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('alarms', n_alarm, 'arrivalChecks', n_check, 'emergencies', n_emerg);
end;
$$;

-- ---------------------------------------------------------------------------------
-- 8. Seguridad: RLS + permisos
-- ---------------------------------------------------------------------------------
alter table public.settings enable row level security;
alter table public.profiles enable row level security;
alter table public.contacts enable row level security;
alter table public.trips enable row level security;
alter table public.positions enable row level security;
alter table public.catches enable row level security;
alter table public.alerts enable row level security;
alter table public.outbox enable row level security;

revoke all on table public.settings, public.profiles, public.contacts, public.trips, public.positions,
  public.catches, public.alerts, public.outbox from anon, authenticated;
revoke all on sequence public.positions_id_seq, public.alerts_id_seq, public.outbox_id_seq from anon, authenticated;

grant select on public.settings to authenticated;
grant select on public.profiles to authenticated;
grant update (name) on public.profiles to authenticated;
grant select, insert, update, delete on public.contacts to authenticated;
grant select on public.trips to authenticated;
grant select on public.positions to authenticated;
grant select, insert, delete on public.catches to authenticated;
grant select on public.alerts to authenticated;
grant update (seen_at) on public.alerts to authenticated;
grant select on public.outbox to authenticated;

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (true);

drop policy if exists profiles_own_select on public.profiles;
create policy profiles_own_select on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists profiles_own_update on public.profiles;
create policy profiles_own_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists contacts_own on public.contacts;
create policy contacts_own on public.contacts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists trips_own_select on public.trips;
create policy trips_own_select on public.trips for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists positions_own_select on public.positions;
create policy positions_own_select on public.positions for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists catches_own_select on public.catches;
create policy catches_own_select on public.catches for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists catches_own_insert on public.catches;
create policy catches_own_insert on public.catches for insert to authenticated
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid())));
drop policy if exists catches_own_delete on public.catches;
create policy catches_own_delete on public.catches for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists alerts_recipient_select on public.alerts;
create policy alerts_recipient_select on public.alerts for select to authenticated using (recipient_id = (select auth.uid()));
drop policy if exists alerts_recipient_update on public.alerts;
create policy alerts_recipient_update on public.alerts for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));

-- El dueño ve los mensajes de SUS zarpes ("mensajes enviados"); nadie más (service role aparte)
drop policy if exists outbox_owner_select on public.outbox;
create policy outbox_owner_select on public.outbox for select to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid())));

-- Funciones: nada para anon; RPC de la app sólo para authenticated; internas sólo service_role
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      '_iso', '_fmt_time', '_fmt_coord', '_utm', 'utm_text', '_utm_json', '_haversine_km', 'normalize_phone', '_jnum',
      '_settings', '_uid', '_report_url', '_trip_json', '_own_trip', '_check_eta', '_pos_text', '_emergency_params',
      '_emergency_text', '_nearby_text', '_followup_text', '_safe_text', '_queue_whatsapp', '_add_points',
      '_set_return_deadline', '_escalate', '_resolve_safe', '_resolve_emergency', '_on_auth_user_created',
      '_contacts_before_write', '_catches_before_insert', 'kayak_me', 'set_contacts', 'start_trip', 'get_active_trip',
      'get_trip', 'add_positions', 'confirm_trip', 'arrive_trip', 'sos_trip', 'safe_trip', 'nearby_kayakers',
      'my_trip_history', 'kayak_report_data', 'kayak_claim_outbox', 'kayak_watchdog')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('kayak_me', 'set_contacts', 'start_trip', 'get_active_trip', 'get_trip', 'add_positions', 'confirm_trip',
                     'arrive_trip', 'sos_trip', 'safe_trip', 'nearby_kayakers', 'my_trip_history', 'utm_text', '_utm', 'normalize_phone', '_iso') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------------
-- 9. Realtime: la app escucha cambios de SU zarpe y SUS avisos (RLS aplica también aquí)
-- ---------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trips') then
      alter publication supabase_realtime add table public.trips;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'alerts') then
      alter publication supabase_realtime add table public.alerts;
    end if;
  else
    raise notice 'Publicación supabase_realtime no existe (base local de pruebas): se omite Realtime.';
  end if;
end
$$;
