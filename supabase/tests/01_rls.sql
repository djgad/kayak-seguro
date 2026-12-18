-- RLS: B no puede ver ni tocar nada de A (zarpes, posiciones, contactos, capturas, outbox, avisos)
\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b2'
begin;
select ktest.make_users();
select ktest.check((select count(*) from public.profiles) = 4, 'trigger crea perfiles');
select ktest.check((select name from public.profiles where id = :'A') = 'Ana Rojas', 'nombre desde raw_user_meta_data.name');
select ktest.check((select name from public.profiles where id = '00000000-0000-0000-0000-0000000000c3') = 'caro', 'nombre desde el correo');
select ktest.check((select name from public.profiles where id = '00000000-0000-0000-0000-0000000000d4') = 'Dani Vera', 'nombre desde full_name');

-- A: contactos, zarpe, posiciones, captura, SOS (genera outbox + avisos)
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.set_contacts('[{"name":"María","phone":"9 1234 5678"}]');
select (public.start_trip(now() + interval '2 hours', -33.0472, -71.6127)) ->> 'id' as trip_a \gset
select public.add_positions(:'trip_a', '[{"lat":-33.05,"lon":-71.62}]');
insert into public.catches (trip_id, user_id, species, size_cm) values (:'trip_a', :'A', 'corvina', 45);
select ktest.check((select count(*) from public.trips) = 1, 'A ve su zarpe');
select ktest.check((select count(*) from public.positions) = 2, 'A ve sus posiciones');
select ktest.check((select count(*) from public.contacts) = 1, 'A ve sus contactos');
select ktest.check((select count(*) from public.catches) = 1, 'A ve sus capturas');
select ktest.check((select count(*) from public.settings) = 1, 'authenticated lee settings');

-- B con zarpe cerca, A hace SOS -> B recibe aviso
select set_config('request.jwt.claim.sub', :'B', true);
select public.set_contacts('[{"name":"Lucho","phone":"+56987654321"}]');
select (public.start_trip(now() + interval '3 hours', -33.0480, -71.6130)) ->> 'id' as trip_b \gset
select set_config('request.jwt.claim.sub', :'A', true);
select public.sos_trip(:'trip_a', null, null, 'manual', null);
select ktest.check((select count(*) from public.outbox) = 1, 'A ve los mensajes de su zarpe');

select set_config('request.jwt.claim.sub', :'B', true);
select ktest.check((select count(*) from public.trips where user_id = :'A') = 0, 'B no ve zarpes de A');
select ktest.check((select count(*) from public.trips) = 1, 'B sólo ve el suyo');
select ktest.check((select count(*) from public.positions where trip_id = :'trip_a') = 0, 'B no ve posiciones de A');
select ktest.check((select count(*) from public.contacts where user_id = :'A') = 0, 'B no ve contactos de A');
select ktest.check((select count(*) from public.catches) = 0, 'B no ve capturas de A');
select ktest.check((select count(*) from public.outbox) = 0, 'B no ve outbox de A');
select ktest.check((select count(*) from public.profiles) = 1, 'B sólo ve su perfil');
select ktest.check((select count(*) from public.alerts) = 1, 'B ve su aviso de emergencia cercana');
select ktest.check((select count(*) from public.alerts where recipient_id = :'A') = 0, 'B no ve avisos de A');
-- B no puede escribir en lo de A
update public.contacts set name = 'hack' where user_id = :'A';
delete from public.catches where trip_id = :'trip_a';
select set_config('request.jwt.claim.sub', :'A', true);
select ktest.check((select count(*) from public.contacts where name = 'hack') = 0, 'B no modifica contactos de A');
select ktest.check((select count(*) from public.catches) = 1, 'B no borra capturas de A');
select set_config('request.jwt.claim.sub', :'B', true);
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species) values (%L, %L, 'x')$q$, :'trip_a', :'B'), 'PT404');
select ktest.expect_error(format($q$insert into public.catches (trip_id, user_id, species) values (%L, %L, 'x')$q$, :'trip_a', :'A'), 'PT404');
select ktest.expect_error($q$insert into public.trips (user_id, eta, alarm_at) values ('00000000-0000-0000-0000-0000000000b2', now(), now())$q$, '42501');
select ktest.expect_error(format($q$update public.trips set status = 'arrived' where id = %L$q$, :'trip_b'), '42501');
select ktest.expect_error($q$insert into public.positions (trip_id, user_id, lat, lon, t) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', 0, 0, now())$q$, '42501');
select ktest.expect_error($q$insert into public.outbox (kind, to_name, to_phone, body) values ('emergency','x','+56911111111','x')$q$, '42501');
select ktest.expect_error($q$update public.alerts set payload = '{}'$q$, '42501');
select ktest.expect_error($q$update public.settings set whatsapp_mode = 'cloud'$q$, '42501');
select ktest.expect_error(format($q$select public.add_positions(%L, '[{"lat":1,"lon":1}]')$q$, :'trip_a'), 'PT404', 'Zarpe no encontrado.');
select ktest.expect_error(format($q$select public.get_trip(%L)$q$, :'trip_a'), 'PT404');
select ktest.expect_error(format($q$select public.arrive_trip(%L)$q$, :'trip_a'), 'PT404');
select ktest.expect_error(format($q$select public.safe_trip(%L, now() + interval '1 hour')$q$, :'trip_a'), 'PT404');
-- funciones internas y vigilante: prohibidas para clientes
select ktest.expect_error($q$select public.kayak_watchdog(now() + interval '10 days')$q$, '42501');
select ktest.expect_error(format($q$select public._escalate(%L, 'sos')$q$, :'trip_a'), '42501');
select ktest.expect_error(format($q$select public.kayak_report_data(%L, 'x')$q$, :'trip_a'), '42501');
select ktest.expect_error($q$select * from public.kayak_claim_outbox(10)$q$, '42501');
-- B sí puede marcar su aviso como visto (sólo seen_at)
update public.alerts set seen_at = now();
select ktest.check((select count(*) from public.alerts where seen_at is not null) = 1, 'B marca su aviso como visto');

-- anon: nada
reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select ktest.expect_error('select count(*) from public.trips', '42501');
select ktest.expect_error('select count(*) from public.settings', '42501');
select ktest.expect_error($q$select public.start_trip(now() + interval '1 hour')$q$, '42501');
select ktest.expect_error($q$select * from public.nearby_kayakers(-33, -71)$q$, '42501');
reset role;
-- authenticated sin sesión válida
set local role authenticated;
select ktest.expect_error($q$select public.kayak_me()$q$, 'PT401');
reset role;
rollback;
