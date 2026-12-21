-- =====================================================================================
-- Kayak Seguro — 0011: prueba gratis de 15 días y suscripción (v1.0, cobro en MODO PRUEBA)
--   * Cada cuenta tiene 15 días con todo desde su primer ingreso (profiles.trial_started_at).
--   * Después, sin suscripción, la app bloquea los extras (mapa, mapa de pique, chat, bitácora, mareas, juego…).
--     El zarpe, el vigilante del servidor, el SOS y las alertas automáticas a los contactos NUNCA se bloquean.
--   * Administradores: sin límite.
--   * subscriptions: estado de la suscripción ($5.000 CLP/mes). Por ahora sólo la puede activar un administrador
--     (admin_set_subscription) o, más adelante, la verificación de Google Play Billing (Edge Function, service role).
-- Idempotente.
-- =====================================================================================

alter table public.profiles add column if not exists trial_started_at timestamptz not null default now();

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null default 'none' check (status in ('none', 'active', 'canceled', 'expired')),
  source text check (source in ('admin', 'google_play', 'test')),
  current_period_end timestamptz,
  product_id text,
  purchase_token text,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
revoke all on table public.subscriptions from anon, authenticated;

-- Estado de acceso de quien llama
create or replace function public.kayak_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := public._uid();
  trial_days constant integer := 15;
  started timestamptz;
  ends timestamptz;
  s public.subscriptions;
  is_admin boolean := exists (select 1 from public.kayak_admins a where a.user_id = u);
  subscribed boolean;
begin
  select p.trial_started_at into started from public.profiles p where p.id = u;
  started := coalesce(started, now());
  ends := started + make_interval(days => trial_days);
  select * into s from public.subscriptions x where x.user_id = u;
  subscribed := found and s.status in ('active', 'canceled') and s.current_period_end is not null and s.current_period_end > now();
  return jsonb_build_object(
    'admin', is_admin,
    'trialDays', trial_days,
    'trialEndsAt', public._iso(ends),
    'trialDaysLeft', greatest(0, ceil(extract(epoch from (ends - now())) / 86400))::integer,
    'subscribed', subscribed,
    'subscriptionUntil', case when subscribed then public._iso(s.current_period_end) end,
    'premium', is_admin or subscribed or now() < ends,
    'priceClp', 5000);
end;
$$;
revoke all on function public.kayak_access() from public, anon;
grant execute on function public.kayak_access() to authenticated, service_role;

-- Administrador: activa (o quita, con p_months = 0) la suscripción de una cuenta por correo. Para el modo prueba
-- y pagos manuales mientras no exista Google Play Billing.
create or replace function public.admin_set_subscription(p_email text, p_months integer default 1) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := public._uid(); target uuid; until timestamptz;
begin
  if not exists (select 1 from public.kayak_admins a where a.user_id = u) then
    raise exception using message = 'Sólo para administradores.', errcode = 'PT403';
  end if;
  select au.id into target from auth.users au where lower(au.email) = lower(btrim(coalesce(p_email, '')));
  if target is null then raise exception using message = 'No hay una cuenta con ese correo.', errcode = 'PT404'; end if;
  if coalesce(p_months, 0) <= 0 then
    insert into public.subscriptions (user_id, status, source, current_period_end, updated_at)
    values (target, 'expired', 'admin', now(), now())
    on conflict (user_id) do update set status = 'expired', current_period_end = now(), updated_at = now();
    return jsonb_build_object('ok', true, 'until', null);
  end if;
  until := greatest(now(), coalesce((select x.current_period_end from public.subscriptions x where x.user_id = target), now()))
           + make_interval(months => least(p_months, 24));
  insert into public.subscriptions (user_id, status, source, current_period_end, updated_at)
  values (target, 'active', 'admin', until, now())
  on conflict (user_id) do update set status = 'active', source = 'admin', current_period_end = until, updated_at = now();
  return jsonb_build_object('ok', true, 'until', public._iso(until));
end;
$$;
revoke all on function public.admin_set_subscription(text, integer) from public, anon;
grant execute on function public.admin_set_subscription(text, integer) to authenticated, service_role;
