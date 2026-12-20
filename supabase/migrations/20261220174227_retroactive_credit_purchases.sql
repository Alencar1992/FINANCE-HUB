alter table public.card_purchases
  add column retroactive_history jsonb,
  add column invoice_due_day_anchor smallint check (invoice_due_day_anchor between 1 and 31);

create or replace function public.register_credit_movement(p_id uuid, p_details jsonb)
returns uuid language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  owner uuid := auth.uid();
  local_today date := (now() at time zone 'America/Sao_Paulo')::date;
  purchase_day date := (p_details->>'date')::date;
  purchase_name text := btrim(p_details->>'name');
  purchase_category text := btrim(p_details->>'category');
  purchase_notes text := nullif(btrim(p_details->>'notes'), '');
  price numeric(14,2) := (p_details->>'total')::numeric;
  installments integer := (p_details->>'installments')::integer;
  recurring boolean := coalesce((p_details->>'recurring')::boolean, false);
  shared boolean := coalesce((p_details->>'shared')::boolean, false);
  payment_day integer := coalesce((p_details->>'payment_day')::integer, 31);
  members jsonb := coalesce(p_details->'participants', '[]'::jsonb);
  cycle_month date := date_trunc('month', purchase_day::timestamp)::date;
  share_due date;
  retroactive_history jsonb := nullif(p_details->'retroactive_history', 'null'::jsonb);
  paid_history text := retroactive_history->>'mode';
  initial_paid integer := 0;
  first_due date;
  invoice_month date;
  card public.cards%rowtype;
  person public.debt_people%rowtype;
  previous public.card_purchases%rowtype;
begin
  if owner is null or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then
    raise insufficient_privilege;
  end if;
  if p_id is null or purchase_day is null or purchase_day > local_today
    or coalesce(length(purchase_name), 0) not between 1 and 160
    or coalesce(length(purchase_category), 0) not between 1 and 100
    or price is null or price <= 0 or installments is null or installments not between 1 and 120
    or price * 100 < installments or (recurring and installments <> 1)
    or (shared and not recurring) or payment_day not between 1 and 31
    or (recurring and cycle_month <> date_trunc('month', local_today::timestamp)::date) then
    raise check_violation using message = 'Confira os dados da compra.';
  end if;
  if retroactive_history is not null then
    if recurring or purchase_day >= local_today or jsonb_typeof(retroactive_history) <> 'object'
      or coalesce(paid_history, '') not in ('previous-months', 'none', 'custom') then
      raise check_violation using message = 'Informe uma data anterior a hoje e confira o histórico de parcelas.';
    end if;
    if paid_history = 'custom' then
      if coalesce(retroactive_history->>'paid_installments', '') !~ '^[0-9]{1,3}$' then
        raise check_violation using message = 'Informe quantas parcelas já foram pagas.';
      end if;
      initial_paid := (retroactive_history->>'paid_installments')::integer;
      if initial_paid > installments then
        raise check_violation using message = 'O total pago não pode ultrapassar a quantidade de parcelas.';
      end if;
    end if;
    retroactive_history := jsonb_build_object('mode', paid_history,
      'paid_installments', case when paid_history = 'custom' then initial_paid end);
  end if;
  if jsonb_typeof(members) <> 'array' then raise check_violation; end if;
  if shared then
    if jsonb_array_length(members) not between 1 and 30
      or exists (
        select 1 from jsonb_array_elements(members) member
        where coalesce(length(btrim(member->>'name')), 0) not between 1 and 100
          or coalesce(member->>'phone','') !~ '^[1-9][0-9]{9,14}$'
          or coalesce((member->>'amount')::numeric, 0) <= 0
          or round((member->>'amount')::numeric, 2) <> (member->>'amount')::numeric
      )
      or (select count(distinct lower(btrim(member->>'name'))) from jsonb_array_elements(members) member) <> jsonb_array_length(members)
      or (select sum((member->>'amount')::numeric) from jsonb_array_elements(members) member) > price then
      raise check_violation using message = 'Confira os participantes e valores da divisão.';
    end if;
    select jsonb_agg(
      jsonb_build_object('name', btrim(member->>'name'), 'phone', member->>'phone', 'amount', (member->>'amount')::numeric)
    ) into members from jsonb_array_elements(members) member;
  else
    members := '[]'::jsonb;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select * into previous from public.card_purchases where id = p_id and owner_id = owner;
  if found then
    if previous.card_id = (p_details->>'card_id')::uuid and previous.description = purchase_name
      and previous.category = purchase_category and previous.total_amount = price
      and previous.installment_count = installments and previous.purchase_date = purchase_day
      and previous.responsible_id = (p_details->>'responsible_id')::uuid
      and previous.notes is not distinct from purchase_notes
      and previous.retroactive_history is not distinct from retroactive_history
      and ((not recurring and previous.subscription_id is null) or (recurring and exists (
        select 1 from public.subscriptions s where s.owner_id = owner and s.id = previous.subscription_id
          and s.is_shared = shared and s.due_day = payment_day and s.participants = members
      ))) then return p_id; end if;
    raise unique_violation using message = 'Esta tentativa já foi registrada com outros dados.';
  end if;

  select * into card from public.cards where id = (p_details->>'card_id')::uuid
    and owner_id = owner and active and card_type in ('credit', 'both')
    and closing_day is not null and due_day is not null for share;
  if not found then raise check_violation using message = 'Selecione um cartão de crédito ativo com fatura configurada.'; end if;
  select * into person from public.debt_people where id = (p_details->>'responsible_id')::uuid and owner_id = owner and active;
  if not found then raise check_violation using message = 'Selecione um responsável ativo.'; end if;

  first_due := public.credit_invoice_due(purchase_day, card.closing_day, card.due_day);
  if retroactive_history is not null then
    if paid_history = 'previous-months' then
      initial_paid := least(installments, greatest(0,
        (extract(year from local_today)::integer - extract(year from first_due)::integer) * 12
        + extract(month from local_today)::integer - extract(month from first_due)::integer));
    end if;
    invoice_month := (date_trunc('month', first_due::timestamp)
      + make_interval(months => least(initial_paid, installments - 1)))::date;
    first_due := invoice_month + (least(card.due_day,
      extract(day from (invoice_month + interval '1 month - 1 day')))::integer - 1);
  end if;

  if recurring then
    perform pg_advisory_xact_lock(hashtextextended(owner::text || lower(purchase_name), 1));
    if exists (
      select 1 from public.subscriptions s where s.owner_id = owner
        and lower(btrim(s.name)) = lower(purchase_name) and (s.active or exists (
          select 1 from public.subscription_charges sc where sc.owner_id = owner and sc.subscription_id = s.id
            and sc.reference_month = cycle_month and sc.status <> 'cancelled'
        ))
    ) then
      raise check_violation using message = 'Já existe uma assinatura com esse nome ativa ou com cobrança neste mês. Confira a aba Assinaturas.';
    end if;
    insert into public.subscriptions (id, owner_id, name, amount, due_day, is_shared, participants,
      card_id, card_start_date, card_responsible_id, category)
    values (p_id, owner, purchase_name, price, payment_day, shared, members, card.id, purchase_day, person.id, purchase_category);

    share_due := cycle_month + (least(payment_day, extract(day from (cycle_month + interval '1 month - 1 day')))::integer - 1);
    insert into public.subscription_charges (owner_id, subscription_id, participant_name, phone, amount, reference_month, due_date, status)
    select owner, p_id, member->>'name', member->>'phone', (member->>'amount')::numeric, cycle_month, share_due,
      case when share_due < local_today then 'overdue' else 'pending' end
    from jsonb_array_elements(members) member;
  end if;

  insert into public.card_purchases (id, owner_id, card_id, description, purchased_by, responsible_id, total_amount,
    installment_count, installment_amount, first_due_date, purchase_date, category, notes, subscription_id,
    subscription_month, paid_installments, status, retroactive_history, invoice_due_day_anchor)
  values (p_id, owner, card.id, purchase_name, person.name, person.id, price, installments, round(price / installments, 2),
    first_due, purchase_day, purchase_category, purchase_notes,
    case when recurring then p_id end, case when recurring then cycle_month end,
    initial_paid, case when initial_paid = installments then 'paid' else 'open' end,
    retroactive_history, case when retroactive_history is not null then card.due_day end);
  return p_id;
end;
$$;
revoke all on function public.register_credit_movement(uuid, jsonb) from public, anon;
grant execute on function public.register_credit_movement(uuid, jsonb) to authenticated;

create or replace function public.pay_card_purchases(
  p_card_id uuid,
  p_purchase_ids uuid[] default null,
  p_pay_all boolean default false
) returns integer
language plpgsql
security invoker
set search_path=public
as $$
declare affected integer;
begin
  if p_pay_all then
    update public.card_purchases
    set paid_installments=installment_count,
        status='paid',
        paid_at=now(),
        updated_at=now()
    where owner_id=(select auth.uid()) and card_id=p_card_id and status='open';
  else
    update public.card_purchases
    set paid_installments=least(paid_installments+1,installment_count),
        status=case when paid_installments+1>=installment_count then 'paid' else 'open' end,
        paid_at=case when paid_installments+1>=installment_count then now() else paid_at end,
        first_due_date=case
          when paid_installments+1>=installment_count then first_due_date
          when invoice_due_day_anchor is null then (first_due_date+interval '1 month')::date
          else (date_trunc('month', first_due_date::timestamp) + interval '1 month')::date
            + (least(invoice_due_day_anchor, extract(day from
              (date_trunc('month', first_due_date::timestamp) + interval '2 months - 1 day')))::integer - 1)
        end,
        updated_at=now()
    where owner_id=(select auth.uid()) and card_id=p_card_id and status='open' and id=any(p_purchase_ids);
  end if;
  get diagnostics affected=row_count;
  return affected;
end $$;
grant execute on function public.pay_card_purchases(uuid,uuid[],boolean) to authenticated;
