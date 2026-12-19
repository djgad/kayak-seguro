-- Kayak Seguro — mapa de pique (zonas anónimas por especie y horario) + puntos de pesca favoritos

alter table public.profiles add column if not exists share_catches boolean not null default true;
grant update (share_catches) on public.profiles to authenticated;

-- Zonas de pique: grilla de ~500 m (0,005°). Sólo conteos agregados, nunca puntos exactos ni nombres.
-- Incluye capturas de usuarios con share_catches = true. Una zona aparece con al menos p_min_count capturas.
create or replace function public.catch_zones(p_min_lat double precision, p_min_lon double precision,
  p_max_lat double precision, p_max_lon double precision, p_species text default null,
  p_days integer default 30, p_min_count integer default 2)
returns table (cell_lat double precision, cell_lon double precision, species text, catches bigint, fishers bigint,
  hours integer[], best_hour integer, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare g constant double precision := 0.005;
begin
  perform public._uid();
  if p_min_lat is null or p_max_lat is null or p_min_lon is null or p_max_lon is null
     or p_max_lat < p_min_lat or p_max_lon < p_min_lon or p_max_lat - p_min_lat > 2 or p_max_lon - p_min_lon > 2 then
    raise exception using message = 'El área del mapa no es válida (máximo 2° por lado).', errcode = 'PT400';
  end if;
  return query
    with c as (
      select lower(btrim(x.species)) as sp,
             floor(x.lat / g) as gy, floor(x.lon / g) as gx, x.user_id, x.t,
             extract(hour from x.t at time zone 'America/Santiago')::integer as h
      from public.catches x join public.profiles p on p.id = x.user_id
      where p.share_catches and x.lat is not null
        and x.t > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
        and x.lat between p_min_lat - g and p_max_lat + g and x.lon between p_min_lon - g and p_max_lon + g
        and (p_species is null or lower(btrim(x.species)) = lower(btrim(p_species)))
    ), agg as (
      select c.gy, c.gx, c.sp, count(*) as n, count(distinct c.user_id) as f, max(c.t) as lt,
             array(select count(*)::integer from generate_series(0, 23) hh left join c c2
                   on c2.gy = c.gy and c2.gx = c.gx and c2.sp = c.sp and c2.h = hh group by hh order by hh) as hrs
      from c group by c.gy, c.gx, c.sp
    )
    select (a.gy + 0.5) * g, (a.gx + 0.5) * g, a.sp, a.n, a.f, a.hrs,
           (select i - 1 from generate_subscripts(a.hrs, 1) i order by a.hrs[i] desc, i limit 1), a.lt
    from agg a where a.n >= greatest(coalesce(p_min_count, 2), 1)
    order by a.n desc limit 500;
end;
$$;

-- Puntos de pesca favoritos (privados de cada usuario)
create table if not exists public.fishing_spots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists fishing_spots_user_idx on public.fishing_spots (user_id, created_at desc);
alter table public.fishing_spots enable row level security;
revoke all on table public.fishing_spots from anon, authenticated;
grant select, insert, update, delete on public.fishing_spots to authenticated;
drop policy if exists fishing_spots_own on public.fishing_spots;
create policy fishing_spots_own on public.fishing_spots for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on function public.catch_zones(double precision, double precision, double precision, double precision, text, integer, integer) from public, anon;
grant execute on function public.catch_zones(double precision, double precision, double precision, double precision, text, integer, integer) to authenticated, service_role;
