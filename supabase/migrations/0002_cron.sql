-- =====================================================================================
-- Kayak Seguro — tareas programadas (sólo en Supabase; no corre en la base local de pruebas)
--   * kayak-watchdog: el vigilante cada 30 s (alarma, emergencia, "¿ya llegaste?", no_llego)
--   * kayak-send-whatsapp: cada 30 s llama a la Edge Function send-whatsapp, SÓLO si
--     settings.whatsapp_mode = 'cloud' y hay mensajes 'pending'. En modo 'simulate' (por defecto)
--     no se llama a nada y los mensajes quedan como 'simulated' en public.outbox.
--
-- Para activar el envío real (más adelante), guardar en Vault la URL de las funciones y un secreto
-- compartido (el mismo valor que el secreto KAYAK_CRON_SECRET de la Edge Function):
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1', 'kayak_functions_url');
--   select vault.create_secret('<secreto-largo-al-azar>', 'kayak_cron_secret');
--   update public.settings set whatsapp_mode = 'cloud';
-- =====================================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.kayak_dispatch_whatsapp() returns bigint
language plpgsql security definer set search_path = '' as $$
declare url text; secret text;
begin
  if (select s.whatsapp_mode from public.settings s where s.id) <> 'cloud' then return null; end if;
  if not exists (select 1 from public.outbox where status = 'pending') then return null; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'kayak_functions_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'kayak_cron_secret' limit 1;
  if coalesce(url, '') = '' or coalesce(secret, '') = '' then
    raise warning '[Kayak] whatsapp_mode=cloud pero faltan los secretos kayak_functions_url / kayak_cron_secret en Vault';
    return null;
  end if;
  return net.http_post(
    url := rtrim(url, '/') || '/send-whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-kayak-cron-secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000);
end;
$$;
revoke all on function public.kayak_dispatch_whatsapp() from public, anon, authenticated;
grant execute on function public.kayak_dispatch_whatsapp() to service_role;

-- cron.schedule con el mismo nombre reemplaza el trabajo existente (idempotente)
select cron.schedule('kayak-watchdog', '30 seconds', $$select public.kayak_watchdog()$$);
select cron.schedule('kayak-send-whatsapp', '30 seconds', $$select public.kayak_dispatch_whatsapp()$$);
