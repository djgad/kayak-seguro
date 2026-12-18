-- Posiciones: lote con puntos válidos e inválidos, dedupe, última posición, UTM
\set A '00000000-0000-0000-0000-0000000000a1'
begin;
select ktest.make_users();
select ktest.check(public.utm_text(-33.0472, -71.6127) = '19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)', 'utm Valparaíso');
select ktest.check(public.utm_text(60.5, 5.3) like '32V %', 'utm excepción Noruega');
select ktest.check(public.utm_text(10, 10) like '32P % (WGS84 / UTM 32N)', 'utm hemisferio norte');
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.set_contacts('[{"name":"María","phone":"912345678"}]');
select (public.start_trip(now() + interval '2 hours')) ->> 'id' as trip \gset
select public.add_positions(:'trip', jsonb_build_array(
  jsonb_build_object('lat', -33.05, 'lon', -71.62, 't', public._iso(now() - interval '5 minutes'), 'accuracy', 5, 'speed', 1.2, 'heading', 90),
  jsonb_build_object('lat', '-33.06', 'lon', '-71.63', 't', floor(extract(epoch from now() - interval '2 minutes') * 1000)::bigint, 'accuracy', '7'),
  jsonb_build_object('lat', -33.07, 'lon', -71.64, 't', public._iso(now() - interval '2 minutes')),
  jsonb_build_object('lat', 95, 'lon', -71.64),
  jsonb_build_object('lat', -33.08, 'lon', -71.65, 't', public._iso(now() + interval '20 minutes')),
  jsonb_build_object('lat', -33.08, 'lon', -71.65, 't', 'no-es-fecha'),
  '"texto"'::jsonb,
  jsonb_build_object('lat', -33.09, 'lon', -71.66))) as r \gset
select ktest.check((:'r'::jsonb) ->> 'accepted' = '3', 'aceptados 3 (dedupe por t): ' || :'r');
select ktest.check((:'r'::jsonb) ->> 'rejected' = '4', 'rechazados 4');
select ktest.check((:'r'::jsonb) #>> '{lastPosition,lat}' = '-33.09', 'última posición = punto más nuevo');
select ktest.check((:'r'::jsonb) #>> '{lastPosition,utmText}' = public.utm_text(-33.09, -71.66), 'utm de la última posición');
select ktest.check((select count(*) from public.positions where trip_id = :'trip') = 3, '3 puntos guardados');
select ktest.check((select accuracy from public.positions where lat = -33.06) = 7, 'texto numérico aceptado');
-- un punto viejo no cambia la última posición, pero se guarda
select public.add_positions(:'trip', jsonb_build_array(jsonb_build_object('lat', -33.10, 'lon', -71.60, 't', public._iso(now() - interval '1 hour'))));
select ktest.check((select last_lat from public.trips where id = :'trip') = -33.09, 'punto viejo no reemplaza la última posición');
select ktest.check((public.get_trip(:'trip') -> 'track' -> 0 ->> 'lat') = '-33.1', 'track ordenado por hora');
-- repetir el mismo lote no agrega nada
select ktest.check((public.add_positions(:'trip', jsonb_build_array(jsonb_build_object('lat', -33.10, 'lon', -71.60, 't', public._iso(now() - interval '1 hour')))) ->> 'accepted') = '0', 'reenvío idempotente');
select ktest.expect_error(format($q$select public.add_positions(%L, '{"lat":1}')$q$, :'trip'), 'PT400', 'Envía los puntos como%');
select ktest.expect_error(format($q$select public.add_positions(%L, (select jsonb_agg(jsonb_build_object('lat',1,'lon',1)) from generate_series(1,10001)))$q$, :'trip'), 'PT400', 'Demasiados puntos%');
select ktest.expect_error($q$select public.add_positions(gen_random_uuid(), '[]')$q$, 'PT404');
reset role;
rollback;
