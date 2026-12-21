-- =====================================================================================
-- Kayak Seguro — 0008: endurecimiento de seguridad antes de publicar en Google Play
-- NO aplicada todavía. Revisar y aplicar después de 0004–0007 (ver docs/play-store/checklist.md).
-- Idempotente; cada parte revisa que exista lo que modifica (funciona aunque 0005/0006 aún no estén).
--
--   1. Audios del walkie-talkie (bucket privado 'walkie'): hoy CUALQUIER usuario con sesión puede listar y
--      descargar TODOS los audios (política walkie_read = bucket_id = 'walkie'). Queda: los míos, o los que
--      están en un mensaje de chat de las últimas 24 h (lo mismo que muestra chat_nearby).
--   2. Mapa de pique: catch_zones aceptaba p_min_count = 1 → mostraba la celda (~500 m) de UNA sola captura de
--      otra persona. Mínimo 2 capturas siempre.
--   3. Ninguna función de public se puede ejecutar como 'anon' (sin sesión), ni las de ahora ni las futuras.
--   4. (Opcional, revisar) El informe público del zarpe deja de abrirse 90 días después de la llegada a tierra.
--   5. nearby_kayakers (nombre + posición de quienes están en el mar): el centro de búsqueda lo mandaba la app,
--      así que con un zarpe abierto se podía "barrer" cualquier parte de la costa con radio de 50 km. Ahora el
--      centro es la última posición de TU zarpe (si la app manda un punto a más de 2 km de ella, se usa la tuya)
--      y el radio máximo efectivo es 20 km.
-- Fuera de SQL (panel de Supabase): activar "Leaked password protection" en Auth y dejar la confirmación de
-- correo encendida. Ver docs/play-store/checklist.md.
-- =====================================================================================

-- ---------------------------------------------------------------------------------
-- 1. Lectura de audios del walkie-talkie
-- ---------------------------------------------------------------------------------
-- SECURITY DEFINER porque el usuario no tiene permiso directo sobre public.chat_messages (sólo vía RPC).
create or replace function public.walkie_can_read(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null or p_name is null then return false; end if;
  if split_part(p_name, '/', 1) = u::text then return true; end if;
  if to_regclass('public.chat_messages') is null then return false; end if;
  return exists (select 1 from public.chat_messages m
                 where m.audio_path = p_name and m.created_at > now() - interval '24 hours');
end;
$$;
revoke all on function public.walkie_can_read(text) from public, anon;
grant execute on function public.walkie_can_read(text) to authenticated, service_role;

do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists walkie_read on storage.objects';
    execute $p$create policy walkie_read on storage.objects for select to authenticated
      using (bucket_id = 'walkie' and public.walkie_can_read(name))$p$;
  else
    raise notice 'storage.objects no existe (base local de pruebas): se omite la política walkie_read.';
  end if;
end
$$;

-- ---------------------------------------------------------------------------------
-- 2. catch_zones: nunca una zona con una sola captura (= 0005 con greatest(..., 2))
-- ---------------------------------------------------------------------------------
do $do$
begin
  if to_regprocedure('public.catch_zones(double precision, double precision, double precision, double precision, text, integer, integer)') is null then
    raise notice '0005 (catch_zones) no está aplicada: se omite la parte 2.';
    return;
  end if;
  execute $fn$
create or replace function public.catch_zones(p_min_lat double precision, p_min_lon double precision,
  p_max_lat double precision, p_max_lon double precision, p_species text default null,
  p_days integer default 30, p_min_count integer default 2)
returns table (cell_lat double precision, cell_lon double precision, species text, catches bigint, fishers bigint,
  hours integer[], best_hour integer, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare g constant double precision := 0.005;
begin
  perform public._uid();
  if p_min_lat is null or p_max_lat is null or p_min_lon is null or p_max_lon is null
     or p_max_lat < p_min_lat or p_max_lon < p_min_lon or p_max_lat - p_min_lat > 2 or p_max_lon - p_min_lon > 2 then
    raise exception using message = 'El área del mapa no es válida (máximo 2° por lado).', errcode = 'PT400';
  end if;
  return query
    with c as (
      select lower(btrim(x.species)) as sp,
             floor(x.lat / g) as gy, floor(x.lon / g) as gx, x.user_id, x.t,
             extract(hour from x.t at time zone 'America/Santiago')::integer as h
      from public.catches x join public.profiles p on p.id = x.user_id
      where p.share_catches and x.lat is not null
        and x.t > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
        and x.lat between p_min_lat - g and p_max_lat + g and x.lon between p_min_lon - g and p_max_lon + g
        and (p_species is null or lower(btrim(x.species)) = lower(btrim(p_species)))
    ), agg as (
      select c.gy, c.gx, c.sp, count(*) as n, count(distinct c.user_id) as f, max(c.t) as lt,
             array(select count(*)::integer from generate_series(0, 23) hh left join c c2
                   on c2.gy = c.gy and c2.gx = c.gx and c2.sp = c.sp and c2.h = hh group by hh order by hh) as hrs
      from c group by c.gy, c.gx, c.sp
    )
    select (a.gy + 0.5) * g, (a.gx + 0.5) * g, a.sp, a.n, a.f, a.hrs,
           (select i - 1 from generate_subscripts(a.hrs, 1) i order by a.hrs[i] desc, i limit 1), a.lt
    from agg a where a.n >= greatest(coalesce(p_min_count, 2), 2)
    order by a.n desc limit 500;
end;
$$
$fn$;
  execute 'revoke all on function public.catch_zones(double precision, double precision, double precision, double precision, text, integer, integer) from public, anon';
  execute 'grant execute on function public.catch_zones(double precision, double precision, double precision, double precision, text, integer, integer) to authenticated, service_role';
end
$do$;

-- ---------------------------------------------------------------------------------
-- 3. Nada ejecutable sin sesión (anon). Se excluyen las funciones de extensiones.
-- ---------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end
$$;
-- Funciones que se creen después en public (por el rol que corre las migraciones) tampoco quedan para anon
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;

-- ---------------------------------------------------------------------------------
-- 4. (OPCIONAL) Informe público: deja de abrirse 90 días después de la llegada a tierra.
--    El enlace lleva la ubicación y la ruta; no tiene sentido que funcione para siempre.
--    Si prefieres otro plazo, cambia '90 days' (y el texto de docs/privacy-policy.html).
-- ---------------------------------------------------------------------------------
create or replace function public.kayak_report_data(p_trip uuid, p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.trips;
begin
  select * into t from public.trips where id = p_trip;
  if not found or coalesce(p_key, '') = '' or t.report_key <> p_key then return null; end if;
  if t.status = 'arrived' and coalesce(t.arrived_at, t.departed_at) < now() - interval '90 days' then return null; end if;
  return jsonb_build_object('trip', public._trip_json(t, true),
    'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name) order by c.position, c.created_at)
                          from public.contacts c where c.user_id = t.user_id), '[]'::jsonb),
    'now', public._iso(now()));
end;
$$;
revoke all on function public.kayak_report_data(uuid, text) from public, anon, authenticated;
grant execute on function public.kayak_report_data(uuid, text) to service_role;

-- ---------------------------------------------------------------------------------
-- 5. nearby_kayakers anclado a mi propio zarpe (= 0001 + centro del servidor + radio ≤ 20 km)
-- ---------------------------------------------------------------------------------
create or replace function public.nearby_kayakers(p_lat double precision, p_lon double precision, p_radius_km double precision default null)
returns table (marker_id text, name text, lat double precision, lon double precision, t timestamptz, status text, distance_km double precision)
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
           round(public._haversine_km(clat, clon, o.last_lat, o.last_lon)::numeric, 3)::double precision
    from public.trips o
    where o.status in ('active', 'alarm', 'returning', 'emergency') and o.last_lat is not null and o.user_id <> u
      and public._haversine_km(clat, clon, o.last_lat, o.last_lon) <= r
    order by 7;
end;
$$;
revoke all on function public.nearby_kayakers(double precision, double precision, double precision) from public, anon;
grant execute on function public.nearby_kayakers(double precision, double precision, double precision) to authenticated, service_role;
