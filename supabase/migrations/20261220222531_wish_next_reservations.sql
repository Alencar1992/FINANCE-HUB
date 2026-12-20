alter table public.wishes add column next_reserved numeric(14,2) not null default 0
  check (next_reserved >= 0 and next_reserved <= estimated_amount and (payment_method is null or next_reserved = 0));

create table public.wish_next_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  card_id uuid not null,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  action text not null check (action in ('reserved', 'released', 'purchased')),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (owner_id, card_id) references public.cards(owner_id, id) on delete cascade
);
create index wish_next_history_card on public.wish_next_history (owner_id, card_id, created_at desc);
alter table public.wish_next_history enable row level security;
revoke all on public.wish_next_history from public, anon, authenticated;
grant select on public.wish_next_history to authenticated;
create policy wish_next_history_owner on public.wish_next_history for select to authenticated
using (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'), 'false') = 'false');

create or replace function public.delivery_account_balance(p_card_id uuid)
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
    'used', used, 'reserved', reserved, 'available', delivery + manual - used - reserved, 'incomplete_days', incomplete_days, 'since', delivery_account_since)
  from account a cross join credits cross join additions cross join spending
  cross join lateral (select coalesce(sum(w.next_reserved), 0) as reserved from public.wishes w where w.owner_id = a.owner_id) holds;
$$;
revoke all on function public.delivery_account_balance(uuid) from public, anon;
grant execute on function public.delivery_account_balance(uuid) to authenticated;

create function wish_internal.set_next_hold(p_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
  owner uuid := auth.uid();
  item public.wishes%rowtype;
  account uuid;
  available numeric;
  difference numeric;
begin
  if owner is null or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then raise insufficient_privilege; end if;
  if p_amount is null or not (p_amount between 0 and 999999999999.99) or round(p_amount, 2) <> p_amount then
    raise check_violation using message = 'Informe um valor válido para reservar.';
  end if;
  select * into item from public.wishes where id = p_id and owner_id = owner and payment_method is null for update;
  if not found then raise check_violation using message = 'Desejo em aberto não encontrado.'; end if;
  if p_amount > item.estimated_amount then raise check_violation using message = 'A reserva não pode superar o preço do desejo.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text || ':next-hold', 0));
  select id into account from public.cards where owner_id = owner and delivery_account_since is not null and (active or p_amount = 0);
  if not found then raise check_violation using message = 'Conta Next indisponível.'; end if;
  difference := p_amount - item.next_reserved;
  if difference = 0 then return; end if;
  available := (public.delivery_account_balance(account)->>'available')::numeric;
  if difference > 0 and (available is null or difference > available) then
    raise check_violation using message = 'O saldo disponível na Next é insuficiente para essa reserva.';
  end if;
  update public.wishes set next_reserved = p_amount where id = item.id and owner_id = owner;
  insert into public.wish_next_history(owner_id, card_id, description, amount, action)
  values (owner, account, item.description, abs(difference), case when difference > 0 then 'reserved' else 'released' end);
end;
$$;
revoke all on function wish_internal.set_next_hold(uuid,numeric) from public, anon;
grant execute on function wish_internal.set_next_hold(uuid,numeric) to authenticated;

create function public.set_wish_next_hold(p_id uuid, p_amount numeric)
returns void language sql security invoker set search_path = pg_catalog as $$
  select wish_internal.set_next_hold(p_id,p_amount);
$$;
revoke all on function public.set_wish_next_hold(uuid,numeric) from public, anon;
grant execute on function public.set_wish_next_hold(uuid,numeric) to authenticated;

create function private.guard_next_reserved_balance()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare
  snapshot jsonb;
  increase numeric;
begin
  if new.debit_card_id is null or new.status <> 'paid' then return new; end if;
  if not exists (select 1 from public.cards where id = new.debit_card_id and owner_id = new.owner_id
    and delivery_account_since is not null) then return new; end if;
  increase := new.amount;
  if tg_op = 'UPDATE' and old.status = 'paid' and old.debit_card_id = new.debit_card_id then
    increase := increase - old.amount;
  end if;
  if increase <= 0 then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text || ':next-hold', 0));
  snapshot := public.delivery_account_balance(new.debit_card_id);
  if (snapshot->>'reserved')::numeric > 0 and increase > (snapshot->>'available')::numeric then
    raise check_violation using message = 'Esse valor está reservado para desejos na conta Next.';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_next_reserved_balance() from public, anon, authenticated;
create trigger guard_next_reserved_balance before insert or update of amount,status,debit_card_id on public.transactions
for each row execute function private.guard_next_reserved_balance();


create or replace function wish_internal.record_purchase(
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
  next_account uuid;
  applied numeric;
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

  if item.next_reserved > 0 or p_source = 'deliveries' then
    perform pg_advisory_xact_lock(hashtextextended(owner::text || ':next-hold', 0));
    select id into next_account from public.cards where owner_id = owner and delivery_account_since is not null;
    if p_source = 'deliveries' then
      available := (public.delivery_account_balance(p_card_id)->>'available')::numeric + item.next_reserved;
      if available is null or p_amount > available then
        raise check_violation using message = 'O saldo disponível e o reservado para este desejo não cobrem a compra.';
      end if;
    end if;
    if item.next_reserved > 0 then
      applied := case when p_source = 'deliveries' then least(p_amount, item.next_reserved) else 0 end;
      update public.wishes set next_reserved = 0 where id = item.id and owner_id = owner;
      if applied > 0 then
        insert into public.wish_next_history(owner_id, card_id, description, amount, action)
        values (owner, next_account, item.description, applied, 'purchased');
      end if;
      if item.next_reserved > applied then
        insert into public.wish_next_history(owner_id, card_id, description, amount, action)
        values (owner, next_account, item.description, item.next_reserved - applied, 'released');
      end if;
    end if;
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
