-- 0002_cron.sql: trabajos agendados y despacho a la Edge Function sólo en modo cloud
begin;
select ktest.check((select count(*) from cron.job where jobname in ('kayak-watchdog', 'kayak-send-whatsapp') and schedule = '30 seconds') = 2, 'dos trabajos cada 30 s');
select ktest.check((select command from cron.job where jobname = 'kayak-watchdog') = 'select public.kayak_watchdog()', 'comando del vigilante');
insert into public.outbox (kind, to_name, to_phone, body, status) values ('emergency', 'x', '+56911111111', 'hola', 'pending');
-- modo simulate: no llama
select ktest.check(public.kayak_dispatch_whatsapp() is null and (select count(*) from net.calls) = 0, 'simulate no llama a la función');
update public.settings set whatsapp_mode = 'cloud';
-- cloud sin secretos: no llama
select ktest.check(public.kayak_dispatch_whatsapp() is null and (select count(*) from net.calls) = 0, 'sin secretos no llama');
insert into vault.secrets_store values ('kayak_functions_url', 'https://demo.supabase.co/functions/v1/'), ('kayak_cron_secret', 's3cr3t');
select ktest.check(public.kayak_dispatch_whatsapp() is not null, 'cloud con secretos llama');
select ktest.check((select url = 'https://demo.supabase.co/functions/v1/send-whatsapp' and headers ->> 'x-kayak-cron-secret' = 's3cr3t' from net.calls), 'url y secreto');
update public.outbox set status = 'sent';
select ktest.check(public.kayak_dispatch_whatsapp() is null and (select count(*) from net.calls) = 1, 'sin pendientes no llama');
set local role authenticated;
select ktest.expect_error('select public.kayak_dispatch_whatsapp()', '42501');
reset role;
rollback;
