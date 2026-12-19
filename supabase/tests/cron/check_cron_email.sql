-- 0006_email_alerts.sql: trabajo kayak-send-email y despacho a send-email sólo con email_mode = 'resend'
begin;
select ktest.check((select count(*) from cron.job where jobname = 'kayak-send-email' and schedule = '30 seconds'
  and command = 'select public.kayak_dispatch_email()') = 1, 'trabajo kayak-send-email cada 30 s');
delete from net.calls;
delete from vault.secrets_store;
insert into public.email_outbox (kind, to_name, to_email, subject, body, status) values ('emergency', 'x', 'x@example.cl', 's', 'b', 'pending');
select ktest.check(public.kayak_dispatch_email() is null and (select count(*) from net.calls) = 0, 'email_mode off no llama');
update public.settings set email_mode = 'resend';
select ktest.check(public.kayak_dispatch_email() is null and (select count(*) from net.calls) = 0, 'sin secretos no llama');
insert into vault.secrets_store values ('kayak_functions_url', 'https://demo.supabase.co/functions/v1/'), ('kayak_cron_secret', 's3cr3t');
select ktest.check(public.kayak_dispatch_email() is not null, 'resend con secretos llama');
select ktest.check((select url = 'https://demo.supabase.co/functions/v1/send-email' and headers ->> 'x-kayak-cron-secret' = 's3cr3t' from net.calls), 'url y secreto');
update public.email_outbox set status = 'sent';
select ktest.check(public.kayak_dispatch_email() is null and (select count(*) from net.calls) = 1, 'sin pendientes no llama');
set local role authenticated;
select ktest.expect_error('select public.kayak_dispatch_email()', '42501');
reset role;
rollback;
