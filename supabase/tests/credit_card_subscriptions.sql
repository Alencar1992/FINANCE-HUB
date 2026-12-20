begin;

set local role authenticated;
select set_config('request.jwt.claim.sub', '__OWNER_A__', true);
select set_config('request.jwt.claims', '{"sub":"__OWNER_A__","is_anonymous":false}', true);

do $$
declare
  owner uuid := '__OWNER_A__';
  registered uuid := '7de9271e-7058-4796-ab73-3ad94d4e4983';
  card uuid;
  person uuid;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  payload jsonb;
begin
  insert into public.cards (owner_id, bank, name, card_type, closing_day, due_day)
  values (owner, 'Banco', 'Crédito recorrente', 'credit', 3, 10) returning id into card;
  insert into public.debt_people (owner_id, name) values (owner, 'Responsável do teste') returning id into person;
  payload := jsonb_build_object('card_id', card, 'responsible_id', person, 'name', 'Netflix',
    'date', today, 'category', 'Assinaturas', 'total', 55.90, 'installments', 1,
    'recurring', true, 'shared', true, 'payment_day', 31, 'participants',
    '[{"name":"Ana","phone":"5511999999999","amount":15},{"name":"Bia","phone":"5511988888888","amount":20}]'::jsonb);
  if public.register_credit_movement(registered, payload) <> registered
    or public.register_credit_movement(registered, payload) <> registered then raise exception 'Falha na repetição da compra'; end if;
  if (select count(*) from public.card_purchases where id=registered and subscription_id=registered
    and owner_id=owner and card_id=card and category='Assinaturas' and total_amount=55.90) <> 1
    or (select count(*) from public.subscription_charges where subscription_id=registered and reference_month=date_trunc('month', today)::date) <> 2
    or exists (select 1 from public.transactions where id=registered) then raise exception 'Compra/rateio inconsistentes'; end if;

  begin
    perform public.register_credit_movement('93ddf72f-3729-43a9-8a2c-8bb0bcc62a9d', payload || '{"total":10}');
    raise exception 'Rateio acima do total foi aceito';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.subscriptions where id='93ddf72f-3729-43a9-8a2c-8bb0bcc62a9d') then
    raise exception 'Assinatura parcial após falha';
  end if;
  if public.credit_invoice_due('2027-02-28', 31, 10) <> date '2027-03-10'
    or public.credit_invoice_due('2027-01-04', 3, 10) <> date '2027-02-10' then raise exception 'Ciclo da fatura incorreto'; end if;

  update public.subscription_charges set status='paid', paid_at=now()
    where subscription_id=registered and participant_name='Ana';
  -- Reproduz o próximo mês no relógio fixo dos testes.
  update public.subscriptions set card_start_date=(date_trunc('month', today) - interval '1 month')::date where id=registered;
  update public.card_purchases set subscription_month=(date_trunc('month', today) - interval '1 month')::date where id=registered;
end $$;

reset role;
select private.run_streaming_automation();
select private.run_streaming_automation();

do $$
begin
  if (select count(*) from public.card_purchases where subscription_id='7de9271e-7058-4796-ab73-3ad94d4e4983') <> 2
    or (select count(*) from public.subscription_charges where subscription_id='7de9271e-7058-4796-ab73-3ad94d4e4983') <> 2
    or not exists (select 1 from public.subscription_charges where subscription_id='7de9271e-7058-4796-ab73-3ad94d4e4983'
      and participant_name='Ana' and status='paid') then
    raise exception 'Recorrência duplicou o ciclo ou alterou pagamento recebido';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '__OWNER_B__', true);
select set_config('request.jwt.claims', '{"sub":"__OWNER_B__","is_anonymous":false}', true);
do $$
begin
  if exists (select 1 from public.subscriptions where id='7de9271e-7058-4796-ab73-3ad94d4e4983') then
    raise exception 'Assinatura visível para outra conta';
  end if;
  begin
    insert into public.subscription_charges (owner_id,subscription_id,participant_name,amount,reference_month,due_date)
    values ('__OWNER_B__','7de9271e-7058-4796-ab73-3ad94d4e4983','Outra conta',10,current_date,current_date);
    raise exception 'Cobrança permitida em assinatura de outra conta';
  exception when foreign_key_violation then null;
  end;
end $$;

rollback;
