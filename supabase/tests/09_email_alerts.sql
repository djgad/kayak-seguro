-- 0006: correo opcional en contactos, cola de correos (email_outbox) en emergencia / a salvo / llegada, RLS y cola de envío
\set A '00000000-0000-0000-0000-0000000000a1'
\set B '00000000-0000-0000-0000-0000000000b2'
begin;
select ktest.make_users();
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
-- correo inválido => 400 con nombre
select ktest.expect_error($q$select public.set_contacts('[{"name":"María","phone":"912345678","email":"maria@"}]')$q$, 'PT400', 'El correo de María no es válido%');
-- sin correo: respuesta idéntica a 0001 (sin la clave email)
select ktest.check(public.set_contacts('[{"name":"Pedro","phone":"+56987654321"}]') = '[{"name":"Pedro","phone":"+56987654321"}]'::jsonb, 'sin correo, igual que antes');
-- correo normalizado (minúsculas, sin espacios); vacío = sin correo; número no-string se ignora
select ktest.check(public.set_contacts('[{"name":"María","phone":"912345678","email":"  Maria.Rojas@Gmail.COM "},{"name":"Pedro","phone":"+56987654321","email":""},{"name":"Juan","phone":"+56955556666","email":5}]')
  = '[{"name":"María","phone":"+56912345678","email":"maria.rojas@gmail.com"},{"name":"Pedro","phone":"+56987654321"},{"name":"Juan","phone":"+56955556666"}]'::jsonb, 'set_contacts guarda el correo');
select ktest.check(public.kayak_me() -> 'contacts' -> 0 ->> 'email' = 'maria.rojas@gmail.com' and not (public.kayak_me() -> 'contacts' -> 1 ? 'email'), 'kayak_me entrega el correo');
-- escritura directa a la tabla también se valida (trigger + check)
select ktest.expect_error(format($q$update public.contacts set email = 'sin arroba' where user_id = %L$q$, :'A'), 'PT400', 'El correo de % no es válido.');
-- el anónimo no ve nada
reset role;
set local role anon;
select ktest.expect_error('select * from public.email_outbox', '42501');
reset role;

-- Zarpe de A y emergencia por el vigilante (no confirmó)
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select (public.start_trip(now() + interval '60 minutes', -33.0472, -71.6127)) ->> 'id' as trip \gset
reset role;
select public.kayak_watchdog(now() + interval '60 minutes');
select ktest.check((select status from public.trips where id = :'trip') = 'emergency', 'emergencia');
select ktest.check((select count(*) from public.outbox where trip_id = :'trip' and kind = 'emergency') = 3, 'WhatsApp a los 3 contactos (sin cambios)');
select ktest.check((select count(*) from public.email_outbox where trip_id = :'trip') = 1, 'un correo (sólo María tiene correo)');
select ktest.check((select to_email = 'maria.rojas@gmail.com' and to_name = 'María' and kind = 'emergency' and reason = 'no_confirmo' and status = 'simulated' and attempts = 0
  from public.email_outbox where trip_id = :'trip'), 'correo simulado por defecto (email_mode = off)');
select ktest.check((select subject = 'ALERTA: Ana Rojas no confirmó su regreso del mar — Kayak Seguro' from public.email_outbox), 'asunto');
select ktest.check((select body like '🚨 ALERTA KAYAK SEGURO: Ana Rojas zarpó a las %'
  || E'\n\nÚltima posición (UTM): 19H 256027.96 E 6340445.72 N (WGS84 / UTM 19S)\nLat/Lon: -33.04720, -71.61270\nVer en Google Maps: https://maps.google.com/?q=-33.047200,-71.612700'
  || E'\nInforme del zarpe (ruta completa): /functions/v1/report?trip=%&k=%\nRuta en GPX (Google Earth, OruxMaps, etc.): /functions/v1/report?trip=%&k=%&format=gpx'
  || E'\nHora de la alerta: %:% (hora de Chile)\n\nEmergencias marítimas: Armada de Chile 137.\nMensaje automático de Kayak Seguro.' from public.email_outbox), 'cuerpo con UTM, lat/lon, Google Maps, informe y GPX');
-- idempotencia
select public.kayak_watchdog(now() + interval '61 minutes');
select ktest.check((select count(*) from public.email_outbox) = 1, 'no repite el correo');

-- el dueño ve sus correos; B no
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select ktest.check((select count(*) from public.email_outbox) = 1, 'A ve su correo');
select ktest.expect_error('insert into public.email_outbox (kind, to_name, to_email, subject, body) values (''safe'',''x'',''x@x.cl'',''s'',''b'')', '42501');
select ktest.expect_error('select * from public.kayak_claim_email_outbox(5)', '42501');
select ktest.expect_error(format('select public.kayak_email_trip(%L)', :'trip'), '42501');
select set_config('request.jwt.claim.sub', :'B', true);
select ktest.check((select count(*) from public.email_outbox) = 0, 'B no ve correos ajenos');
reset role;

-- modo resend: "estoy a salvo" queda pendiente
update public.settings set email_mode = 'resend';
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.safe_trip(:'trip', now() + interval '2 hours');
reset role;
select ktest.check((select status = 'pending' and kind = 'safe' and reason is null and subject = 'Falsa alarma: Ana Rojas está a salvo — Kayak Seguro'
  and body like '✅ KAYAK SEGURO: Ana Rojas está a salvo (falsa alarma).%' || E'\n\nInforme del zarpe: %' from public.email_outbox where kind = 'safe'), 'correo de falsa alarma pendiente');

-- SOS: asunto SOS, pendiente
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.sos_trip(:'trip', -33.0480, -71.6150, 'manual', 'ayuda');
reset role;
select ktest.check((select count(*) from public.email_outbox where kind = 'emergency' and reason = 'sos' and status = 'pending'
  and subject = 'ALERTA SOS: Ana Rojas pide ayuda en el mar — Kayak Seguro' and body like '%https://maps.google.com/?q=-33.048000,-71.615000%') = 1, 'correo SOS');

-- cola: reclama, reintenta hasta 3 veces
select ktest.check((select count(*) from public.kayak_claim_email_outbox(10)) = 2, 'reclama los 2 pendientes');
select ktest.check((select count(*) from public.email_outbox where status = 'sending' and attempts = 1 and claimed_at is not null) = 2, 'quedan enviando, intento 1');
select ktest.check((select count(*) from public.kayak_claim_email_outbox(10)) = 0, 'no reclama dos veces');
update public.email_outbox set claimed_at = now() - interval '6 minutes' where status = 'sending';
select ktest.check((select count(*) from public.kayak_claim_email_outbox(10)) = 2, 'retoma los atascados');
update public.email_outbox set status = 'sending', attempts = 3, claimed_at = now() - interval '6 minutes' where kind = 'safe';
select ktest.check((select count(*) from public.kayak_claim_email_outbox(10)) = 0, 'sin intentos restantes no reclama');
select ktest.check((select status = 'failed' and error like 'Sin respuesta%' from public.email_outbox where kind = 'safe'), '3 intentos => failed');
-- datos para el GPX
select ktest.check(jsonb_array_length(public.kayak_email_trip(:'trip') -> 'track') >= 2, 'kayak_email_trip con la ruta');

-- un error al crear correos nunca bloquea la emergencia ni el WhatsApp
update public.settings set email_mode = 'off';
alter table public.email_outbox add constraint ktest_block check (kind <> 'followup');
set local role authenticated;
select set_config('request.jwt.claim.sub', :'A', true);
select public.arrive_trip(:'trip');
reset role;
select ktest.check((select count(*) from public.outbox where kind = 'followup') = 3, 'WhatsApp de llegada igual se crea');
select ktest.check((select count(*) from public.email_outbox where kind = 'followup') = 0, 'correo falló sin romper nada');
rollback;
