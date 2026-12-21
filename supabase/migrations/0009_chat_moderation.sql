-- =====================================================================================
-- Kayak Seguro — 0009: reportar y bloquear en el chat / walkie-talkie
-- Google Play (política de Contenido generado por usuarios) exige, en apps donde los usuarios se escriben entre sí,
-- una forma DENTRO de la app de reportar contenido o usuarios y de bloquear usuarios.
--   * chat_report(p_message_id, p_reason): guarda el reporte (con copia del texto/audio para revisarlo después).
--   * chat_block_author(p_message_id): dejo de ver los mensajes de esa persona (sin saber quién es: el chat no
--     muestra ids). chat_unblock_all(): deshace todos mis bloqueos.
--   * chat_nearby (= 0004) ya no entrega mensajes de personas que bloqueé.
--   * Los reportes los revisa el administrador en el panel de Supabase (tabla public.chat_reports).
-- Requiere 0004 (chat_messages). NO aplicada todavía. Idempotente.
-- =====================================================================================

create table if not exists public.chat_reports (
  id bigserial primary key,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  message_id bigint,
  reported_user_id uuid references auth.users (id) on delete set null,
  reason text check (char_length(reason) <= 300),
  body_copy text,
  audio_path_copy text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists chat_reports_created_idx on public.chat_reports (created_at desc);
create unique index if not exists chat_reports_once on public.chat_reports (reporter_id, message_id);

create table if not exists public.chat_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

alter table public.chat_reports enable row level security;
alter table public.chat_blocks enable row level security;
revoke all on table public.chat_reports, public.chat_blocks from anon, authenticated;
revoke all on sequence public.chat_reports_id_seq from anon, authenticated;
-- Sin políticas: sólo por las RPC de abajo (y service role / panel).

create or replace function public.chat_report(p_message_id bigint, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid(); m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_message_id;
  if not found then raise exception using message = 'Ese mensaje ya no existe.', errcode = 'PT404'; end if;
  if m.user_id = u then raise exception using message = 'No puedes reportar tu propio mensaje.', errcode = 'PT400'; end if;
  if (select count(*) from public.chat_reports r where r.reporter_id = u and r.created_at > now() - interval '1 hour') >= 20 then
    raise exception using message = 'Enviaste muchos reportes seguidos. Espera un momento.', errcode = 'PT429';
  end if;
  insert into public.chat_reports (reporter_id, message_id, reported_user_id, reason, body_copy, audio_path_copy)
  values (u, m.id, m.user_id, left(nullif(btrim(coalesce(p_reason, '')), ''), 300), m.body, m.audio_path)
  on conflict (reporter_id, message_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.chat_block_author(p_message_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid(); a uuid;
begin
  select m.user_id into a from public.chat_messages m where m.id = p_message_id;
  if a is null then raise exception using message = 'Ese mensaje ya no existe.', errcode = 'PT404'; end if;
  if a = u then raise exception using message = 'No puedes bloquearte a ti mismo.', errcode = 'PT400'; end if;
  insert into public.chat_blocks (blocker_id, blocked_id) values (u, a) on conflict do nothing;
  return jsonb_build_object('ok', true, 'blocked', (select count(*) from public.chat_blocks b where b.blocker_id = u));
end;
$$;

create or replace function public.chat_unblock_all() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid(); n integer;
begin
  delete from public.chat_blocks b where b.blocker_id = u;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'unblocked', n);
end;
$$;

-- = 0004 + sin mensajes de personas que bloqueé
create or replace function public.chat_nearby(p_lat double precision, p_lon double precision,
  p_radius_km double precision default 10, p_after_id bigint default 0)
returns table (id bigint, user_name text, body text, audio_path text, duration_ms integer, created_at timestamptz,
  distance_km double precision, mine boolean)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public._uid(); r double precision := least(greatest(coalesce(p_radius_km, 10), 0.5), 50);
begin
  if p_lat is null or p_lon is null or p_lat < -90 or p_lat > 90 or p_lon < -180 or p_lon > 180 then
    raise exception using message = 'lat/lon no son válidos.', errcode = 'PT400';
  end if;
  return query
    select c.id, c.user_name, c.body, c.audio_path, c.duration_ms, c.created_at,
           round(public._haversine_km(p_lat, p_lon, c.lat, c.lon)::numeric, 1)::double precision, c.user_id = u
    from public.chat_messages c
    where c.created_at > now() - interval '24 hours' and c.id > coalesce(p_after_id, 0)
      and (c.user_id = u or public._haversine_km(p_lat, p_lon, c.lat, c.lon) <= r)
      and not exists (select 1 from public.chat_blocks b where b.blocker_id = u and b.blocked_id = c.user_id)
    order by c.id desc limit 100;
end;
$$;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('chat_report', 'chat_block_author', 'chat_unblock_all', 'chat_nearby')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end
$$;
