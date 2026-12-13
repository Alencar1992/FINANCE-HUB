begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '__OWNER_A__', true);
select set_config('request.jwt.claims', '{"sub":"__OWNER_A__","aal":"aal1","is_anonymous":false}', true);

do $$
declare
  debt uuid := gen_random_uuid();
  tiny uuid := gen_random_uuid();
  old_debt uuid := gen_random_uuid();
  transactions_before integer;
  found_rows integer;
begin
  select count(*) into transactions_before from public.transactions where owner_id='__OWNER_A__';
  insert into public.obligations(id,owner_id,direction,counterparty_name,description,total_amount,remaining_amount,
    installments,paid_installments,is_installment,installment_amount,next_due_date,status,due_day_anchor)
  values (debt,'__OWNER_A__','payable','Loja','iPhone',2800.01,1600.01,14,6,true,200,'2027-02-28','open',31);
  if not exists (select from public.obligations where id=debt and paid_installments=6 and remaining_amount=1600.01) then
    raise exception 'Progresso retroativo não persistido';
  end if;

  perform public.update_financial_movement('__OWNER_A__','obligation',debt,'{"description":"iPhone editado"}');
  if not exists (select from public.obligations where id=debt and due_day_anchor=31 and remaining_amount=1600.01 and description='iPhone editado') then
    raise exception 'Editar descrição alterou saldo ou dia de referência';
  end if;
  begin
    perform public.update_financial_movement('__OWNER_A__','obligation',debt,'{"total_amount":2801}');
    raise exception 'Edição alterou o valor de parcelas já registradas';
  exception when check_violation then null;
  end;

  update public.obligations set paid_installments=7,remaining_amount=1400.01,status='open'
    where id=debt and owner_id='__OWNER_A__' and paid_installments=6;
  if not exists (select from public.obligations where id=debt and next_due_date='2027-03-31' and paid_installments=7 and remaining_amount=1400.01) then
    raise exception 'A baixa em fevereiro não voltou ao dia contratado em março';
  end if;
  update public.obligations set paid_installments=7 where id=debt and owner_id='__OWNER_A__' and paid_installments=6;
  get diagnostics found_rows=row_count;
  if found_rows<>0 then raise exception 'Estado antigo permitiu uma segunda baixa'; end if;
  perform public.update_financial_movement('__OWNER_A__','obligation',debt,'{"next_due_date":"2027-03-15"}');
  if not exists (select from public.obligations where id=debt and due_day_anchor=15 and next_due_date='2027-03-15') then
    raise exception 'Edição intencional do vencimento não trocou a referência';
  end if;

  insert into public.obligations(id,owner_id,direction,counterparty_name,description,total_amount,remaining_amount,
    installments,paid_installments,is_installment,installment_amount,next_due_date,status,due_day_anchor)
  values (tiny,'__OWNER_A__','receivable','Pessoa','Centavos',0.17,0.07,11,10,true,0.01,'2027-01-31','open',31);
  perform public.update_financial_movement('__OWNER_A__','obligation',tiny,'{"description":"Centavos editado"}');
  if not exists (select from public.obligations where id=tiny and installment_amount=0.01 and remaining_amount=0.07) then
    raise exception 'Edição perdeu o ajuste da última parcela';
  end if;
  update public.obligations set paid_installments=11,remaining_amount=0,status='paid' where id=tiny;
  if not exists (select from public.obligations where id=tiny and next_due_date is null and remaining_amount=0 and status='paid') then
    raise exception 'Quitação deixou vencimento ou saldo aberto';
  end if;
  insert into public.obligations(id,owner_id,direction,counterparty_name,description,total_amount,remaining_amount,
    installment_amount,next_due_date)
  values (old_debt,'__OWNER_A__','payable','Loja','Legado',100,100,100,'2027-01-19');
  if not exists (select from public.obligations where id=old_debt and due_day_anchor is null and next_due_date='2027-01-19') then
    raise exception 'Cadastro legado passou a exigir dados retroativos';
  end if;
  begin
    insert into public.obligations(owner_id,direction,counterparty_name,description,total_amount,remaining_amount,
      installments,paid_installments,is_installment,installment_amount,next_due_date,status,due_day_anchor)
    values ('__OWNER_A__','payable','Loja','Inconsistente',200,200,2,1,true,100,'2027-01-10','open',10);
    raise exception 'O banco aceitou saldo incompatível com o progresso';
  exception when check_violation then null;
  end;
  if (select count(*) from public.transactions where owner_id='__OWNER_A__')<>transactions_before then
    raise exception 'O cadastro retroativo movimentou o caixa';
  end if;

  perform set_config('request.jwt.claim.sub', '__OWNER_B__', true);
  if exists (select from public.obligations where id=debt) then raise exception 'Dívida de outra conta exposta'; end if;
  update public.obligations set paid_installments=8 where id=debt;
  get diagnostics found_rows=row_count;
  if found_rows<>0 then raise exception 'Dívida de outra conta aceita alteração'; end if;
  begin
    insert into public.obligations(owner_id,direction,counterparty_name,description,total_amount,remaining_amount,
      installments,paid_installments,is_installment,installment_amount,next_due_date,status,due_day_anchor)
    values ('__OWNER_A__','payable','Loja','Conta incorreta',200,100,2,1,true,100,'2027-01-10','open',10);
    raise exception 'Dívida pôde ser criada em outra conta';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
