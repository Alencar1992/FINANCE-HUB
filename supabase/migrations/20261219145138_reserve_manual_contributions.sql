create table public.reserve_contributions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  source text not null,
  transaction_id uuid references public.transactions(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (owner_id, request_id),
  constraint reserve_contribution_source check (
    (source = 'cash' and transaction_id is not null) or
    (source = 'external' and transaction_id is null)
  )
);
create unique index reserve_contributions_transaction_idx
  on public.reserve_contributions(transaction_id) where transaction_id is not null;

alter table public.reserve_contributions enable row level security;
revoke all on public.reserve_contributions from public, anon, authenticated;
grant select on public.reserve_contributions to authenticated;
create policy reserve_contributions_read_owner on public.reserve_contributions
  for select to authenticated using (
    owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false'
  );

-- A saída e o aporte são um par. Não podem ser editados ou apagados isoladamente.
create function private.guard_reserve_cash()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
begin
  if current_user = 'authenticated' and exists (
    select 1 from public.reserve_contributions r where r.transaction_id = old.id
  ) then
    raise exception 'reserve transfer must not be changed from movements' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.guard_reserve_cash() from public, anon, authenticated;
create trigger reserve_cash_guard before update or delete on public.transactions
  for each row execute function private.guard_reserve_cash();

create trigger finance_audit_immutable after insert on public.reserve_contributions
  for each row execute function private.write_finance_audit();

create schema reserve_internal;
revoke all on schema reserve_internal from public, anon, authenticated;
grant usage on schema reserve_internal to authenticated;

create function reserve_internal.add_contribution(p_request_id uuid, p_amount numeric, p_source text)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
  account_id uuid := auth.uid();
  registered public.reserve_contributions%rowtype;
  cash_id uuid;
  contribution_id uuid;
begin
  if account_id is null or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_request_id is null or p_amount is null or not (p_amount > 0 and p_amount < 1e12)
     or p_amount <> round(p_amount,2) or p_source is null or p_source not in ('cash','external') then
    raise exception 'invalid contribution' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(account_id::text || ':' || p_request_id::text, 0));
  select * into registered from public.reserve_contributions
   where owner_id = account_id and request_id = p_request_id;
  if found then
    if registered.amount <> p_amount or registered.source <> p_source then
      raise exception 'request already used for another contribution' using errcode = '22023';
    end if;
    return registered.id;
  end if;

  if p_source = 'cash' then
    insert into public.transactions (owner_id, name, category, amount, total_amount, installment_amount,
      transaction_type, status, transaction_date, is_installment, installment_count, installment_number, notes)
    values (account_id, 'Aporte avulso · Reserva Alencar', 'Investimentos', p_amount, p_amount, p_amount,
      'expense', 'paid', (now() at time zone 'America/Sao_Paulo')::date, false, 1, 1,
      'Saída vinculada a um aporte da Reserva Alencar.')
    returning id into cash_id;
  end if;
  insert into public.reserve_contributions (owner_id, request_id, amount, source, transaction_id)
  values (account_id, p_request_id, p_amount, p_source, cash_id)
  returning id into contribution_id;
  return contribution_id;
end;
$$;
revoke all on function reserve_internal.add_contribution(uuid,numeric,text) from public, anon, authenticated;
grant execute on function reserve_internal.add_contribution(uuid,numeric,text) to authenticated;

create function public.add_reserve_contribution(p_request_id uuid, p_amount numeric, p_source text)
returns uuid language sql security invoker set search_path = pg_catalog as $$
  select reserve_internal.add_contribution(p_request_id,p_amount,p_source);
$$;
revoke all on function public.add_reserve_contribution(uuid,numeric,text) from public, anon, authenticated;
grant execute on function public.add_reserve_contribution(uuid,numeric,text) to authenticated;

-- Preserva os aportes e a ligação com suas saídas no mesmo snapshot semanal.
create or replace function private.create_weekly_finance_backups() returns void language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare o public.owners%rowtype; payload jsonb;
begin
 for o in select * from public.owners loop
  payload=jsonb_build_object(
    'owner',to_jsonb(o),
    'transactions',coalesce((select jsonb_agg(to_jsonb(x)) from public.transactions x where x.owner_id=o.id),'[]'::jsonb),
    'obligations',coalesce((select jsonb_agg(to_jsonb(x)) from public.obligations x where x.owner_id=o.id),'[]'::jsonb),
    'cards',coalesce((select jsonb_agg(to_jsonb(x)) from public.cards x where x.owner_id=o.id),'[]'::jsonb),
    'card_purchases',coalesce((select jsonb_agg(to_jsonb(x)) from public.card_purchases x where x.owner_id=o.id),'[]'::jsonb),
    'subscriptions',coalesce((select jsonb_agg(to_jsonb(x)) from public.subscriptions x where x.owner_id=o.id),'[]'::jsonb),
    'subscription_charges',coalesce((select jsonb_agg(to_jsonb(x)) from public.subscription_charges x where x.owner_id=o.id),'[]'::jsonb),
    'investments',coalesce((select jsonb_agg(to_jsonb(x)) from public.investments x where x.owner_id=o.id),'[]'::jsonb),
    'investment_snapshots',coalesce((select jsonb_agg(to_jsonb(x)) from public.investment_snapshots x where x.owner_id=o.id),'[]'::jsonb),
    'salary_settings',coalesce((select jsonb_agg(to_jsonb(x)) from public.salary_settings x where x.owner_id=o.id),'[]'::jsonb),
    'salary_events',coalesce((select jsonb_agg(to_jsonb(x)) from public.salary_events x where x.owner_id=o.id),'[]'::jsonb),
    'custom_modules',coalesce((select jsonb_agg(to_jsonb(x)) from public.custom_modules x where x.owner_id=o.id),'[]'::jsonb),
    'custom_module_entries',coalesce((select jsonb_agg(to_jsonb(x)) from public.custom_module_entries x where x.owner_id=o.id),'[]'::jsonb),
    'reserve_contributions',coalesce((select jsonb_agg(to_jsonb(x)) from public.reserve_contributions x where x.owner_id=o.id),'[]'::jsonb)
  );
  insert into public.finance_backups(owner_id,backup_date,snapshot,checksum) values(o.id,current_date,payload,md5(payload::text)) on conflict(owner_id,backup_date) do update set snapshot=excluded.snapshot,checksum=excluded.checksum,created_at=now();
 end loop;
end $$;
revoke all on function private.create_weekly_finance_backups() from public,anon,authenticated;
