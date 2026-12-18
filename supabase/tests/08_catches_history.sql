-- Bitácora: validaciones de capturas, posición por defecto, historial propio
\set A '00000000-0000-0000-0000-0000000000a1'
begin;
select ktest.make_users();
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.set_contacts('[{"name":"María","phone":"912345678"}]');
select (public.start_trip(now() + interval '2 hours', -33.0472, -71.6127)) ->> 'id' as trip \gset
select public.add_positions(:'trip', jsonb_build_array(jsonb_build_object('lat', -33.06, 'lon', -71.62, 't', public._iso(now() + interval '1 second'))));
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species) values (%L, %L, '  ')$q$, :'trip', :'A'), 'PT400', 'Indica la especie (species).');
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species) values (%L, %L, repeat('x', 61))$q$, :'trip', :'A'), 'PT400', '%máximo 60%');
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species, size_cm) values (%L, %L, 'corvina', -1)$q$, :'trip', :'A'), 'PT400', 'El largo (sizeCm) no puede ser negativo.');
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species, weight_kg) values (%L, %L, 'corvina', 1001)$q$, :'trip', :'A'), 'PT400', '%máximo 1000%');
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species, t) values (%L, %L, 'corvina', now() + interval '1 hour')$q$, :'trip', :'A'), 'PT400', '%futuro.');
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species, lat) values (%L, %L, 'corvina', -33)$q$, :'trip', :'A'), 'PT400', 'Las coordenadas de la captura%');
insert into public.catches (trip_id, user_id, species, size_cm, released, note) values (:'trip', :'A', ' corvina ', 52.5, true, '  ');
select ktest.check((select species = 'corvina' and lat = -33.06 and utm_text = public.utm_text(-33.06, -71.62) and note is null and released from public.catches), 'posición por defecto y utm');
insert into public.catches (trip_id, user_id, species, lat, lon) values (:'trip', :'A', 'lenguado', -33.07, -71.63);
select ktest.check((public.get_active_trip() ->> 'catchCount') = '2', 'catchCount en el trip');
select set_config('request.jwt.claim.sub', :'A', true);
select public.arrive_trip(:'trip');
select public.my_trip_history() as h \gset
select ktest.check(jsonb_array_length(:'h'::jsonb) = 1, 'historial');
select ktest.check((:'h'::jsonb) -> 0 ->> 'catchCount' = '2' and (:'h'::jsonb) -> 0 ->> 'status' = 'arrived', 'historial: capturas y estado');
select ktest.check(((:'h'::jsonb) -> 0 ->> 'distanceKm')::numeric between 1.5 and 2.0, 'distanceKm ' || ((:'h'::jsonb) -> 0 ->> 'distanceKm'));
select ktest.check(((:'h'::jsonb) -> 0 ->> 'durationMin') = '0', 'durationMin');
select ktest.expect_error('select public.my_trip_history(0)', 'PT400', 'limit debe ser%');
delete from public.catches where species = 'lenguado';
select ktest.check((select count(*) from public.catches) = 1, 'borrar propia');
reset role;
rollback;
