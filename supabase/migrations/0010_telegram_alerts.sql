-- =====================================================================================
-- Kayak Seguro — 0010: alertas automáticas GRATIS por Telegram (v0.9.4)
--   * El contacto de emergencia abre una vez el bot de Kayak Seguro con un link personal (t.me/<bot>?start=<código>)
--     y queda vinculado (public.telegram_links, por pescador + teléfono del contacto: sobrevive a set_contacts).
--   * Cada mensaje que el vigilante del servidor pone en public.outbox (alarma, emergencia, SOS, "llegó bien"…) se
--     copia a public.telegram_outbox para cada contacto vinculado, con la última posición del zarpe.
--   * pg_cron cada 30 s llama a la Edge Function telegram-send si hay pendientes (secretos en Vault:
--     kayak_functions_url y kayak_cron_secret). Sin token del bot (TELEGRAM_BOT_TOKEN) quedan 'pending' y se envían
--     apenas exista.
--   * No depende del teléfono del pescador: funciona aunque se moje o se apague.
-- Idempotente.
-- =====================================================================================

alter table public.settings add column if not exists telegram_bot text;

create table if not exists public.telegram_links (
  user_id uuid not null references auth.users (id) on delete cascade,
  phone text not null,
  name text,
  code text not null unique,
  chat_id bigint,
  linked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, phone)
);
create index if not exists telegram_links_chat_idx on public.telegram_links (chat_id);

create table if not exists public.telegram_outbox (
  id bigserial primary key,
  outbox_id bigint,
  trip_id uuid,
  chat_id bigint not null,
  kind text,
  body text not null,
  lat double precision,
  lon double precision,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists telegram_outbox_pending_idx on public.telegram_outbox (status, created_at);

alter table public.telegram_links enable row level security;
alter table public.telegram_outbox enable row level security;
revoke all on table public.telegram_links, public.telegram_outbox from anon, authenticated;
revoke all on sequence public.telegram_outbox_id_seq from anon, authenticated;

-- Copia a Telegram cada mensaje nuevo del vigilante (cualquier estado: simulado o pendiente de WhatsApp)
create or replace function public._telegram_from_outbox() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.trips;
begin
  select * into t from public.trips where id = new.trip_id;
  if not found then return new; end if;
  insert into public.telegram_outbox (outbox_id, trip_id, chat_id, kind, body, lat, lon)
  select new.id, t.id, l.chat_id, new.kind, new.body,
         coalesce(t.last_lat, t.start_lat), case when t.last_lat is null then t.start_lon else t.last_lon end
  from public.telegram_links l
  where l.user_id = t.user_id and l.phone = new.to_phone and l.chat_id is not null;
  return new;
exception when others then
  raise warning '[Kayak] no se pudo copiar el mensaje % a Telegram: %', new.id, sqlerrm;
  return new;
end;
$$;
drop trigger if exists outbox_to_telegram on public.outbox;
create trigger outbox_to_telegram after insert on public.outbox for each row execute function public._telegram_from_outbox();

-- Código corto y difícil de adivinar para el link t.me/<bot>?start=<código> (Telegram acepta A-Z a-z 0-9 _ -)
create or replace function public._telegram_code() returns text
language sql volatile set search_path = '' as $$
  select 'k' || substr(translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=', '-_'), 1, 15);
$$;

-- Para la app: mis contactos con su link de Telegram y si ya están vinculados
create or replace function public.telegram_contact_links() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public._uid(); bot text := (select s.telegram_bot from public.settings s where s.id);
begin
  insert into public.telegram_links (user_id, phone, name, code)
  select u, c.phone, c.name, public._telegram_code() from public.contacts c where c.user_id = u
  on conflict (user_id, phone) do update set name = excluded.name;
  return jsonb_build_object(
    'bot', bot,
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object('name', c.name, 'phone', c.phone, 'code', l.code, 'linked', l.chat_id is not null,
                                          'linkedAt', public._iso(l.linked_at)) order by c.position, c.created_at)
      from public.contacts c join public.telegram_links l on l.user_id = c.user_id and l.phone = c.phone
      where c.user_id = u), '[]'::jsonb));
end;
$$;
revoke all on function public.telegram_contact_links() from public, anon;
grant execute on function public.telegram_contact_links() to authenticated, service_role;

-- Para la Edge Function telegram-send: toma hasta p_limit pendientes (y reintenta fallidos hasta 5 veces)
create or replace function public.kayak_claim_telegram(p_limit integer default 20) returns setof public.telegram_outbox
language plpgsql volatile security definer set search_path = '' as $$
begin
  return query
    update public.telegram_outbox o set status = 'sending', attempts = o.attempts + 1
    where o.id in (
      select x.id from public.telegram_outbox x
      where (x.status = 'pending' or (x.status = 'failed' and x.attempts < 5 and x.created_at > now() - interval '2 hours')
             or (x.status = 'sending' and x.created_at < now() - interval '2 minutes' and x.attempts < 5))
      order by x.created_at limit least(greatest(coalesce(p_limit, 20), 1), 50)
      for update skip locked)
    returning o.*;
end;
$$;
revoke all on function public.kayak_claim_telegram(integer) from public, anon, authenticated;
grant execute on function public.kayak_claim_telegram(integer) to service_role;

-- pg_cron: cada 30 s, si hay mensajes de Telegram por enviar, llama a la Edge Function telegram-send
create or replace function public.kayak_dispatch_telegram() returns bigint
language plpgsql security definer set search_path = '' as $$
declare url text; secret text;
begin
  if not exists (select 1 from public.telegram_outbox o
                 where o.status = 'pending' or (o.status = 'failed' and o.attempts < 5 and o.created_at > now() - interval '2 hours')
                    or (o.status = 'sending' and o.created_at < now() - interval '2 minutes' and o.attempts < 5)) then
    return null;
  end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'kayak_functions_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'kayak_cron_secret';
  if url is null or secret is null then
    raise warning '[Kayak] faltan los secretos kayak_functions_url / kayak_cron_secret en Vault';
    return null;
  end if;
  return net.http_post(
    url := rtrim(url, '/') || '/telegram-send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-kayak-cron-secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000);
end;
$$;
revoke all on function public.kayak_dispatch_telegram() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'kayak-send-telegram') then
    perform cron.unschedule('kayak-send-telegram');
  end if;
  perform cron.schedule('kayak-send-telegram', '30 seconds', 'select public.kayak_dispatch_telegram()');
end
$$;

-- (aplicada como kayak_0010b_cron_secret_check) La Edge Function telegram-send compara x-kayak-cron-secret con el
-- secreto de Vault "kayak_cron_secret" mediante esta función (así la función no guarda una copia del secreto).
-- Requiere crear en Vault: kayak_functions_url (https://<proyecto>.supabase.co/functions/v1) y kayak_cron_secret.
create or replace function public.kayak_check_cron_secret(p_secret text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s text;
begin
  select decrypted_secret into s from vault.decrypted_secrets where name = 'kayak_cron_secret';
  return s is not null and p_secret is not null and length(p_secret) = length(s) and p_secret = s;
end;
$$;
revoke all on function public.kayak_check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.kayak_check_cron_secret(text) to service_role;
