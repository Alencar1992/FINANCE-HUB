alter table public.cards add constraint cards_owner_id_unique unique (owner_id, id);
alter table public.subscriptions
  add column card_id uuid,
  add column card_start_date date,
  add column card_responsible_id uuid,
  add column category text,
  add constraint subscription_card_owner foreign key (owner_id, card_id)
    references public.cards(owner_id, id) deferrable initially deferred,
  add constraint subscription_card_responsible_owner foreign key (owner_id, card_responsible_id)
    references public.debt_people(owner_id, id),
  add constraint subscription_card_fields check (
    card_id is null or (card_start_date is not null and card_responsible_id is not null and due_day is not null)
  ),
  add constraint subscriptions_owner_id_unique unique (owner_id, id);
create index subscriptions_card_idx on public.subscriptions(owner_id, card_id) where card_id is not null;

alter table public.subscription_charges
  add constraint subscription_charge_owner foreign key (owner_id, subscription_id)
    references public.subscriptions(owner_id, id) on delete cascade;

alter table public.card_purchases
  add column category text,
  add column purchase_date date,
  add column notes text,
  add column subscription_id uuid,
  add column subscription_month date,
  add constraint credit_subscription_owner foreign key (owner_id, subscription_id)
    references public.subscriptions(owner_id, id) on delete set null (subscription_id),
  add constraint credit_subscription_cycle unique (subscription_id, subscription_month);

create function public.credit_invoice_due(purchase_date date, closing_day integer, due_day integer)
returns date language sql immutable strict security invoker set search_path = pg_catalog as $$
  with months as (
    select date_trunc('month', purchase_date::timestamp)::date as month_start
  ), closing_month as (
    select (month_start + case
      when extract(day from purchase_date) > least(closing_day, extract(day from (month_start + interval '1 month - 1 day')))
        then interval '1 month' else interval '0' end)::date as month_start
    from months
  ), invoice_month as (
    select (month_start + case when due_day <= closing_day then interval '1 month' else interval '0' end)::date as month_start
    from closing_month
  )
  select month_start + (least(due_day, extract(day from (month_start + interval '1 month - 1 day')))::integer - 1)
  from invoice_month;
$$;
revoke all on function public.credit_invoice_due(date, integer, integer) from public, anon;
grant execute on function public.credit_invoice_due(date, integer, integer) to authenticated;

create function public.register_credit_movement(p_id uuid, p_details jsonb)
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
    installment_count, installment_amount, first_due_date, purchase_date, category, notes, subscription_id, subscription_month)
  values (p_id, owner, card.id, purchase_name, person.name, person.id, price, installments, round(price / installments, 2),
    public.credit_invoice_due(purchase_day, card.closing_day, card.due_day), purchase_day, purchase_category, purchase_notes,
    case when recurring then p_id end, case when recurring then cycle_month end);
  return p_id;
end;
$$;
revoke all on function public.register_credit_movement(uuid, jsonb) from public, anon;
grant execute on function public.register_credit_movement(uuid, jsonb) to authenticated;

-- O cron existente continua gerando cobranças antigas e passa a lançar a compra mensal vinculada.
create or replace function private.run_streaming_automation()
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare
  local_today date := (now() at time zone 'America/Sao_Paulo')::date;
  cycle_month date := date_trunc('month', local_today::timestamp)::date;
  last_day integer := extract(day from (cycle_month + interval '1 month - 1 day'));
begin
  update public.subscription_charges set status = 'overdue', updated_at = now()
  where status = 'pending' and due_date < local_today;

  with cycles as (
    select s.*, c.closing_day, c.due_day as invoice_day, person.name as responsible_name,
      cycle_month + (least(last_day, extract(day from s.card_start_date))::integer - 1) as billing_date
    from public.subscriptions s
    join public.cards c on c.owner_id = s.owner_id and c.id = s.card_id
    join public.debt_people person on person.owner_id = s.owner_id and person.id = s.card_responsible_id
    where s.active and s.amount > 0 and s.card_start_date <= local_today
      and c.active and c.card_type in ('credit', 'both') and c.due_day is not null and c.closing_day is not null
    for share of s, c
  )
  insert into public.card_purchases (owner_id, card_id, description, purchased_by, responsible_id, total_amount,
    installment_count, installment_amount, first_due_date, purchase_date, category, subscription_id, subscription_month)
  select owner_id, card_id, name, responsible_name, card_responsible_id, amount, 1, amount,
    public.credit_invoice_due(billing_date, closing_day, invoice_day), billing_date, category, id, cycle_month
  from cycles where billing_date <= local_today
  on conflict (subscription_id, subscription_month) do nothing;

  with shares as (
    select s.id, s.owner_id, member,
      cycle_month + (least(coalesce(s.due_day, 1), last_day) - 1) as share_due
    from public.subscriptions s
    cross join lateral jsonb_array_elements(case when jsonb_typeof(s.participants) = 'array' then s.participants else '[]'::jsonb end) member
    where s.active and s.is_shared and nullif(btrim(member->>'name'), '') is not null
      and (s.card_id is null or (s.card_start_date <= local_today and exists (
        select 1 from public.cards c where c.id = s.card_id and c.owner_id = s.owner_id
          and c.active and c.card_type in ('credit', 'both')
      )))
  )
  insert into public.subscription_charges (owner_id, subscription_id, participant_name, phone, amount, reference_month, due_date, status)
  select owner_id, id, member->>'name', member->>'phone', coalesce(nullif(member->>'amount','')::numeric, 0), cycle_month, share_due,
    case when share_due < local_today then 'overdue' else 'pending' end
  from shares
  on conflict (subscription_id, participant_name, reference_month) do nothing;
end;
$$;
revoke all on function private.run_streaming_automation() from public, anon, authenticated;
