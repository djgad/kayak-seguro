-- Kayak Seguro — usuarios en línea (aplicada en Supabase como kayak_0003_presence)
alter table public.profiles add column if not exists last_seen_at timestamptz;
create index if not exists profiles_last_seen_idx on public.profiles (last_seen_at);

-- Latido de la app (cada ~60 s con la app abierta): marca al usuario en línea y devuelve los conteos.
-- Sólo números: nunca nombres ni posiciones de otros usuarios.
create or replace function public.kayak_heartbeat() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public._uid();
begin
  update public.profiles set last_seen_at = now() where id = u;
  return jsonb_build_object(
    'online', (select count(*) from public.profiles p where p.last_seen_at > now() - interval '3 minutes'),
    'atSea', (select count(*) from public.trips t where t.status in ('active', 'alarm', 'returning', 'emergency')
               and coalesce(t.last_seen_at, t.departed_at) > now() - interval '30 minutes'),
    'at', public._iso(now()));
end;
$$;
revoke all on function public.kayak_heartbeat() from public, anon, authenticated;
grant execute on function public.kayak_heartbeat() to authenticated, service_role;
