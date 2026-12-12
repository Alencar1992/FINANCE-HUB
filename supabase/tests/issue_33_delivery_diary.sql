begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','__OWNER_B__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_B__","aal":"aal1","is_anonymous":false}',true);
insert into public.delivery_platforms(owner_id,name) values ('__OWNER_B__','App de outra conta');
reset role;
update public.delivery_platforms set id='b0000000-0000-4000-8000-000000000033' where owner_id='__OWNER_B__';
set local role authenticated;

select set_config('request.jwt.claim.sub','__OWNER_A__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_A__","aal":"aal1","is_anonymous":false}',true);
do $$
declare
  app_a uuid;
  app_b uuid;
  foreign_app uuid := 'b0000000-0000-4000-8000-000000000033';
  working_day uuid;
  previous_revision uuid;
  earnings jsonb;
  other_earnings jsonb;
  foreign_earnings jsonb := jsonb_build_array(jsonb_build_object('platform_id',foreign_app,'gross_amount',80));
  before_cash integer := (select count(*) from public.transactions);
begin
  if exists (select 1 from public.delivery_platforms) then raise exception 'Plataforma de outra conta ficou visível'; end if;
  insert into public.delivery_platforms(owner_id,name) values ('__OWNER_A__','App Alfa') returning id into app_a;
  insert into public.delivery_platforms(owner_id,name) values ('__OWNER_A__','App Beta') returning id into app_b;
  earnings := jsonb_build_array(
    jsonb_build_object('platform_id',app_a,'gross_amount',100),
    jsonb_build_object('platform_id',app_b,'gross_amount',50)
  );
  other_earnings := jsonb_build_array(jsonb_build_object('platform_id',app_a,'gross_amount',40));
  begin
    insert into public.delivery_platforms(owner_id,name) values ('__OWNER_A__','  APP   ALFA  ');
    raise exception 'Aceitou plataforma duplicada';
  exception when unique_violation then null;
  end;
  working_day := public.save_delivery_day(null,null,'2026-12-31',110,27.5,6,earnings);
  previous_revision := (select revision from public.delivery_days where id=working_day);
  perform public.save_delivery_day(null,null,'2027-01-01',10,null,null,other_earnings);
  if (select count(*) from public.delivery_earnings where day_id=working_day) <> 2 then raise exception 'Não persistiu dois apps no mesmo dia'; end if;
  begin
    perform public.save_delivery_day(null,null,'2026-12-31',100,20,6,other_earnings);
    raise exception 'Aceitou dia duplicado';
  exception when unique_violation then null;
  end;
  begin
    perform public.save_delivery_day(null,null,'2027-01-02',100,0,6,other_earnings);
    raise exception 'Aceitou rendimento zero';
  exception when check_violation then null;
  end;
  begin
    perform public.save_delivery_day(null,null,'2027-01-02',100,20,6,earnings || other_earnings);
    raise exception 'Aceitou o mesmo app duas vezes no dia';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_delivery_day(working_day,previous_revision,'2026-12-31',10,27,6,foreign_earnings);
    raise exception 'Aceitou ganho vinculado a outra conta';
  exception when invalid_parameter_value then null;
  end;
  if (select distance_km from public.delivery_days where id=working_day) <> 110 then raise exception 'Falha deixou edição parcial'; end if;
  update public.delivery_platforms set active=false where id=app_b;
  perform public.save_delivery_day(working_day,previous_revision,'2026-12-31',112,27.5,6,
    jsonb_set(earnings, '{0,gross_amount}', '120'));
  if (select sum(gross_amount) from public.delivery_earnings where day_id=working_day) <> 170
    or (select sum(gross_amount) from public.delivery_earnings where day_id<>working_day) <> 40 then
    raise exception 'Edição não preservou os demais lançamentos';
  end if;
  if (select count(*) from public.audit_log where entity_type='delivery_earnings' and action='update') <> 1 then
    raise exception 'O ganho editado deveria ter histórico de auditoria';
  end if;
  begin
    perform public.save_delivery_day(working_day,previous_revision,'2026-12-31',99,27.5,6,earnings);
    raise exception 'Aceitou edição com revisão desatualizada';
  exception when serialization_failure then null;
  end;
  begin
    perform public.save_delivery_day(null,null,'2027-01-02',30,27.5,6,earnings);
    raise exception 'Aceitou app arquivado em um novo dia';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.transactions) <> before_cash then raise exception 'Entregas alteraram o caixa principal'; end if;
end $$;

select set_config('request.jwt.claim.sub','__OWNER_B__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_B__","aal":"aal1","is_anonymous":false}',true);
do $$ begin
  if exists (select 1 from public.delivery_days) or exists (select 1 from public.delivery_earnings) then
    raise exception 'RLS permitiu leitura cruzada de dias ou ganhos';
  end if;
  begin
    insert into public.delivery_days(owner_id,work_date,distance_km) values ('__OWNER_A__','2027-01-02',1);
    raise exception 'RLS permitiu gravar dados para outra conta';
  exception when insufficient_privilege then null;
  end;
  update public.delivery_platforms set name='Alteração cruzada' where owner_id='__OWNER_A__';
  if found then raise exception 'RLS permitiu editar plataformas de outra conta'; end if;
end $$;
select set_config('request.jwt.claim.sub','__OWNER_A__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_A__","aal":"aal1","is_anonymous":true}',true);
do $$ begin
  if exists (select 1 from public.delivery_days) or exists (select 1 from public.delivery_earnings) or exists (select 1 from public.delivery_platforms) then
    raise exception 'Sessão anônima visualizou entregas';
  end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform public.save_delivery_day(null,null,'2027-01-02',100,20,6,'[]');
    raise exception 'RPC permitiu acesso sem autenticação';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
