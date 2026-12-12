begin;
insert into public.owners(id,name) values ('__OWNER_B__','Conta externa') on conflict do nothing;
insert into public.debt_people(id,owner_id,name,is_default) values
  ('a1000000-0000-4000-8000-000000000001','__OWNER_A__','Titular fictício',false),
  ('a1000000-0000-4000-8000-000000000002','__OWNER_A__','Padrão fictício',true),
  ('b1000000-0000-4000-8000-000000000001','__OWNER_B__','Titular externo',true);
insert into public.expense_plan_items(owner_id,responsible_id,name,installment_amount,current_installment,total_installments)
  values ('__OWNER_A__','a1000000-0000-4000-8000-000000000002','Gasto legado de terceiro',90,1,1);
set local role authenticated;
select set_config('request.jwt.claim.sub','__OWNER_A__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_A__","aal":"aal1","is_anonymous":false}',true);
do $$ begin
  if exists(select 1 from public.expense_plan_holder) then raise exception 'Usou o padrão como titular'; end if;
  begin
    perform public.set_expense_plan_holder('b1000000-0000-4000-8000-000000000001');
    raise exception 'Aceitou pessoa de outra conta';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  perform public.set_expense_plan_holder('a1000000-0000-4000-8000-000000000001');
  perform public.set_default_debt_person('a1000000-0000-4000-8000-000000000001');
  perform public.set_default_debt_person('a1000000-0000-4000-8000-000000000002');
  perform public.rename_debt_person('a1000000-0000-4000-8000-000000000001','Nome atualizado');
  if not exists(select 1 from public.expense_plan_holder where holder_id='a1000000-0000-4000-8000-000000000001') then raise exception 'Titular mudou'; end if;
  begin
    perform public.set_expense_plan_holder('a1000000-0000-4000-8000-000000000002');
    raise exception 'Permitiu trocar titular pela consulta';
  exception when unique_violation then null;
  end;
  insert into public.expense_plan_items(owner_id,responsible_id,name,installment_amount,current_installment,total_installments)
    values ('__OWNER_A__','a1000000-0000-4000-8000-000000000001','Gasto do titular',20,1,1);
  begin
    insert into public.expense_plan_items(owner_id,responsible_id,name,installment_amount,current_installment,total_installments)
      values ('__OWNER_A__','a1000000-0000-4000-8000-000000000002','Gasto não permitido',10,1,1);
    raise exception 'Salvou gasto de terceiro no plano';
  exception when check_violation then null;
  end;
  begin
    update public.expense_plan_items set responsible_id='a1000000-0000-4000-8000-000000000001' where name='Gasto legado de terceiro';
    raise exception 'Reatribuiu gasto antigo de terceiro';
  exception when check_violation then null;
  end;
  if not exists (select 1 from public.expense_plan_items where name='Gasto legado de terceiro' and installment_amount=90) then raise exception 'Perdeu histórico'; end if;
end $$;
select set_config('request.jwt.claim.sub','__OWNER_B__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_B__","aal":"aal1","is_anonymous":false}',true);
do $$ begin
  if exists(select 1 from public.expense_plan_holder) then raise exception 'Outra conta leu o titular'; end if;
  if exists(select 1 from public.expense_plan_items where owner_id='__OWNER_A__') then raise exception 'Outra conta leu gastos'; end if;
end $$;
rollback;
