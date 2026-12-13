begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '__OWNER_A__', true);
select set_config('request.jwt.claims', '{"sub":"__OWNER_A__","aal":"aal1","is_anonymous":false}', true);

do $$
declare
  legacy uuid;
  mixed uuid;
  debit uuid;
  empty_card uuid;
  purchase uuid;
  debit_transaction uuid := gen_random_uuid();
  cancelled_card uuid;
  foreign_card uuid := gen_random_uuid();
begin
  insert into public.cards(owner_id,bank,name) values ('__OWNER_A__','Banco','Legado') returning id into legacy;
  if (select card_type from public.cards where id=legacy) <> 'credit' then
    raise exception 'Cadastro legado não assumiu crédito';
  end if;
  insert into public.cards(owner_id,bank,name,card_type,credit_limit,closing_day,due_day,expiry_month)
  values ('__OWNER_A__','Banco','Misto','both',1130.10,3,10,'2030-06-01') returning id into mixed;
  insert into public.cards(owner_id,bank,name,card_type)
  values ('__OWNER_A__','Banco','Débito','debit') returning id into debit;
  begin
    update public.cards set due_day=5 where id=debit;
    raise exception 'Débito exclusivo aceitou vencimento';
  exception when check_violation then null;
  end;
  insert into public.card_purchases(owner_id,card_id,description,total_amount,installment_amount,first_due_date)
  values ('__OWNER_A__',mixed,'Compra ativa',100,100,'2030-01-10') returning id into purchase;
  update public.cards set active=false, due_day=21 where id=mixed;
  if (select first_due_date from public.card_purchases where id=purchase) <> date '2030-01-10' then
    raise exception 'Editar cartão alterou vencimento existente';
  end if;
  begin
    delete from public.cards where id=mixed;
    raise exception 'Exclusão direta apagou cartão com dívida';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  if public.delete_unused_card(mixed, true) <> 'history_protected' then raise exception 'Dívida em aberto sem proteção'; end if;
  begin
    insert into public.card_purchases(owner_id,card_id,description,total_amount,installment_amount,first_due_date)
    values ('__OWNER_A__',mixed,'Arquivado',1,1,current_date);
    raise exception 'Compra em cartão arquivado';
  exception when check_violation then null;
  end;
  if public.pay_card_purchases(mixed, null, true) <> 1 then raise exception 'Cartão arquivado não pôde ser quitado'; end if;
  if public.delete_unused_card(mixed, true) <> 'history_protected' then raise exception 'Histórico pago sem proteção'; end if;
  update public.cards set active=true where id=mixed;

  perform public.register_card_debit(mixed, debit_transaction, 'Mercado teste', 12.50, '2030-01-12');
  perform public.register_card_debit(mixed, debit_transaction, 'Mercado teste', 12.50, '2030-01-12');
  begin
    perform public.register_card_debit(mixed, debit_transaction, 'Mercado teste', 99.10, '2030-01-12');
    raise exception 'Repetição com outro valor confirmou compra diferente';
  exception when check_violation then null;
  end;
  begin
    update public.transactions set total_amount=44 where id=debit_transaction;
    raise exception 'Débito aceitou total divergente do valor pago';
  exception when check_violation then null;
  end;
  if (select count(*) from public.transactions where id=debit_transaction and debit_card_id=mixed
      and amount=12.50 and installment_count=1 and status='paid' and transaction_type='expense') <> 1 then
    raise exception 'Débito não gerou uma única despesa paga';
  end if;
  if (select count(*) from public.card_purchases where card_id=mixed) <> 1 then raise exception 'Débito entrou na fatura'; end if;
  begin
    perform public.register_card_debit(legacy, gen_random_uuid(), 'Impropria', 1, current_date);
    raise exception 'Cartão crédito aceitou compra no débito';
  exception when check_violation then null;
  end;
  begin
    insert into public.card_purchases(owner_id,card_id,description,total_amount,installment_amount,first_due_date)
    values ('__OWNER_A__',debit,'Crédito indevido',1,1,current_date);
    raise exception 'Cartão débito aceitou compra no crédito';
  exception when check_violation then null;
  end;
  insert into public.cards(owner_id,bank,name) values ('__OWNER_A__','Banco','Vazio') returning id into empty_card;
  if public.delete_unused_card(empty_card, false) <> 'deleted' then raise exception 'Cartão vazio não foi excluído'; end if;
  insert into public.cards(owner_id,bank,name) values ('__OWNER_A__','Banco','Cancelado') returning id into cancelled_card;
  insert into public.card_purchases(owner_id,card_id,description,total_amount,installment_amount,first_due_date,status)
  values ('__OWNER_A__',cancelled_card,'Cancelada sem pagamento',1,1,current_date,'cancelled');
  if public.delete_unused_card(cancelled_card, false) <> 'confirmation_required' or
     public.delete_unused_card(cancelled_card, true) <> 'deleted' then
    raise exception 'Histórico descartável não exigiu segunda confirmação';
  end if;

  perform set_config('request.jwt.claim.sub', '__OWNER_B__', true);
  insert into public.cards(id,owner_id,bank,name,card_type) values (foreign_card,'__OWNER_B__','Banco','Estrangeiro','both');
  perform set_config('request.jwt.claim.sub', '__OWNER_A__', true);
  if exists (select from public.cards where id=foreign_card) or public.delete_unused_card(foreign_card, true) <> 'not_found' then
    raise exception 'Cartão de outro proprietário exposto';
  end if;
  begin
    perform public.register_card_debit(foreign_card, gen_random_uuid(), 'Proibida', 1, current_date);
    raise exception 'Compra inserida em cartão de terceiro';
  exception when check_violation then null;
  end;
  begin
    insert into public.card_purchases(owner_id,card_id,description,total_amount,installment_amount,first_due_date)
    values ('__OWNER_A__',foreign_card,'Vínculo inválido',1,1,current_date);
    raise exception 'Compra de crédito vinculada a cartão de terceiro';
  exception when check_violation then null;
  end;
  if has_function_privilege('anon', 'public.delete_unused_card(uuid, boolean)', 'EXECUTE') or
     has_function_privilege('anon', 'public.register_card_debit(uuid, uuid, text, numeric, date)', 'EXECUTE') then
    raise exception 'RPC de cartão exposta a sessões não autenticadas';
  end if;
end $$;
rollback;
