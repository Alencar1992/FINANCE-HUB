-- Diário de entregas independente das movimentações e do saldo principal.
create table public.delivery_platforms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on delete cascade,
  name text not null check (char_length(regexp_replace(btrim(name), '\s+', ' ', 'g')) between 2 and 80),
  normalized_name text generated always as (upper(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  active boolean not null default true,
  unique (owner_id, id),
  unique (owner_id, normalized_name)
);

create table public.delivery_days (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on delete cascade,
  work_date date not null check (work_date between date '0001-01-01' and date '9999-12-31'),
  distance_km numeric not null check (distance_km between 0 and 99999.99 and scale(distance_km) <= 2),
  efficiency_km_l numeric check (efficiency_km_l > 0 and efficiency_km_l <= 999.99 and scale(efficiency_km_l) <= 2),
  fuel_price numeric check (fuel_price > 0 and fuel_price <= 999.9999 and scale(fuel_price) <= 4),
  revision uuid not null default gen_random_uuid(),
  unique (owner_id, id),
  unique (owner_id, work_date)
);

create table public.delivery_earnings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  day_id uuid not null,
  platform_id uuid not null,
  gross_amount numeric not null check (gross_amount between 0 and 99999999.99 and scale(gross_amount) <= 2),
  unique (owner_id, day_id, platform_id),
  foreign key (owner_id, day_id) references public.delivery_days(owner_id, id) on delete cascade,
  foreign key (owner_id, platform_id) references public.delivery_platforms(owner_id, id)
);
create index delivery_earnings_platform_idx on public.delivery_earnings(owner_id, platform_id);

do $$
declare table_name text;
begin
  foreach table_name in array array['delivery_platforms', 'delivery_days', 'delivery_earnings'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
    execute format(
      'create policy delivery_account on public.%I for all to authenticated
       using (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>''is_anonymous''), ''false'') = ''false'')
       with check (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>''is_anonymous''), ''false'') = ''false'')',
      table_name
    );
    execute format(
      'create trigger finance_audit_immutable after insert or update or delete on public.%I
       for each row execute function private.write_finance_audit()',
      table_name
    );
  end loop;
end $$;

grant insert (owner_id, name), update (name, active) on public.delivery_platforms to authenticated;

-- Somente o gravador interno escreve dias e ganhos, sempre em uma transação.
create schema delivery_internal;
revoke all on schema delivery_internal from public, anon, authenticated;
grant usage on schema delivery_internal to authenticated;

create function delivery_internal.save_day(
  p_day_id uuid, p_revision uuid, p_work_date date, p_distance_km numeric,
  p_efficiency_km_l numeric, p_fuel_price numeric, p_earnings jsonb
) returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
declare
  account_id uuid := auth.uid();
  target_day uuid;
  actual_revision uuid;
  work_platform uuid;
  is_active boolean;
begin
  if account_id is null or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then
    raise exception 'Sessão não autorizada' using errcode='42501';
  end if;
  if jsonb_typeof(p_earnings) is distinct from 'array' or jsonb_array_length(p_earnings) not between 1 and 100 then
    raise exception 'Informe de 1 a 100 ganhos por dia' using errcode='22023';
  end if;
  if (select count(distinct platform_id) from jsonb_to_recordset(p_earnings) as items(platform_id uuid))
    <> jsonb_array_length(p_earnings) then
    raise exception 'Informe uma única vez o ganho de cada plataforma' using errcode='22023';
  end if;
  if p_day_id is not null then
    select id, revision into target_day, actual_revision
      from public.delivery_days where owner_id = account_id and id = p_day_id for update;
    if not found then raise exception 'Registro não encontrado' using errcode='P0002'; end if;
    if p_revision is distinct from actual_revision then
      raise exception 'Registro alterado por outra sessão' using errcode='40001';
    end if;
  end if;
  for work_platform in select platform_id from jsonb_to_recordset(p_earnings) as items(platform_id uuid) order by platform_id loop
    select active into is_active
      from public.delivery_platforms where owner_id = account_id and id = work_platform for share;
    if not found or (not is_active and not exists (
      select 1 from public.delivery_earnings
      where owner_id = account_id and day_id = target_day and platform_id = work_platform
    )) then
      raise exception 'Plataforma inválida ou arquivada' using errcode='22023';
    end if;
  end loop;
  if target_day is null then
    insert into public.delivery_days (owner_id, work_date, distance_km, efficiency_km_l, fuel_price)
      values (account_id, p_work_date, p_distance_km, p_efficiency_km_l, p_fuel_price)
      returning id into target_day;
  else
    update public.delivery_days set work_date = p_work_date, distance_km = p_distance_km,
      efficiency_km_l = p_efficiency_km_l, fuel_price = p_fuel_price, revision = gen_random_uuid()
      where owner_id = account_id and id = target_day;
  end if;
  delete from public.delivery_earnings old
    where old.owner_id = account_id and old.day_id = target_day and not exists (
      select 1 from jsonb_to_recordset(p_earnings) as items(platform_id uuid)
      where items.platform_id = old.platform_id
    );
  insert into public.delivery_earnings as old (owner_id, day_id, platform_id, gross_amount)
    select account_id, target_day, platform_id, gross_amount
      from jsonb_to_recordset(p_earnings) as items(platform_id uuid, gross_amount numeric)
    on conflict (owner_id, day_id, platform_id) do update set gross_amount = excluded.gross_amount
      where old.gross_amount is distinct from excluded.gross_amount;
  return target_day;
end $$;
revoke all on function delivery_internal.save_day(uuid, uuid, date, numeric, numeric, numeric, jsonb) from public, anon, authenticated;
grant execute on function delivery_internal.save_day(uuid, uuid, date, numeric, numeric, numeric, jsonb) to authenticated;

create function public.save_delivery_day(
  p_day_id uuid, p_revision uuid, p_work_date date, p_distance_km numeric,
  p_efficiency_km_l numeric, p_fuel_price numeric, p_earnings jsonb
) returns uuid
language sql security invoker set search_path = pg_catalog as $$
  select delivery_internal.save_day(p_day_id, p_revision, p_work_date, p_distance_km, p_efficiency_km_l, p_fuel_price, p_earnings);
$$;
revoke all on function public.save_delivery_day(uuid, uuid, date, numeric, numeric, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.save_delivery_day(uuid, uuid, date, numeric, numeric, numeric, jsonb) to authenticated;
