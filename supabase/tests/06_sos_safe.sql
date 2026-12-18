-- v2: SOS, vuelco, "estoy a salvo" y llegada después de una emergencia
\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b2'
begin;
select ktest.make_users();
set local role authenticated;
select set_config('request.jwt.claim.sub', :'B', true);
select public.set_contacts('[{"name":"Lucho","phone":"+56911112222"}]');
select (public.start_trip(now() + interval '5 hours', -33.0500, -71.6200)) ->> 'id' as trip_b \gset
select set_config('request.jwt.claim.sub', :'A', true);
select public.set_contacts('[{"name":"María","phone":"912345678"},{"name":"Pedro","phone":"+56987654321"}]');
select (public.start_trip(now() + interval '2 hours', -33.0472, -71.6127)) ->> 'id' as trip \gset
select ktest.expect_error(format($q$select public.sos_trip(%L, null, null, 'otro')$q$, :'trip'), 'PT400', 'kind debe ser ''manual'' o ''vuelco''.');
select ktest.expect_error(format($q$select public.sos_trip(%L, null, null, 'manual', repeat('x', 301))$q$, :'trip'), 'PT400', '%máximo 300%');
select ktest.expect_error(format($q$select public.sos_trip(%L, -33, null)$q$, :'trip'), 'PT400', 'Las coordenadas del SOS%');
select ktest.expect_error(format($q$select public.safe_trip(%L, now() + interval '1 hour')$q$, :'trip'), 'PT409', 'Solo puedes marcar "Estoy a salvo"%');
select public.sos_trip(:'trip', -33.0480, -71.6150, 'manual', '  se me dio vuelta  ') as j \gset
select ktest.check((:'j'::jsonb) ->> 'status' = 'emergency' and (:'j'::jsonb) ->> 'emergencyReason' = 'sos', 'SOS => emergency/sos');
select ktest.check((:'j'::jsonb) #>> '{sos,kind}' = 'manual' and (:'j'::jsonb) #>> '{sos,note}' = 'se me dio vuelta' and (:'j'::jsonb) #>> '{sos,lat}' = '-33.048', 'sos guardado');
select ktest.check((:'j'::jsonb) #>> '{lastPosition,lat}' = '-33.048', 'posición del SOS agregada a la ruta');
reset role;
select ktest.check((select count(*) from public.outbox where kind = 'emergency' and reason = 'sos') = 2, 'WhatsApp SOS a cada contacto');
select ktest.check((select bool_and(body like '🆘 ALERTA KAYAK SEGURO: Ana Rojas activó SOS a las % (hora de Chile). Mensaje: "se me dio vuelta". Zarpó a las % y su arribo estimado era a las %. Última posición: % Llama a la Armada (emergencias marítimas 137) si no logras comunicarte de inmediato.') from public.outbox), 'texto SOS');
select ktest.check((select count(*) from public.alerts where kind = 'emergency_nearby' and recipient_id = :'B' and payload ->> 'reason' = 'sos' and payload #>> '{sos,kind}' = 'manual') = 1, 'B avisado del SOS');
-- SOS repetido: no repite envíos
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.sos_trip(:'trip');
reset role;
select ktest.check((select count(*) from public.outbox) = 2 and (select count(*) from public.alerts) = 1, 'SOS repetido no reenvía');
-- Estoy a salvo
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select ktest.expect_error(format($q$select public.safe_trip(%L, null)$q$, :'trip'), 'PT400', 'Debes indicar la hora%');
select public.safe_trip(:'trip', now() + interval '3 hours') as s \gset
select ktest.check((:'s'::jsonb) ->> 'status' = 'active' and ktest.near(((:'s'::jsonb) ->> 'eta')::timestamptz, now() + interval '3 hours')
  and ktest.near(((:'s'::jsonb) ->> 'safeAt')::timestamptz, now()) and (:'s'::jsonb) ->> 'alarmTriggeredAt' is null, 'a salvo: vuelve a active con nueva eta');
reset role;
select ktest.check((select count(*) from public.outbox where kind = 'safe') = 2, 'aviso "a salvo" a cada contacto');
select ktest.check((select bool_and(body like '✅ KAYAK SEGURO: Ana Rojas está a salvo (falsa alarma). Avisó a las % que sigue en el mar; su nueva hora estimada de arribo es % (hora de Chile).%') from public.outbox where kind = 'safe'), 'texto a salvo');
select ktest.check((select count(*) from public.alerts where kind = 'emergency_resolved' and recipient_id = :'B' and payload ->> 'reason' = 'safe') = 1, 'B sabe que está a salvo');
select ktest.check((select emergency_notified_at is null from public.trips where id = :'trip'), 'se puede avisar de nuevo');
-- Segunda emergencia: vuelco
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.sos_trip(:'trip', null, null, 'vuelco');
reset role;
select ktest.check((select count(*) from public.outbox where reason = 'vuelco') = 2, 'vuelco avisa de nuevo');
select ktest.check((select bool_and(body like '🆘 ALERTA KAYAK SEGURO: posible vuelco detectado de Ana Rojas a las %') from public.outbox where reason = 'vuelco'), 'texto vuelco');
select ktest.check((select count(*) from public.alerts where kind = 'emergency_nearby' and recipient_id = :'B') = 2, 'B avisado otra vez');
-- Llegó a tierra después de la emergencia
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select ktest.check((public.arrive_trip(:'trip')) ->> 'status' = 'arrived', 'llegó');
select public.arrive_trip(:'trip');
select ktest.expect_error(format($q$select public.sos_trip(%L)$q$, :'trip'), 'PT409', 'Este zarpe ya está cerrado%137.');
reset role;
select ktest.check((select count(*) from public.outbox where kind = 'followup') = 2, '"llegó bien" una vez por contacto');
select ktest.check((select bool_and(body like '✅ KAYAK SEGURO: Ana Rojas marcó su llegada a tierra a las % (hora de Chile). Está todo bien%') from public.outbox where kind = 'followup'), 'texto llegada');
select ktest.check((select count(*) from public.alerts where kind = 'emergency_resolved' and recipient_id = :'B' and payload ->> 'reason' = 'arrived') = 1, 'B sabe que llegó');
-- safe desde returning: vuelve a returning con nuevo plazo
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select (public.start_trip(now() + interval '2 hours')) ->> 'id' as trip2 \gset
select public.confirm_trip(:'trip2');
select public.sos_trip(:'trip2');
select public.safe_trip(:'trip2', now() + interval '4 hours') as s2 \gset
select ktest.check((:'s2'::jsonb) ->> 'status' = 'returning' and ktest.near(((:'s2'::jsonb) ->> 'returnDeadline')::timestamptz, now() + interval '270 minutes'), 'safe en returning => returning + nuevo plazo');
reset role;
rollback;
