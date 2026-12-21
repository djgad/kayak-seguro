-- =====================================================================================
-- Kayak Seguro — 0007: "Eliminar mi cuenta" dentro de la app (exigido por Google Play)
--   * RPC public.delete_my_account(): borra TODOS los datos del usuario que llama y su cuenta (auth.users).
--     Tablas: alerts (las mías y las que otros recibieron sobre mis zarpes), outbox y email_outbox de mis zarpes,
--     catches, positions, trips, contacts, fishing_spots, chat_messages, kayak_admins, profiles; además saca mi id
--     de trips.nearby_notified/last_nearby_notified de otros zarpes y borra el registro de mis audios del bucket
--     'walkie' (storage.objects con nombre <uid>/...).
--   * Política walkie_delete_own: el usuario puede borrar SUS audios con la API de Storage. La app (api.deleteMyAccount)
--     los borra así ANTES de llamar la RPC, porque borrar sólo la fila de storage.objects deja el archivo huérfano.
--   * Con un zarpe abierto (no 'arrived') responde 409: primero hay que marcar la llegada o "Estoy a salvo".
-- Las tablas opcionales (0004/0005/0006) se revisan con to_regclass: funciona aunque alguna migración no esté.
-- Idempotente. NO aplicada todavía: aplicar con `supabase db push` o el editor SQL (ver docs/play-store/checklist.md).
-- =====================================================================================

create or replace function public.delete_my_account() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  u uuid := public._uid();
  n integer;
  res jsonb := '{}'::jsonb;
  my_trips uuid[];
begin
  -- Un zarpe abierto tiene vigilante y avisos de emergencia en curso: no se borra a ciegas.
  if exists (select 1 from public.trips t where t.user_id = u and t.status <> 'arrived') then
    raise exception using message = 'Tienes un zarpe abierto. Marca tu llegada a tierra (o "Estoy a salvo") antes de eliminar tu cuenta.', errcode = 'PT409';
  end if;

  select coalesce(array_agg(t.id), '{}') into my_trips from public.trips t where t.user_id = u;

  delete from public.alerts a where a.recipient_id = u or a.trip_id = any (my_trips);
  get diagnostics n = row_count; res := res || jsonb_build_object('alerts', n);

  delete from public.outbox o where o.trip_id = any (my_trips);
  get diagnostics n = row_count; res := res || jsonb_build_object('outbox', n);

  if to_regclass('public.email_outbox') is not null then
    execute 'delete from public.email_outbox e where e.trip_id = any ($1)' using my_trips;
    get diagnostics n = row_count; res := res || jsonb_build_object('email_outbox', n);
  end if;

  delete from public.catches c where c.user_id = u;
  get diagnostics n = row_count; res := res || jsonb_build_object('catches', n);

  delete from public.positions p where p.user_id = u;
  get diagnostics n = row_count; res := res || jsonb_build_object('positions', n);

  delete from public.trips t where t.user_id = u;
  get diagnostics n = row_count; res := res || jsonb_build_object('trips', n);

  -- Otros zarpes guardan a quién avisaron: se quita mi id
  update public.trips t set nearby_notified = array_remove(t.nearby_notified, u),
    last_nearby_notified = array_remove(t.last_nearby_notified, u)
  where u = any (t.nearby_notified) or u = any (t.last_nearby_notified);

  delete from public.contacts c where c.user_id = u;
  get diagnostics n = row_count; res := res || jsonb_build_object('contacts', n);

  if to_regclass('public.fishing_spots') is not null then
    execute 'delete from public.fishing_spots s where s.user_id = $1' using u;
    get diagnostics n = row_count; res := res || jsonb_build_object('fishing_spots', n);
  end if;

  if to_regclass('public.chat_messages') is not null then
    execute 'delete from public.chat_messages m where m.user_id = $1' using u;
    get diagnostics n = row_count; res := res || jsonb_build_object('chat_messages', n);
  end if;

  if to_regclass('public.kayak_admins') is not null then
    execute 'delete from public.kayak_admins k where k.user_id = $1' using u;
    get diagnostics n = row_count; res := res || jsonb_build_object('kayak_admins', n);
  end if;

  delete from public.profiles p where p.id = u;
  get diagnostics n = row_count; res := res || jsonb_build_object('profiles', n);

  -- Registro de mis audios del walkie-talkie. Supabase bloquea el DELETE directo en storage.objects salvo con
  -- storage.allow_delete_query (sólo en esta transacción). Si algo falla aquí no se impide borrar la cuenta.
  if to_regclass('storage.objects') is not null then
    begin
      perform set_config('storage.allow_delete_query', 'true', true);
      execute 'delete from storage.objects o where o.bucket_id = ''walkie'' and o.name like $1' using (u::text || '/%');
      get diagnostics n = row_count; res := res || jsonb_build_object('walkie_objects', n);
    exception when others then
      raise warning '[delete_my_account] no se pudo borrar el registro de audios de %: %', u, sqlerrm;
      res := res || jsonb_build_object('walkie_objects', null);
    end;
  end if;

  -- La cuenta (sesiones, identidades y lo que quede con "on delete cascade")
  delete from auth.users au where au.id = u;
  get diagnostics n = row_count; res := res || jsonb_build_object('auth_users', n);

  return jsonb_build_object('ok', true, 'deleted', res, 'at', public._iso(now()));
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated, service_role;

-- El usuario puede borrar sus propios audios (walkie/<uid>/...) con la API de Storage
do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists walkie_delete_own on storage.objects';
    execute $p$create policy walkie_delete_own on storage.objects for delete to authenticated
      using (bucket_id = 'walkie' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  else
    raise notice 'storage.objects no existe (base local de pruebas): se omite la política walkie_delete_own.';
  end if;
end
$$;
