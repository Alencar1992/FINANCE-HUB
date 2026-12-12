begin;
insert into public.owners(id,name) values ('__OWNER_B__','Outra conta') on conflict do nothing;
insert into public.debt_people(id,owner_id,name,is_default) values
 ('a0000000-0000-4000-8000-000000000001','__OWNER_A__','Pessoa inicial',true),
 ('a0000000-0000-4000-8000-000000000002','__OWNER_A__','Pessoa alternativa',false),
 ('b0000000-0000-4000-8000-000000000001','__OWNER_B__','Pessoa externa',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','__OWNER_A__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_A__","aal":"aal1","is_anonymous":false}',true);
do $$
declare created_debt uuid;
begin
  if (select count(*) from public.debt_people) <> 2 then raise exception 'Lista de outra conta ficou visível'; end if;
  insert into public.obligations(owner_id,direction,counterparty_name,description,total_amount,remaining_amount,installment_amount,responsible_id)
    values ('__OWNER_A__','payable','Credor distinto','Dívida teste',50,50,50,'a0000000-0000-4000-8000-000000000001') returning id into created_debt;
  begin
    update public.obligations set responsible_id='b0000000-0000-4000-8000-000000000001' where id=created_debt;
    raise exception 'Aceitou ID de outra conta';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.update_debt_movement('__OWNER_A__','obligation',created_debt,'{"total_amount":80}', 'b0000000-0000-4000-8000-000000000001');
    raise exception 'RPC aceitou ID de outra conta';
  exception when invalid_parameter_value then null;
  end;
  if (select total_amount from public.obligations where id=created_debt) <> 50 then raise exception 'Erro de vínculo alterou valor'; end if;
  perform public.set_default_debt_person('a0000000-0000-4000-8000-000000000002');
  if not (select is_default from public.debt_people where id='a0000000-0000-4000-8000-000000000002') then raise exception 'Padrão não trocou'; end if;
  update public.debt_people set active=false where id='a0000000-0000-4000-8000-000000000001';
  if not exists (select 1 from public.obligations where id=created_debt and counterparty_name='Credor distinto' and responsible_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Arquivamento alterou o histórico'; end if;
  perform public.update_debt_movement('__OWNER_A__','obligation',created_debt,'{"total_amount":55}', 'a0000000-0000-4000-8000-000000000002');
  if not exists (select 1 from public.obligations where id=created_debt and total_amount=55 and counterparty_name='Credor distinto' and responsible_id='a0000000-0000-4000-8000-000000000002') then raise exception 'Edição não aplicou valor e vínculo juntos'; end if;
  perform public.update_debt_movement('__OWNER_A__','obligation',created_debt,'{"direction":"receivable","counterparty_name":"Nome divergente"}', 'a0000000-0000-4000-8000-000000000002');
  if not exists (select 1 from public.obligations where id=created_debt and direction='receivable' and counterparty_name='Pessoa alternativa') then raise exception 'Nome do devedor diverge do responsável em conta a receber'; end if;
  update public.obligations set phone='5511999990001' where id=created_debt;
  update public.debt_people set active=true where id='a0000000-0000-4000-8000-000000000001';
  perform public.update_debt_movement('__OWNER_A__','obligation',created_debt,'{"phone":"5511999990001"}', 'a0000000-0000-4000-8000-000000000001');
  if exists (select 1 from public.obligations where id=created_debt and phone is not null) or exists (select 1 from public.debtor_contacts where display_name='Pessoa inicial' and phone='5511999990001') then raise exception 'A troca de pessoa herdou o WhatsApp anterior'; end if;
  insert into public.obligations(owner_id,direction,counterparty_name,description,total_amount,remaining_amount,installment_amount)
    values ('__OWNER_A__','receivable',' PESSOA   inicial ','Dívida legada',30,30,30);
  perform public.rename_debt_person('a0000000-0000-4000-8000-000000000001','Nome atualizado');
  if not exists (select 1 from public.obligations where description='Dívida legada' and remaining_amount=30 and responsible_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Renomear desvinculou dívida legada'; end if;
  begin
    delete from public.debt_people where id='a0000000-0000-4000-8000-000000000001';
    raise exception 'Exclusão física de pessoa foi permitida';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims','{"sub":"__OWNER_A__","aal":"aal1","is_anonymous":true}',true);
do $$ begin
  if exists (select 1 from public.debt_people) then raise exception 'Sessão anônima leu os responsáveis'; end if;
end $$;
rollback;
