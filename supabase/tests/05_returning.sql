-- v2: confirmar -> returning -> "¿ya llegaste?" -> emergencia no_llego; extender plazo
\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b2'
begin;
select ktest.make_users();
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.set_contacts('[{"name":"María","phone":"912345678"}]');
select (public.start_trip(now() + interval '60 minutes', -33.0472, -71.6127)) ->> 'id' as trip \gset
select public.confirm_trip(:'trip') as j \gset
select ktest.check((:'j'::jsonb) ->> 'status' = 'returning', 'returning');
select ktest.check(ktest.near(((:'j'::jsonb) ->> 'returnDeadline')::timestamptz, now() + interval '90 minutes'), 'deadline = eta + 30');
select ktest.check(ktest.near(((:'j'::jsonb) ->> 'returnCheckAt')::timestamptz, now() + interval '80 minutes'), 'check = deadline - 10');
select ktest.check(ktest.near(((:'j'::jsonb) ->> 'confirmedAt')::timestamptz, now()), 'confirmedAt');
select ktest.check(ktest.near((public.confirm_trip(:'trip') ->> 'returnDeadline')::timestamptz, now() + interval '90 minutes'), 'confirmar de nuevo no cambia el plazo');
reset role;
select ktest.check(public.kayak_watchdog(now() + interval '70 minutes') = '{"alarms":0,"emergencies":0,"arrivalChecks":0}', 'returning no hace sonar la alarma');
select ktest.check((public.kayak_watchdog(now() + interval '80 minutes') ->> 'arrivalChecks') = '1', '¿ya llegaste? a deadline-10');
select ktest.check((select payload ->> 'kind' = 'arrival_check' and payload ->> 'minutesLeft' = '10' from public.alerts where kind = 'arrival_check' and recipient_id = :'A'), 'payload arrival_check');
select ktest.check((public.kayak_watchdog(now() + interval '85 minutes') ->> 'arrivalChecks') = '0', 'una sola vez');
select ktest.check((select count(*) from public.outbox) = 0, 'sin WhatsApp aún');
select ktest.check((public.kayak_watchdog(now() + interval '90 minutes') ->> 'emergencies') = '1', 'emergencia al plazo');
select ktest.check((select status || '/' || emergency_reason from public.trips where id = :'trip') = 'emergency/no_llego', 'no_llego');
select ktest.check((select body like '🚨 ALERTA KAYAK SEGURO: Ana Rojas confirmó a las % que volvía, debía llegar a las % (se esperó hasta las %, hora de Chile) y no ha marcado su llegada a tierra. Zarpó a las %. Última posición: %' from public.outbox), 'texto no_llego');
select ktest.check((select count(*) from public.outbox) = 1, 'un mensaje');
select public.kayak_watchdog(now() + interval '91 minutes');
select ktest.check((select count(*) from public.outbox) = 1, 'idempotente');

-- B: confirma con nueva hora y después extiende el plazo (reinicia el aviso)
set local role authenticated;
select set_config('request.jwt.claim.sub', :'B', true);
select public.set_contacts('[{"name":"Lucho","phone":"+56911112222"}]');
select (public.start_trip(now() + interval '60 minutes')) ->> 'id' as trip_b \gset
select ktest.expect_error(format($q$select public.confirm_trip(%L, now() - interval '1 minute')$q$, :'trip_b'), 'PT400', '%debe ser en el futuro.');
select ktest.check(ktest.near((public.confirm_trip(:'trip_b', now() + interval '2 hours') ->> 'returnDeadline')::timestamptz, now() + interval '150 minutes'), 'confirm con newEta: deadline = newEta + 30');
reset role;
select public.kayak_watchdog(now() + interval '140 minutes');
select ktest.check((select arrival_check_at from public.trips where id = :'trip_b') is not null, 'aviso B enviado');
set local role authenticated;
select set_config('request.jwt.claim.sub', :'B', true);
select public.confirm_trip(:'trip_b', now() + interval '3 hours') as jb \gset
select ktest.check(ktest.near(((:'jb'::jsonb) ->> 'returnDeadline')::timestamptz, now() + interval '210 minutes') and (:'jb'::jsonb) ->> 'arrivalCheckAt' is null
  and ktest.near(((:'jb'::jsonb) ->> 'eta')::timestamptz, now() + interval '3 hours'), 'extender plazo reinicia el aviso');
select ktest.check((public.arrive_trip(:'trip_b')) ->> 'status' = 'arrived', 'llegó');
select ktest.expect_error(format('select public.confirm_trip(%L)', :'trip_b'), 'PT409', 'Este zarpe ya está cerrado%');
reset role;
select ktest.check((select count(*) from public.outbox o join public.trips t on t.id = o.trip_id where t.user_id = :'B') = 0, 'llegada sin emergencia no manda mensajes');

-- zarpe "returning" de la versión 1 (sin plazo): el vigilante le asigna eta + 30
insert into public.trips (user_id, user_name, status, eta, alarm_at, confirmed_at)
values ('00000000-0000-0000-0000-0000000000d4', 'Dani', 'returning', now() + interval '10 minutes', now() - interval '10 minutes', now());
select public.kayak_watchdog(now());
select ktest.check((select return_deadline from public.trips where user_name = 'Dani') = now() + interval '40 minutes', 'plazo para returning v1');
rollback;
