-- Vigilante: active -> alarm (eta-20) -> emergency no_confirmo (eta), avisos, idempotencia
\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b2'
\set C '00000000-0000-0000-0000-0000000000c3'
\set D '00000000-0000-0000-0000-0000000000d4'
begin;
select ktest.make_users();
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.set_contacts('[{"name":"María","phone":"912345678"},{"name":"Pedro","phone":"+56987654321"}]');
select (public.start_trip(now() + interval '60 minutes', -33.0472, -71.6127)) ->> 'id' as trip_a \gset
select set_config('request.jwt.claim.sub', :'B', true);
select public.set_contacts('[{"name":"Lucho","phone":"+56911112222"}]');
select (public.start_trip(now() + interval '5 hours', -33.0500, -71.6200)) ->> 'id' as trip_b \gset
select set_config('request.jwt.claim.sub', :'C', true);
select public.set_contacts('[{"name":"Tere","phone":"+56933334444"}]');
select (public.start_trip(now() + interval '5 hours', -33.1500, -71.6127)) ->> 'id' as trip_c \gset
select set_config('request.jwt.claim.sub', :'D', true);
select public.set_contacts('[{"name":"Rafa","phone":"+56955556666"}]');
reset role;

-- 39 min: nada
select ktest.check(public.kayak_watchdog(now() + interval '39 minutes') = '{"alarms":0,"emergencies":0,"arrivalChecks":0}', 'antes de eta-20 no pasa nada');
select ktest.check((select status from public.trips where id = :'trip_a') = 'active', 'sigue activo');
-- 40 min: alarma
select ktest.check((public.kayak_watchdog(now() + interval '40 minutes') ->> 'alarms') = '1', 'alarma a eta-20');
select ktest.check((select status from public.trips where id = :'trip_a') = 'alarm', 'status alarm');
select ktest.check((select alarm_triggered_at from public.trips where id = :'trip_a') = now() + interval '40 minutes', 'alarm_triggered_at');
select ktest.check((select count(*) from public.alerts where kind = 'trip_alarm' and recipient_id = :'A') = 1, 'aviso trip_alarm al dueño');
select ktest.check((select payload ->> 'minutesLeft' from public.alerts where kind = 'trip_alarm') = '20', 'minutesLeft 20');
select ktest.check((select payload #>> '{trip,status}' from public.alerts where kind = 'trip_alarm') = 'alarm', 'payload con el trip');
select ktest.check((select payload ->> 'kind' from public.alerts where kind = 'trip_alarm') = 'confirm', 'kind confirm');
select ktest.check((public.kayak_watchdog(now() + interval '45 minutes') ->> 'alarms') = '0', 'alarma una sola vez');
select ktest.check((select count(*) from public.outbox) = 0, 'aún sin WhatsApp');
-- 60 min (= eta): emergencia
select ktest.check((public.kayak_watchdog(now() + interval '60 minutes') ->> 'emergencies') = '1', 'emergencia a la eta');
select ktest.check((select status || '/' || emergency_reason from public.trips where id = :'trip_a') = 'emergency/no_confirmo', 'emergency no_confirmo');
select ktest.check((select count(*) from public.outbox where trip_id = :'trip_a' and kind = 'emergency' and status = 'simulated') = 2, 'un WhatsApp simulado por contacto');
select ktest.check((select string_agg(to_name || ' ' || to_phone, ', ' order by id) from public.outbox) = 'María +56912345678, Pedro +56987654321', 'destinatarios');
select ktest.check((select bool_and(body like '🚨 ALERTA KAYAK SEGURO: Ana Rojas zarpó a las % y debía llegar a tierra a las % (hora de Chile) y no ha confirmado su regreso. Última posición: 19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S) | lat -33.04720, lon -71.61270 a las %. Ruta completa e informe para la Gobernación Marítima: /functions/v1/report?trip=%&k=%. Si no logras comunicarte, llama a la Armada (emergencias marítimas 137).') from public.outbox), 'texto de alerta');
select ktest.check((select jsonb_array_length(template_params) from public.outbox limit 1) = 6, '6 variables de plantilla');
select ktest.check((select count(*) from public.alerts where kind = 'emergency_nearby') = 1, 'un solo aviso a cercanos');
select ktest.check((select recipient_id from public.alerts where kind = 'emergency_nearby') = :'B', 'aviso sólo a B (C está a 11 km, D sin zarpe, A es el dueño)');
select ktest.check((select (payload ->> 'distanceKm')::float between 0.5 and 1 from public.alerts where kind = 'emergency_nearby'), 'distanceKm');
select ktest.check((select payload ->> 'reason' = 'no_confirmo' and payload ->> 'userName' = 'Ana Rojas' and payload #>> '{lastPosition,utmText}' like '19H %'
  and payload ->> 'text' like '⚠️ Kayakista cerca de ti sin confirmar regreso: Ana Rojas (debía llegar a las %' from public.alerts where kind = 'emergency_nearby'), 'payload del aviso cercano');
select ktest.check((select nearby_notified = array[:'B'::uuid] and last_nearby_notified = array[:'B'::uuid] from public.trips where id = :'trip_a'), 'nearby_notified');
-- idempotencia: dos pasadas más no envían nada nuevo
select public.kayak_watchdog(now() + interval '61 minutes');
select public.kayak_watchdog(now() + interval '62 minutes');
select ktest.check((select count(*) from public.outbox) = 2 and (select count(*) from public.alerts) = 2, 'vigilante idempotente');
-- el dueño ve su aviso, los mensajes y no puede confirmar en emergencia
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select ktest.check((select count(*) from public.outbox) = 2, 'A ve mensajes enviados');
select ktest.expect_error(format('select public.confirm_trip(%L)', :'trip_a'), 'PT409', 'La alerta de emergencia ya se envió%');
select set_config('request.jwt.claim.sub', :'C', true);
select ktest.check((select count(*) from public.alerts) = 0, 'C no recibió aviso');
reset role;
-- modo cloud: los mensajes quedan 'pending' para la Edge Function
update public.settings set whatsapp_mode = 'cloud';
select public.kayak_watchdog(now() + interval '5 hours');
select ktest.check((select count(*) from public.outbox where status = 'pending') = 2, 'cloud => pending (B y C)');
select ktest.check((select count(*) from public.kayak_claim_outbox(10)) = 2, 'claim toma 2');
select ktest.check((select count(*) from public.outbox where status = 'sending') = 2, 'claim marca sending');
select ktest.check((select count(*) from public.kayak_claim_outbox(10)) = 0, 'claim no repite');
rollback;
