-- v1.3 — (1) El chat se limpia solo: los mensajes duran settings.chat_ttl_hours (6 h por defecto, el
--            administrador lo cambia entre 1 y 48 h). Cada 15 min se borran los mensajes vencidos y sus audios
--            (los audios de mensajes reportados se guardan para revisar el reporte).
--        (2) Foto de perfil: bucket privado 'avatars' (sólo usuarios con sesión la ven), una foto por usuario en
--            <uid>/..., y profiles.avatar_path.

-- ---------- (1) Duración de los mensajes del chat ----------
alter table public.settings add column if not exists chat_ttl_hours integer not null default 6;
do $$ begin
  alter table public.settings add constraint settings_chat_ttl_check check (chat_ttl_hours between 1 and 48);
exception when duplicate_object then null; end $$;

create or replace function public.chat_ttl_hours()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select s.chat_ttl_hours from public.settings s limit 1), 6);
$$;
revoke all on function public.chat_ttl_hours() from public, anon;
grant execute on function public.chat_ttl_hours() to authenticated;

create or replace function public.admin_set_chat_ttl(p_hours integer)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not public.kayak_is_admin() then
    raise exception 'Sólo para administradores.' using errcode = 'PT403';
  end if;
  if p_hours is null or p_hours < 1 or p_hours > 48 then
    raise exception 'La duración debe estar entre 1 y 48 horas.' using errcode = 'PT400';
  end if;
  update public.settings set chat_ttl_hours = p_hours, updated_at = now();
  return p_hours;
end;
$$;
revoke all on function public.admin_set_chat_ttl(integer) from public, anon;
grant execute on function public.admin_set_chat_ttl(integer) to authenticated;

-- ---------- (2) Foto de perfil ----------
alter table public.profiles add column if not exists avatar_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'avatars_read') then
    create policy avatars_read on storage.objects for select to authenticated using (bucket_id = 'avatars');
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'avatars_insert_own') then
    create policy avatars_insert_own on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'avatars_update_own') then
    create policy avatars_update_own on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'avatars_delete_own') then
    create policy avatars_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;

-- Guarda (o quita, con null) la ruta de la foto propia
create or replace function public.set_avatar(p_path text)
returns text language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid();
begin
  if u is null then raise exception 'Inicia sesión.' using errcode = 'PT401'; end if;
  if p_path is not null and (split_part(p_path, '/', 1) <> u::text or p_path !~ '^[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$') then
    raise exception 'Ruta de foto no válida.' using errcode = 'PT400';
  end if;
  update public.profiles set avatar_path = p_path where id = u;
  return p_path;
end;
$$;
revoke all on function public.set_avatar(text) from public, anon;
grant execute on function public.set_avatar(text) to authenticated;

create or replace function public.my_avatar()
returns text language sql stable security definer set search_path = '' as $$
  select p.avatar_path from public.profiles p where p.id = public._uid();
$$;
revoke all on function public.my_avatar() from public, anon;
grant execute on function public.my_avatar() to authenticated;

-- ---------- chat_nearby_v2 (la v1.3 la usa; chat_nearby queda para versiones anteriores): usa la duración configurada y entrega la foto de cada autor ----------
create or replace function public.chat_nearby_v2(p_lat double precision, p_lon double precision, p_radius_km double precision default 10, p_after_id bigint default 0)
returns table(id bigint, user_name text, body text, audio_path text, duration_ms integer, created_at timestamp with time zone, distance_km double precision, mine boolean, avatar_path text)
language plpgsql stable security definer set search_path = ''
as $$
declare u uuid := public._uid(); r double precision := least(greatest(coalesce(p_radius_km, 10), 0.5), 50);
        ttl integer := public.chat_ttl_hours();
begin
  if p_lat is null or p_lon is null or p_lat < -90 or p_lat > 90 or p_lon < -180 or p_lon > 180 then
    raise exception using message = 'lat/lon no son válidos.', errcode = 'PT400';
  end if;
  return query
    select c.id, c.user_name, c.body, c.audio_path, c.duration_ms, c.created_at,
           round(public._haversine_km(p_lat, p_lon, c.lat, c.lon)::numeric, 1)::double precision, c.user_id = u,
           p.avatar_path
    from public.chat_messages c
    left join public.profiles p on p.id = c.user_id
    where c.created_at > now() - make_interval(hours => ttl) and c.id > coalesce(p_after_id, 0)
      and (c.user_id = u or public._haversine_km(p_lat, p_lon, c.lat, c.lon) <= r)
      and not exists (select 1 from public.chat_blocks b where b.blocker_id = u and b.blocked_id = c.user_id)
    order by c.id desc limit 100;
end;
$$;
revoke all on function public.chat_nearby_v2(double precision, double precision, double precision, bigint) from public, anon;
grant execute on function public.chat_nearby_v2(double precision, double precision, double precision, bigint) to authenticated;

-- ---------- Limpieza automática ----------
-- Audios vencidos del walkie (para la Edge Function chat-cleanup, que los borra con la API de Storage)
create or replace function public.chat_expired_audio(p_limit integer default 500)
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  where o.bucket_id = 'walkie'
    and o.created_at < now() - make_interval(hours => public.chat_ttl_hours()) - interval '30 minutes'
    and not exists (select 1 from public.chat_reports r where r.audio_path_copy = o.name)
  order by o.created_at
  limit greatest(1, least(coalesce(p_limit, 500), 1000));
$$;
revoke all on function public.chat_expired_audio(integer) from public, anon, authenticated;
grant execute on function public.chat_expired_audio(integer) to service_role;

create or replace function public.kayak_chat_cleanup()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer; url text; secret text;
begin
  delete from public.chat_messages c where c.created_at < now() - make_interval(hours => public.chat_ttl_hours());
  get diagnostics n = row_count;
  if exists (select 1 from storage.objects o where o.bucket_id = 'walkie'
             and o.created_at < now() - make_interval(hours => public.chat_ttl_hours()) - interval '30 minutes') then
    select decrypted_secret into url from vault.decrypted_secrets where name = 'kayak_functions_url';
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'kayak_cron_secret';
    if url is not null and secret is not null then
      perform net.http_post(
        url := rtrim(url, '/') || '/chat-cleanup',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-kayak-cron-secret', secret),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000);
    end if;
  end if;
  return n;
end;
$$;
revoke all on function public.kayak_chat_cleanup() from public, anon, authenticated;

select cron.schedule('kayak-chat-cleanup', '*/15 * * * *', 'select public.kayak_chat_cleanup()');

-- ---------- (3) v1.3: talla medida con foto y ranking del pez más grande ----------
-- size_source: 'foto' (medida sobre la foto con una referencia de largo conocido) o 'manual' (escrita a mano).
-- Sólo las medidas con foto cuentan para el ranking; el administrador puede ocultar una captura dudosa.
alter table public.catches add column if not exists size_source text;
alter table public.catches add column if not exists photo_path text;
alter table public.catches add column if not exists measure jsonb;
alter table public.catches add column if not exists ranking_hidden boolean not null default false;
do $$ begin
  alter table public.catches add constraint catches_size_source_check check (size_source is null or size_source in ('foto', 'manual'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.catches add constraint catches_photo_path_check
    check (photo_path is null or (split_part(photo_path, '/', 1) = user_id::text and photo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_.-]{1,80}$'));
exception when duplicate_object then null; end $$;
alter table public.profiles add column if not exists ranking_opt_in boolean not null default false;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catch-photos', 'catch-photos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg'];

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'catch_photos_read') then
    create policy catch_photos_read on storage.objects for select to authenticated using (
      bucket_id = 'catch-photos' and (
        (storage.foldername(name))[1] = auth.uid()::text
        or public.kayak_is_admin()
        or exists (select 1 from public.catches c join public.profiles p on p.id = c.user_id
                   where c.photo_path = storage.objects.name and c.size_source = 'foto' and not c.ranking_hidden and p.ranking_opt_in)
      ));
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'catch_photos_insert_own') then
    create policy catch_photos_insert_own on storage.objects for insert to authenticated
      with check (bucket_id = 'catch-photos' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'catch_photos_delete_own') then
    create policy catch_photos_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'catch-photos' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;

create or replace function public.set_ranking_opt_in(p_value boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid();
begin
  if u is null then raise exception 'Inicia sesión.' using errcode = 'PT401'; end if;
  update public.profiles set ranking_opt_in = coalesce(p_value, false) where id = u;
  return coalesce(p_value, false);
end;
$$;
revoke all on function public.set_ranking_opt_in(boolean) from public, anon;
grant execute on function public.set_ranking_opt_in(boolean) to authenticated;

create or replace function public.my_ranking_opt_in()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.ranking_opt_in from public.profiles p where p.id = public._uid()), false);
$$;
revoke all on function public.my_ranking_opt_in() from public, anon;
grant execute on function public.my_ranking_opt_in() to authenticated;

-- Ranking: la mejor captura medida con foto de cada pescador (que participa), por especie y período.
-- p_species: texto de la especie ('corvina'...) o null = todas; p_from/p_to: fechas (hora de Chile). Sin lugar.
create or replace function public.catch_ranking(p_species text default null, p_from date default null, p_to date default null, p_limit integer default 30)
returns table(catch_id uuid, user_name text, avatar_path text, species text, size_cm double precision, t timestamp with time zone,
              photo_path text, measure jsonb, mine boolean)
language sql stable security definer set search_path = '' as $$
  with best as (
    select distinct on (c.user_id, lower(trim(c.species)))
           c.id, c.user_id, c.species, c.size_cm, c.t, c.photo_path, c.measure
    from public.catches c
    join public.profiles p on p.id = c.user_id
    where c.size_source = 'foto' and c.photo_path is not null and c.size_cm > 0 and not c.ranking_hidden
      and (p.ranking_opt_in or c.user_id = public._uid())
      and (p_species is null or lower(trim(c.species)) = lower(trim(p_species)))
      and (p_from is null or c.t >= (p_from::timestamp at time zone 'America/Santiago'))
      and (p_to is null or c.t < ((p_to + 1)::timestamp at time zone 'America/Santiago'))
    order by c.user_id, lower(trim(c.species)), c.size_cm desc, c.t
  )
  select b.id, coalesce(pr.name, 'Kayakista'), pr.avatar_path, b.species, b.size_cm, b.t, b.photo_path, b.measure, b.user_id = public._uid()
  from best b join public.profiles pr on pr.id = b.user_id
  order by b.size_cm desc, b.t
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;
revoke all on function public.catch_ranking(text, date, date, integer) from public, anon;
grant execute on function public.catch_ranking(text, date, date, integer) to authenticated;

create or replace function public.admin_hide_ranking(p_catch uuid, p_hidden boolean default true)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.kayak_is_admin() then raise exception 'Sólo para administradores.' using errcode = 'PT403'; end if;
  update public.catches set ranking_hidden = coalesce(p_hidden, true) where id = p_catch;
  return found;
end;
$$;
revoke all on function public.admin_hide_ranking(uuid, boolean) from public, anon;
grant execute on function public.admin_hide_ranking(uuid, boolean) to authenticated;

-- (4) v1.3.1: al tocar el bote de otro kayakista se ve su velocidad, rumbo, precisión del GPS y hace cuánto zarpó.
-- nearby_kayakers_v2 (la de antes queda para versiones anteriores). Sigue igual la privacidad: sólo quien tiene un zarpe abierto ve a los demás con zarpe abierto a menos de 20 km.
create or replace function public.nearby_kayakers_v2(p_lat double precision, p_lon double precision, p_radius_km double precision default null)
returns table(marker_id text, name text, lat double precision, lon double precision, t timestamp with time zone, status text,
              distance_km double precision, speed double precision, heading double precision, accuracy double precision,
              departed_at timestamp with time zone)
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := public._uid(); r double precision := coalesce(p_radius_km, (public._settings()).nearby_radius_km);
  mine public.trips; clat double precision := p_lat; clon double precision := p_lon; olat double precision; olon double precision;
begin
  if p_lat is null or p_lon is null or p_lat < -90 or p_lat > 90 or p_lon < -180 or p_lon > 180 then
    raise exception using message = 'lat/lon no son válidos.', errcode = 'PT400';
  end if;
  if r <= 0 or r > 50 then
    raise exception using message = 'radiusKm debe ser un número entre 0 y 50.', errcode = 'PT400';
  end if;
  r := least(r, 20);
  select * into mine from public.trips x where x.user_id = u and x.status <> 'arrived' order by x.departed_at desc limit 1;
  if not found then
    return;
  end if;
  olat := coalesce(mine.last_lat, mine.start_lat);
  olon := case when mine.last_lat is null then mine.start_lon else mine.last_lon end;
  if olat is null then
    return;
  end if;
  if public._haversine_km(p_lat, p_lon, olat, olon) > 2 then
    clat := olat; clon := olon;
  end if;
  return query
    select md5(o.id::text || o.report_key), o.user_name, o.last_lat, o.last_lon, o.last_t, o.status,
           round(public._haversine_km(clat, clon, o.last_lat, o.last_lon)::numeric, 3)::double precision,
           o.last_speed, o.last_heading, o.last_accuracy, o.departed_at
    from public.trips o
    where o.status in ('active', 'alarm', 'returning', 'emergency') and o.last_lat is not null and o.user_id <> u
      and public._haversine_km(clat, clon, o.last_lat, o.last_lon) <= r
    order by 7;
end;
$$;
revoke all on function public.nearby_kayakers_v2(double precision, double precision, double precision) from public, anon;
grant execute on function public.nearby_kayakers_v2(double precision, double precision, double precision) to authenticated, service_role;
