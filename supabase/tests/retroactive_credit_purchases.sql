begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '__OWNER_A__', true);
select set_config('request.jwt.claims', '{"sub":"__OWNER_A__","is_anonymous":false}', true);

do $$
declare
  owner uuid := '__OWNER_A__';
  card uuid;
  person uuid;
  manual_purchase uuid := gen_random_uuid();
  automatic_purchase uuid := gen_random_uuid();
  settled_purchase uuid := gen_random_uuid();
  invalid_purchase uuid := gen_random_uuid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  current_month date := date_trunc('month', today::timestamp)::date;
  details jsonb;
  purchases public.card_purchases%rowtype;
begin
  insert into public.cards (owner_id, bank, name, card_type, closing_day, due_day)
  values (owner, 'Banco', 'Crédito retroativo', 'credit', 15, 31) returning id into card;
  insert into public.debt_people (owner_id, name) values (owner, 'Responsável retroativo') returning id into person;

  details := jsonb_build_object('card_id', card, 'responsible_id', person, 'name', 'Compra parcelada',
    'date', '2025-01-01', 'category', 'Manutenção', 'total', 1581.40, 'installments', 10,
    'retroactive_history', jsonb_build_object('mode','custom','paid_installments',1));
  perform public.register_credit_movement(manual_purchase, details);
  select * into purchases from public.card_purchases where id = manual_purchase;
  if purchases.paid_installments <> 1 or purchases.first_due_date <> date '2025-02-28'
    or purchases.status <> 'open' or purchases.installment_amount <> 158.14 then
    raise exception 'Compra retroativa ignorou o histórico manual';
  end if;
  perform public.pay_card_purchases(card, array[manual_purchase], false);
  perform public.register_credit_movement(manual_purchase, details);
  select * into purchases from public.card_purchases where id = manual_purchase;
  if purchases.paid_installments <> 2 or purchases.first_due_date <> date '2025-03-31' then
    raise exception 'Nova baixa perdeu o dia da fatura ou foi desfeita pela repetição do cadastro';
  end if;

  perform public.register_credit_movement(automatic_purchase, details || jsonb_build_object(
    'date', (current_month - interval '2 months')::date,
    'retroactive_history', jsonb_build_object('mode','previous-months')));
  select * into purchases from public.card_purchases where id = automatic_purchase;
  if purchases.paid_installments <> 2 or purchases.status <> 'open'
    or date_trunc('month', purchases.first_due_date::timestamp)::date <> current_month then
    raise exception 'Confirmação automática incluiu a parcela do mês atual';
  end if;

  perform public.register_credit_movement(settled_purchase, details || jsonb_build_object(
    'installments', 1, 'retroactive_history', jsonb_build_object('mode','custom','paid_installments',1)));
  if not exists (select 1 from public.card_purchases where id = settled_purchase and status = 'paid' and paid_installments = 1) then
    raise exception 'Uma compra quitada ficou em aberto';
  end if;
  if exists (select 1 from public.transactions where id in (manual_purchase, automatic_purchase, settled_purchase)) then
    raise exception 'Compra retroativa gerou movimentação de caixa';
  end if;

  begin
    perform public.register_credit_movement(invalid_purchase,
      details || jsonb_build_object('retroactive_history', jsonb_build_object('mode','custom','paid_installments',11)));
    raise exception 'Quantidade paga acima da compra foi aceita';
  exception when check_violation then null;
  end;
  begin
    perform public.register_credit_movement(invalid_purchase, details || jsonb_build_object('date',today));
    raise exception 'Compra do dia foi aceita como retroativa';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.card_purchases where id = invalid_purchase) then
    raise exception 'Uma compra inválida deixou registros parciais';
  end if;
end $$;
rollback;
