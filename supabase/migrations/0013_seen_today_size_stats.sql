-- v1.2 — (1) Modo administrador: quiénes entraron hoy (hora de Chile) a la app.
--        (2) Medallas por talla: promedio de talla por especie entre todos los usuarios (sólo números agregados,
--            sin nombres ni lugares; especies con menos de 5 capturas medidas no se informan).

create or replace function public.admin_seen_today()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.kayak_is_admin() then
    raise exception 'Sólo para administradores.' using errcode = 'PT403';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'name', p.name,
             'lastSeenAt', public._iso(p.last_seen_at),
             'atSea', exists (select 1 from public.trips t where t.user_id = p.id and t.status <> 'arrived'),
             'tripsToday', (select count(*) from public.trips t where t.user_id = p.id
                              and t.departed_at >= (date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago')))
           order by p.last_seen_at desc)
    from public.profiles p
    where p.last_seen_at >= (date_trunc('day', now() at time zone 'America/Santiago') at time zone 'America/Santiago')
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_seen_today() from public, anon;
grant execute on function public.admin_seen_today() to authenticated;

create or replace function public.species_size_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('avg', round(a::numeric, 1), 'n', n)), '{}'::jsonb)
  from (
    select lower(trim(c.species)) as k, avg(c.size_cm) as a, count(*) as n
    from public.catches c
    where c.size_cm is not null and c.size_cm > 0 and c.size_cm < 300 and c.species is not null
    group by lower(trim(c.species))
    having count(*) >= 5
  ) s;
$$;
revoke all on function public.species_size_stats() from public, anon;
grant execute on function public.species_size_stats() to authenticated;
