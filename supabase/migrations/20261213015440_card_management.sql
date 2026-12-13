alter table public.cards
  add column card_type text not null default 'credit',
  add column expiry_month date,
  add constraint cards_valid_type check (card_type in ('credit','debit','both')),
  add constraint cards_debit_without_billing check (
    card_type <> 'debit' or (credit_limit = 0 and closing_day is null and due_day is null)
  ),
  add constraint cards_expiry_first_of_month check (
    expiry_month is null or (isfinite(expiry_month) and extract(day from expiry_month) = 1)
  );

-- NO ACTION protects purchase history without interfering with the owner's deletion cascade.
alter table public.card_purchases
  drop constraint card_purchases_card_id_fkey,
  add constraint card_purchases_card_id_fkey foreign key (card_id) references public.cards(id);

alter table public.transactions
  add column debit_card_id uuid references public.cards(id),
  add constraint transactions_card_debit_is_single_expense check (
    debit_card_id is null or (transaction_type = 'expense' and status in ('paid','cancelled')
      and amount > 0 and total_amount = amount and installment_amount = amount
      and not is_installment and installment_count = 1 and installment_number = 1
      and not is_recurring and not recurrence_active)
  );
create index transactions_debit_card_idx on public.transactions(debit_card_id) where debit_card_id is not null;

-- Share the card-row lock with purchases; archival and removal take conflicting locks.
create function private.guard_card_entry()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  target_card uuid;
  allowed_types text[];
begin
  if tg_table_name = 'card_purchases' then
    if tg_op = 'UPDATE' then
      if new.card_id is distinct from old.card_id or new.owner_id is distinct from old.owner_id then
        raise check_violation using message = 'O vínculo da compra com o cartão não pode ser trocado.';
      end if;
      return new;
    end if;
    target_card := new.card_id;
    allowed_types := array['credit','both'];
  else
    if tg_op = 'UPDATE' and old.debit_card_id is not null then
      if new.debit_card_id is distinct from old.debit_card_id or new.owner_id is distinct from old.owner_id then
        raise check_violation using message = 'O vínculo do débito com o cartão não pode ser trocado.';
      end if;
      return new;
    end if;
    target_card := new.debit_card_id;
    if target_card is null then return new; end if;
    allowed_types := array['debit','both'];
  end if;

  perform 1 from public.cards where id = target_card and owner_id = new.owner_id
    and active and card_type = any(allowed_types) for share;
  if not found then
    raise check_violation using message = 'Este cartão não está disponível para esta modalidade.';
  end if;
  return new;
end $$;
revoke all on function private.guard_card_entry() from public, anon, authenticated;

create trigger guard_card_credit_entry before insert or update of owner_id, card_id on public.card_purchases
  for each row execute function private.guard_card_entry();
create trigger guard_card_debit_entry before insert or update of owner_id, debit_card_id on public.transactions
  for each row execute function private.guard_card_entry();

create function public.delete_unused_card(p_card_id uuid, p_include_cancelled boolean default false)
returns text language plpgsql security invoker set search_path = pg_catalog, public as $$
declare current_owner uuid := auth.uid();
begin
  perform 1 from public.cards where id = p_card_id and owner_id = current_owner for update;
  if not found then return 'not_found'; end if;

  if exists (select 1 from public.transactions where debit_card_id = p_card_id) then return 'history_protected'; end if;

  perform 1 from public.card_purchases where card_id = p_card_id for update;
  if found then
    if exists (select 1 from public.card_purchases where card_id = p_card_id
      and (status <> 'cancelled' or paid_installments <> 0 or paid_at is not null)) then
      return 'history_protected';
    end if;
    if p_include_cancelled is not true then return 'confirmation_required'; end if;
    delete from public.card_purchases where card_id = p_card_id and owner_id = current_owner;
  end if;

  delete from public.cards where id = p_card_id and owner_id = current_owner;
  return 'deleted';
exception when foreign_key_violation then
  return 'history_protected';
end $$;
revoke all on function public.delete_unused_card(uuid, boolean) from public, anon;
grant execute on function public.delete_unused_card(uuid, boolean) to authenticated;

create function public.register_card_debit(p_card_id uuid, p_transaction_id uuid, p_name text, p_amount numeric, p_date date)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  current_owner uuid := auth.uid();
  saved_id uuid;
begin
  if current_owner is null or p_transaction_id is null or coalesce(length(btrim(p_name)), 0) not between 1 and 160
     or p_amount is null or not (p_amount > 0 and p_amount <= 999999999999.99)
     or round(p_amount, 2) <> p_amount or p_date is null or not isfinite(p_date) then
    raise check_violation using message = 'Informe uma descrição, data e valor de débito válidos.';
  end if;

  select id into saved_id from public.transactions where id = p_transaction_id
    and owner_id = current_owner and debit_card_id = p_card_id
    and name = btrim(p_name) and amount = p_amount and transaction_date = p_date and status = 'paid';
  if found then return saved_id; end if;

  insert into public.transactions(id, owner_id, debit_card_id, name, category, amount, total_amount,
    installment_amount, transaction_type, status, transaction_date, payment_method)
  values (p_transaction_id, current_owner, p_card_id, btrim(p_name), 'Cartão de débito', p_amount, p_amount,
    p_amount, 'expense', 'paid', p_date, 'Débito')
  on conflict (id) do nothing returning id into saved_id;

  if saved_id is null then
    select id into saved_id from public.transactions where id = p_transaction_id
      and owner_id = current_owner and debit_card_id = p_card_id
      and name = btrim(p_name) and amount = p_amount and transaction_date = p_date and status = 'paid';
  end if;
  if saved_id is null then raise check_violation using message = 'Compra já registrada com outro vínculo.'; end if;
  return saved_id;
end $$;
revoke all on function public.register_card_debit(uuid, uuid, text, numeric, date) from public, anon;
grant execute on function public.register_card_debit(uuid, uuid, text, numeric, date) to authenticated;
