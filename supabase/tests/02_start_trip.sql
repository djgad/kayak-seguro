-- Contactos y validaciones de start_trip (mismos mensajes que el servidor)
\set A '00000000-0000-0000-0000-0000000000a1'
begin;
select ktest.make_users();
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);

-- contactos
select ktest.expect_error($q$select public.set_contacts('{"name":"x"}')$q$, 'PT400', 'Envía los contactos%');
select ktest.expect_error($q$select public.set_contacts('[{"name":"","phone":"912345678"}]')$q$, 'PT400', 'Falta el nombre del contacto 1.');
select ktest.expect_error($q$select public.set_contacts('[{"name":"Pepe","phone":"12345"}]')$q$, 'PT400', 'El teléfono de Pepe no es válido%');
select ktest.expect_error($q$select public.set_contacts('[{"name":"Pepe","phone":"+5691234567"}]')$q$, 'PT400');
select ktest.expect_error($q$select public.set_contacts((select jsonb_agg(jsonb_build_object('name','n'||i,'phone','+5691234567'||i)) from generate_series(0,10) i))$q$, 'PT400', 'Máximo 10 contactos%');
select ktest.check(public.set_contacts('[{"name":" María ","phone":"9 1234 5678"},{"name":"Dup","phone":"+56 9 1234 5678"},{"name":"Juan","phone":"0056 9 8765 4321"}]')
  = '[{"name":"María","phone":"+56912345678"},{"name":"Juan","phone":"+56987654321"}]'::jsonb, 'set_contacts normaliza y elimina duplicados');
select ktest.check(public.normalize_phone('322123456') = '+56322123456' and public.normalize_phone('56912345678') = '+56912345678'
  and public.normalize_phone('12345678') is null and public.normalize_phone('+0123456789') is null
  and public.normalize_phone('+447911123456') = '+447911123456', 'normalize_phone = server');
select public.set_contacts('[]');
select ktest.check((select count(*) from public.contacts) = 0, 'set_contacts vacía la lista');

-- start_trip
select ktest.expect_error($q$select public.start_trip(now() + interval '1 hour', -33.0, -71.6)$q$, 'PT400', 'Agrega al menos un contacto%');
select public.set_contacts('[{"name":"María","phone":"912345678"}]');
select ktest.expect_error($q$select public.start_trip(null)$q$, 'PT400', 'Debes indicar la hora estimada de arribo%');
select ktest.expect_error($q$select public.start_trip(now() - interval '1 minute')$q$, 'PT400', '%debe ser en el futuro.');
select ktest.expect_error($q$select public.start_trip(now() + interval '24 hours 1 minute')$q$, 'PT400', '%más de 24 horas%');
select ktest.expect_error($q$select public.start_trip(now() + interval '1 hour', -33.0, null)$q$, 'PT400', 'Las coordenadas de zarpe%');
select ktest.expect_error($q$select public.start_trip(now() + interval '1 hour', 95, -71)$q$, 'PT400', 'Las coordenadas de zarpe%');
select ktest.expect_error($q$select public.start_trip(now() + interval '1 hour', -33, -71, '[1,2]')$q$, 'PT400', 'El pronóstico (weather) debe ser un objeto%');
select ktest.expect_error($q$select public.start_trip(now() + interval '1 hour', -33, -71, jsonb_build_object('x', repeat('a', 20001)))$q$, 'PT400', '%demasiado grande%');

select public.start_trip(now() + interval '90 minutes', -33.0472, -71.6127, '{"risk":"ok","source":"open-meteo"}', 8) as j \gset
select ktest.check((:'j'::jsonb) ->> 'status' = 'active', 'zarpe activo');
select ktest.check((:'j'::jsonb) ->> 'userName' = 'Ana Rojas', 'userName del perfil');
select ktest.check(((:'j'::jsonb) ->> 'eta')::timestamptz - ((:'j'::jsonb) ->> 'alarmAt')::timestamptz = interval '20 minutes', 'alarmAt = eta - 20 min');
select ktest.check((:'j'::jsonb) #>> '{lastPosition,utmText}' = '19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)', 'lastPosition con UTM');
select ktest.check((:'j'::jsonb) #>> '{startPosition,utm,text}' = '19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)', 'startPosition con UTM');
select ktest.check(((:'j'::jsonb) #>> '{lastPosition,accuracy}')::float = 8, 'precisión del punto de zarpe');
select ktest.check((:'j'::jsonb) -> 'weatherAtDeparture' = '{"risk":"ok","source":"open-meteo"}', 'weather guardado');
select ktest.check((:'j'::jsonb) ->> 'reportUrl' like '/functions/v1/report?trip=%&k=%', 'reportUrl relativo sin public_url');
select ktest.check(length((:'j'::jsonb) ->> 'reportKey') = 64, 'reportKey aleatoria');
select ktest.check(((:'j'::jsonb) ->> 'pointCount')::int = 1 and ((:'j'::jsonb) ->> 'catchCount')::int = 0, 'contadores');
select ktest.expect_error($q$select public.start_trip(now() + interval '1 hour')$q$, 'PT409', 'Ya tienes un zarpe activo%');
select ktest.check(public.get_active_trip() ->> 'id' = (:'j'::jsonb) ->> 'id', 'get_active_trip');
select ktest.check(public.kayak_me() #>> '{activeTrip,id}' = (:'j'::jsonb) ->> 'id' and public.kayak_me() #>> '{user,email}' = 'ana@example.cl'
  and jsonb_array_length(public.kayak_me() -> 'contacts') = 1, 'kayak_me');
select ktest.check(jsonb_array_length(public.get_trip(((:'j'::jsonb) ->> 'id')::uuid) -> 'track') = 1, 'get_trip con track');

-- report_base_url / public_url
reset role;
update public.settings set public_url = 'https://abc.supabase.co/';
select ktest.check(public._report_url('00000000-0000-0000-0000-000000000001', 'k1') = 'https://abc.supabase.co/functions/v1/report?trip=00000000-0000-0000-0000-000000000001&k=k1', 'reportUrl con public_url');
update public.settings set report_base_url = 'https://informe.example.cl/r';
select ktest.check(public._report_url('00000000-0000-0000-0000-000000000001', 'k1') = 'https://informe.example.cl/r?trip=00000000-0000-0000-0000-000000000001&k=k1', 'reportUrl con report_base_url');
-- tras llegar se puede zarpar de nuevo
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.arrive_trip(((:'j'::jsonb) ->> 'id')::uuid);
select ktest.check(public.get_active_trip() is null, 'sin zarpe activo tras llegar');
select ktest.check((public.start_trip(now() + interval '1 hour')) ->> 'status' = 'active', 'nuevo zarpe sin coordenadas');
reset role;
rollback;
