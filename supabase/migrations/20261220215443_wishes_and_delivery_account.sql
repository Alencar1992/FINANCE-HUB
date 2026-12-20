alter table public.cards
  add column delivery_account_since timestamptz,
  add constraint delivery_account_debit_only check (delivery_account_since is null or card_type = 'debit');
create unique index cards_one_delivery_account on public.cards(owner_id) where delivery_account_since is not null;

-- The initial balance is separate. Rows already recorded when this account is activated are not credited again.
alter table public.delivery_days add column recorded_at timestamptz;
alter table public.delivery_days alter column recorded_at set default clock_timestamp();

insert into public.cards (owner_id, bank, name, card_type, color, delivery_account_since)
select id, 'Next', 'Next - ENTREGAS', 'debit', '#16a34a', clock_timestamp()
from public.owners where id = 'e86425f4-6be3-48d0-9dcd-92b3abe1b634'
on conflict (owner_id) where delivery_account_since is not null do nothing;

create table public.delivery_account_additions (
  id uuid primary key,
  owner_id uuid not null,
  card_id uuid not null,
  amount numeric(14,2) not null check (amount > 0),
  description text not null check (length(btrim(description)) between 1 and 160),
  created_at timestamptz not null default now(),
  foreign key (owner_id, card_id) references public.cards(owner_id, id) on delete cascade
);
create index delivery_account_additions_card_idx on public.delivery_account_additions(owner_id, card_id);
alter table public.delivery_account_additions enable row level security;
revoke all on public.delivery_account_additions from public, anon, authenticated;
grant select, insert (id, owner_id, card_id, amount, description) on public.delivery_account_additions to authenticated;
create policy delivery_additions_owned on public.delivery_account_additions for all to authenticated
using (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false')
with check (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false' and exists (
  select 1 from public.cards c where c.id = card_id and c.owner_id = (select auth.uid())
    and c.active and c.delivery_account_since is not null
));
create trigger finance_audit_immutable after insert on public.delivery_account_additions
  for each row execute function private.write_finance_audit();

create function public.delivery_account_balance(p_card_id uuid)
returns jsonb language sql stable security invoker set search_path = pg_catalog, public as $$
  with account as (
    select id, owner_id, delivery_account_since from public.cards
    where id = p_card_id and owner_id = (select auth.uid()) and delivery_account_since is not null
      and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false'
  ), day_amounts as (
    select d.id,
      case when d.efficiency_km_l is not null and d.fuel_price is not null
        then sum(e.gross_amount) - round((d.distance_km / d.efficiency_km_l) * d.fuel_price, 2)
      end as net
    from account a join public.delivery_days d on d.owner_id = a.owner_id and d.recorded_at >= a.delivery_account_since
    join public.delivery_earnings e on e.day_id = d.id and e.owner_id = d.owner_id
    group by d.id
  ), credits as (
    select coalesce(sum(net), 0) as delivery, count(*) filter (where net is null) as incomplete_days from day_amounts
  ), additions as (
    select coalesce(sum(m.amount), 0) as manual from account a
    join public.delivery_account_additions m on m.owner_id = a.owner_id and m.card_id = a.id
  ), spending as (
    select coalesce(sum(t.amount), 0) as used from account a
    join public.transactions t on t.owner_id = a.owner_id and t.debit_card_id = a.id
      and t.status = 'paid'
  )
  select jsonb_build_object('balance', delivery + manual - used, 'delivery', delivery, 'manual', manual,
    'used', used, 'incomplete_days', incomplete_days, 'since', delivery_account_since)
  from account cross join credits cross join additions cross join spending;
$$;
revoke all on function public.delivery_account_balance(uuid) from public, anon;
grant execute on function public.delivery_account_balance(uuid) to authenticated;

create table public.wishes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on delete cascade,
  description text not null check (length(btrim(description)) between 1 and 160),
  estimated_amount numeric(14,2) not null check (estimated_amount > 0),
  target_date date check (target_date is null or isfinite(target_date)),
  created_at timestamptz not null default now(),
  purchase_date date,
  purchase_amount numeric(14,2) check (purchase_amount > 0),
  payment_method text check (payment_method in ('credit','debit','pix')),
  funding_source text check (funding_source in ('cash','reserve','deliveries')),
  purchase_card_id uuid references public.cards(id) on delete set null,
  installments integer check (installments between 1 and 120),
  transaction_id uuid references public.transactions(id) on delete set null,
  credit_purchase_id uuid references public.card_purchases(id) on delete set null,
  reserve_repayment_id uuid references public.reserve_contributions(id) on delete set null
);
create index wishes_owner_idx on public.wishes(owner_id, id);
alter table public.wishes enable row level security;
revoke all on public.wishes from public, anon, authenticated;
grant select, insert (id,owner_id,description,estimated_amount,target_date),
  update (description,estimated_amount,target_date) on public.wishes to authenticated;
create policy wishes_read_owner on public.wishes for select to authenticated
using (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false');
create policy wishes_create_owner on public.wishes for insert to authenticated
with check (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false');
create policy wishes_edit_open on public.wishes for update to authenticated
using (payment_method is null and owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false')
with check (payment_method is null and owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false');
create trigger finance_audit_immutable after insert or update on public.wishes
  for each row execute function private.write_finance_audit();

create schema wish_internal;
revoke all on schema wish_internal from public, anon, authenticated;
grant usage on schema wish_internal to authenticated;

create function wish_internal.record_purchase(
  p_id uuid, p_method text, p_source text, p_card_id uuid, p_person_id uuid,
  p_date date, p_amount numeric, p_installments integer
) returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
  owner uuid := auth.uid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  item public.wishes%rowtype;
  linked_transaction uuid;
  credit_id uuid;
  available numeric;
begin
  if owner is null or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then raise insufficient_privilege; end if;
  if p_method is null or p_method not in ('credit','debit','pix') or p_date is null or not isfinite(p_date) or p_date > today
    or p_amount is null or p_amount <= 0 or p_amount >= 1e12 or round(p_amount,2) <> p_amount
    or p_installments is null or p_installments not between 1 and 120 or p_installments > p_amount * 100
    or (p_method = 'credit' and (p_card_id is null or p_source is not null))
    or (p_method <> 'credit' and (p_installments <> 1 or p_source is null or p_source not in ('cash','reserve','deliveries')
      or ((p_source = 'deliveries') is distinct from (p_card_id is not null)))) then
    raise check_violation using message = 'Confira a forma de pagamento, a origem, o valor e a data da compra.';
  end if;
  select * into item from public.wishes where id = p_id and owner_id = owner for update;
  if not found then raise exception 'Desejo não encontrado.' using errcode = 'P0002'; end if;
  if item.payment_method is not null then
    if item.payment_method = p_method and item.funding_source is not distinct from p_source
      and item.purchase_amount = p_amount and item.purchase_date = p_date
      and item.purchase_card_id is not distinct from p_card_id and item.installments = p_installments then return item.id; end if;
    raise check_violation using message = 'Este desejo já tem uma compra registrada.';
  end if;

  if p_method = 'credit' then
    credit_id := public.register_credit_movement(gen_random_uuid(), jsonb_build_object(
      'card_id', p_card_id, 'responsible_id', p_person_id, 'name', item.description,
      'date', p_date, 'category', 'Desejos', 'total', p_amount, 'installments', p_installments));
  elsif p_source = 'reserve' then
    -- Serializa compras da mesma reserva. A despesa já saiu do caixa quando a reserva foi abastecida.
    perform pg_advisory_xact_lock(hashtextextended(owner::text || ':wish_reserve', 0));
    select
      coalesce((select sum(i.current_amount) from public.investments i
        where i.owner_id = owner and i.active and lower(btrim(i.name)) = 'reserva de poupança'), 0)
      + coalesce((select sum(r.amount) from public.reserve_contributions r where r.owner_id = owner), 0)
      - coalesce((select sum(w.purchase_amount) from public.wishes w where w.owner_id = owner and w.funding_source = 'reserve'), 0)
    into available;
    if p_amount > available then raise check_violation using message = 'O valor supera o saldo da reserva.'; end if;
  elsif p_source = 'deliveries' then
    perform 1 from public.cards c where c.id = p_card_id and c.owner_id = owner
      and c.active and c.card_type = 'debit' and c.delivery_account_since is not null for share;
    if not found then raise check_violation using message = 'A conta de entregas não está disponível.'; end if;
    linked_transaction := public.register_card_debit(p_card_id, gen_random_uuid(), item.description, p_amount, p_date);
    if p_method = 'pix' then update public.transactions t set payment_method = 'Pix' where t.id = linked_transaction and t.owner_id = owner; end if;
  else
    insert into public.transactions (owner_id,name,category,amount,total_amount,installment_amount,transaction_type,status,transaction_date,payment_method)
    values (owner,item.description,'Desejos',p_amount,p_amount,p_amount,'expense','paid',p_date,
      case when p_method = 'pix' then 'Pix' else 'Débito' end) returning id into linked_transaction;
  end if;
  update public.wishes w set purchase_amount = p_amount, purchase_date = p_date, payment_method = p_method,
    funding_source = p_source, purchase_card_id = p_card_id, installments = p_installments,
    transaction_id = linked_transaction, credit_purchase_id = credit_id
  where w.id = item.id and w.owner_id = owner;
  return item.id;
end;
$$;
revoke all on function wish_internal.record_purchase(uuid,text,text,uuid,uuid,date,numeric,integer) from public, anon;
grant execute on function wish_internal.record_purchase(uuid,text,text,uuid,uuid,date,numeric,integer) to authenticated;

create function public.record_wish_purchase(
  p_id uuid, p_method text, p_source text, p_card_id uuid, p_person_id uuid,
  p_date date, p_amount numeric, p_installments integer
) returns uuid language sql security invoker set search_path = pg_catalog as $$
  select wish_internal.record_purchase(p_id,p_method,p_source,p_card_id,p_person_id,p_date,p_amount,p_installments);
$$;
revoke all on function public.record_wish_purchase(uuid,text,text,uuid,uuid,date,numeric,integer) from public, anon;
grant execute on function public.record_wish_purchase(uuid,text,text,uuid,uuid,date,numeric,integer) to authenticated;

create function wish_internal.repay_reserve(p_id uuid, p_source text)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
  owner uuid := auth.uid();
  item public.wishes%rowtype;
  repayment uuid;
begin
  if owner is null or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then raise insufficient_privilege; end if;
  if p_source is null or p_source not in ('cash','external') then raise check_violation using message = 'Informe a origem da reposição.'; end if;
  select * into item from public.wishes where id = p_id and owner_id = owner and funding_source = 'reserve' for update;
  if not found then raise exception 'Reposição não encontrada.' using errcode='P0002'; end if;
  if item.reserve_repayment_id is not null then return item.reserve_repayment_id; end if;
  repayment := public.add_reserve_contribution(gen_random_uuid(), item.purchase_amount, p_source);
  update public.wishes w set reserve_repayment_id = repayment where w.id = item.id and w.owner_id = owner;
  return repayment;
end;
$$;
revoke all on function wish_internal.repay_reserve(uuid,text) from public, anon;
grant execute on function wish_internal.repay_reserve(uuid,text) to authenticated;

create function public.repay_wish_reserve(p_id uuid, p_source text)
returns uuid language sql security invoker set search_path = pg_catalog as $$
  select wish_internal.repay_reserve(p_id,p_source);
$$;
revoke all on function public.repay_wish_reserve(uuid,text) from public, anon;
grant execute on function public.repay_wish_reserve(uuid,text) to authenticated;
