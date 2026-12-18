-- nearby_kayakers: sólo otros usuarios en el mar dentro del radio; nunca rutas ni ids
\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b2'
\set C '00000000-0000-0000-0000-0000000000c3'
\set D '00000000-0000-0000-0000-0000000000d4'
begin;
select ktest.make_users();
set local role authenticated;
select set_config('request.jwt.claim.sub', :'B', true);
select public.set_contacts('[{"name":"Lucho","phone":"+56911112222"}]');
select (public.start_trip(now() + interval '5 hours', -33.0500, -71.6200)) ->> 'id' as trip_b \gset
select public.add_positions(:'trip_b', '[{"lat":-33.0510,"lon":-71.6210}]');
select set_config('request.jwt.claim.sub', :'C', true);
select public.set_contacts('[{"name":"Tere","phone":"+56933334444"}]');
select public.start_trip(now() + interval '5 hours', -33.1500, -71.6127);
select set_config('request.jwt.claim.sub', :'A', true);
select public.set_contacts('[{"name":"María","phone":"912345678"}]');
select public.start_trip(now() + interval '2 hours', -33.0472, -71.6127);
select ktest.check((select count(*) from public.nearby_kayakers(-33.0472, -71.6127)) = 1, 'sólo B a menos de 5 km (sin A ni C)');
select ktest.check((select name from public.nearby_kayakers(-33.0472, -71.6127)) = 'Beto Soto', 'nombre');
select ktest.check((select lat from public.nearby_kayakers(-33.0472, -71.6127)) = -33.0510, 'última posición, no la de zarpe');
select ktest.check((select distance_km between 0.5 and 1.5 and status = 'active' and length(marker_id) = 32 and marker_id <> :'trip_b' and t is not null
  from public.nearby_kayakers(-33.0472, -71.6127)), 'campos');
select ktest.check((select count(*) from public.nearby_kayakers(-33.0472, -71.6127, 20)) = 2, 'radio 20 km incluye a C');
select ktest.check((select string_agg(name, ',' order by distance_km) from public.nearby_kayakers(-33.0472, -71.6127, 20)) = 'Beto Soto,caro', 'ordenado por distancia');
select ktest.check((select string_agg(x, ',') from (select jsonb_object_keys(to_jsonb(k)) x from public.nearby_kayakers(-33.0472, -71.6127) k) y)
  = 't,lat,lon,name,status,marker_id,distance_km', 'sólo columnas permitidas: ' || (select string_agg(x, ',') from (select jsonb_object_keys(to_jsonb(k)) x from public.nearby_kayakers(-33.0472, -71.6127) k) y));
select ktest.expect_error('select * from public.nearby_kayakers(-33, -71, 0)', 'PT400', 'radiusKm%');
select ktest.expect_error('select * from public.nearby_kayakers(-33, -71, 51)', 'PT400', 'radiusKm%');
select ktest.expect_error('select * from public.nearby_kayakers(null, -71)', 'PT400', 'lat/lon no son válidos.');
-- D sin zarpe abierto: no ve a nadie
select set_config('request.jwt.claim.sub', :'D', true);
select ktest.check((select count(*) from public.nearby_kayakers(-33.0472, -71.6127)) = 0, 'sin zarpe no ve kayakistas');
-- B llega a tierra: deja de aparecer
select set_config('request.jwt.claim.sub', :'B', true);
select public.arrive_trip(:'trip_b');
select set_config('request.jwt.claim.sub', :'A', true);
select ktest.check((select count(*) from public.nearby_kayakers(-33.0472, -71.6127)) = 0, 'en tierra no aparece');
reset role;
rollback;
