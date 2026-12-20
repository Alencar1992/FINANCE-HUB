begin;

-- Data explícita para testar o histórico sem depender da precisão do relógio do executor.
with historic_platform as (
  insert into public.delivery_platforms (owner_id, name)
  values ('__OWNER_A__', 'Plataforma anterior à Next') returning id, owner_id
), historic_day as (
  insert into public.delivery_days (owner_id, work_date, distance_km, efficiency_km_l, fuel_price, recorded_at)
  values ('__OWNER_A__', (now() at time zone 'America/Sao_Paulo')::date - 15, 0, 30, 6, clock_timestamp() - interval '1 day')
  returning id, owner_id
)
insert into public.delivery_earnings (owner_id, day_id, platform_id, gross_amount)
select d.owner_id, d.id, p.id, 250 from historic_day d join historic_platform p using (owner_id);

set local role authenticated;
select set_config('request.jwt.claim.sub', '__OWNER_A__', true);
select set_config('request.jwt.claims', '{"sub":"__OWNER_A__","is_anonymous":false}', true);

do $$
declare
  owner uuid := '__OWNER_A__';
  next_card uuid;
  credit_card uuid;
  person uuid;
  platform uuid;
  delivery uuid;
  rev uuid;
  target_from_reserve uuid := 'f50f941e-1242-4bb5-964e-d12b22da2551';
  target_with_credit uuid := '9d9878d0-d969-4b70-8f6c-a0aeae39ba45';
  target_with_pix uuid := '70f330a6-c92b-40b1-bef0-b7c842162f3b';
  too_expensive uuid := '99d447a2-382c-4e95-abb2-40bdea54eba9';
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  start_amount numeric;
  first_repayment uuid;
  account jsonb;
begin
  insert into public.delivery_platforms (owner_id, name) values (owner, 'Entregas teste desejos') returning id into platform;
  insert into public.cards (owner_id,bank,name,card_type,delivery_account_since)
  values (owner,'Next','Next teste','debit',clock_timestamp()) returning id into next_card;
  delivery := public.save_delivery_day(null,null,today - 14,60,30,6,jsonb_build_array(jsonb_build_object('platform_id',platform,'gross_amount',100)));
  perform public.save_delivery_day(null,null,today - 13,30,null,null,jsonb_build_array(jsonb_build_object('platform_id',platform,'gross_amount',500)));
  insert into public.delivery_account_additions (id,owner_id,card_id,amount,description)
  values (gen_random_uuid(), owner,next_card,20,'Saldo inicial');
  account := public.delivery_account_balance(next_card);
  if (account->>'balance')::numeric <> 108 or (account->>'incomplete_days')::integer <> 1 then
    raise exception 'Saldo Next somou histórico, bruto ou dia com custo incompleto';
  end if;
  select revision into rev from public.delivery_days where id=delivery;
  perform public.save_delivery_day(delivery,rev,today - 14,60,30,6,jsonb_build_array(jsonb_build_object('platform_id',platform,'gross_amount',110)));
  if (public.delivery_account_balance(next_card)->>'balance')::numeric <> 118 then
    raise exception 'A edição da entrega duplicou o dia';
  end if;

  insert into public.cards (owner_id,bank,name,card_type,closing_day,due_day)
  values (owner,'Banco','Crédito teste','credit',3,10) returning id into credit_card;
  insert into public.debt_people (owner_id,name) values (owner,'Titular teste desejos') returning id into person;
  insert into public.wishes (id,owner_id,description,estimated_amount)
  values (target_from_reserve,owner,'Controle teste',80),
    (target_with_credit,owner,'Capacete teste',240),
    (target_with_pix,owner,'Pix teste',30),
    (too_expensive,owner,'Compra acima do saldo',900000000000);

  perform public.set_wish_next_hold(target_from_reserve,80);
  perform public.set_wish_next_hold(target_with_pix,30);
  perform public.set_wish_next_hold(target_with_pix,30);
  account := public.delivery_account_balance(next_card);
  if (account->>'reserved')::numeric <> 110 or (account->>'available')::numeric <> 8 then
    raise exception 'A reserva não reduziu o disponível exatamente uma vez';
  end if;
  begin
    perform public.register_card_debit(next_card,gen_random_uuid(),'Outro gasto',9,today);
    raise exception 'Uma compra usou saldo reservado';
  exception when check_violation then null;
  end;

  perform public.record_wish_purchase(target_with_pix,'pix','deliveries',next_card,null,today,30,1);
  perform public.record_wish_purchase(target_with_pix,'pix','deliveries',next_card,null,today,30,1);
  if (public.delivery_account_balance(next_card)->>'balance')::numeric <> 88 or
     (public.delivery_account_balance(next_card)->>'reserved')::numeric <> 80 or
     (select count(*) from public.wish_next_history where action='purchased' and card_id=next_card and amount=30) <> 1 or
     (select count(*) from public.transactions t where t.debit_card_id=next_card and t.payment_method='Pix') <> 1 then
    raise exception 'Pix vinculado não foi abatido exatamente uma vez';
  end if;

  perform public.record_wish_purchase(target_with_credit,'credit',null,credit_card,person,today,240,3);
  perform public.record_wish_purchase(target_with_credit,'credit',null,credit_card,person,today,240,3);
  if (select count(*) from public.card_purchases p where p.card_id=credit_card and p.installment_amount=80 and p.installment_count=3) <> 1 then
    raise exception 'O desejo no crédito não gerou compra parcelada na fatura';
  end if;

  perform public.add_reserve_contribution(gen_random_uuid(),200,'external');
  select coalesce(sum(amount),0) into start_amount from public.reserve_contributions where owner_id=owner;
  perform public.record_wish_purchase(target_from_reserve,'debit','reserve',null,null,today,80,1);
  if (public.delivery_account_balance(next_card)->>'available')::numeric <> 88 or
     (select count(*) from public.wish_next_history where action='released' and card_id=next_card and amount=80) <> 1 then
    raise exception 'A compra com outra origem não liberou a reserva';
  end if;
  if not exists (select 1 from public.wishes where id=target_from_reserve and funding_source='reserve'
    and purchase_amount=80 and transaction_id is null and reserve_repayment_id is null) then
    raise exception 'Compra da reserva sem pendência ou duplicada no caixa';
  end if;
  begin
    perform public.record_wish_purchase(too_expensive,'pix','reserve',null,null,today,900000000000,1);
    raise exception 'Reserva ficou negativa';
  exception when check_violation then null;
  end;
  first_repayment := public.repay_wish_reserve(target_from_reserve,'external');
  if public.repay_wish_reserve(target_from_reserve,'external') <> first_repayment
    or (select sum(amount) from public.reserve_contributions where owner_id=owner) <> start_amount + 80 then
    raise exception 'Reposição não foi registrada exatamente uma vez';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '__OWNER_B__', true);
select set_config('request.jwt.claims', '{"sub":"__OWNER_B__","is_anonymous":false}', true);
do $$
begin
  if exists (select 1 from public.wishes where id='f50f941e-1242-4bb5-964e-d12b22da2551') then
    raise exception 'Desejo visível para outra conta';
  end if;
  begin
    perform public.repay_wish_reserve('f50f941e-1242-4bb5-964e-d12b22da2551','external');
    raise exception 'Reposição em outra conta foi aceita';
  exception when no_data_found then null;
  end;
end $$;
rollback;
