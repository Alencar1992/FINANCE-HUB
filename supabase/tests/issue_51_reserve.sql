do $$
declare
  request_one uuid := gen_random_uuid();
  request_two uuid := gen_random_uuid();
  owner uuid := auth.uid();
  linked_transaction uuid;
begin
  perform public.add_reserve_contribution(request_one, 123.45, 'cash');
  perform public.add_reserve_contribution(request_one, 123.45, 'cash');
  perform public.add_reserve_contribution(request_two, 50, 'external');
  if (select count(*) from public.reserve_contributions where owner_id = owner) <> 2
    or (select sum(amount) from public.reserve_contributions where owner_id = owner) <> 173.45
    or (select count(*) from public.transactions where owner_id = owner and name = 'Aporte avulso · Reserva Alencar') <> 1
  then raise exception 'Aporte duplicado ou caixa inconsistente'; end if;
  select transaction_id into strict linked_transaction from public.reserve_contributions where request_id = request_one;
  begin
    update public.transactions set amount = 5 where id = linked_transaction;
    raise exception 'Foi permitido editar a saída vinculada';
  exception when check_violation then null;
  end;
  begin
    perform public.remove_financial_movement(owner, 'transaction', linked_transaction);
    raise exception 'Foi permitido excluir a saída vinculada';
  exception when check_violation then null;
  end;

  begin
    perform public.add_reserve_contribution(request_one, 200, 'cash');
    raise exception 'Identificador reutilizado com outro valor';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.add_reserve_contribution(gen_random_uuid(), 0.001, 'external');
    raise exception 'Valor inválido aceito';
  exception when invalid_parameter_value then null;
  end;
  if has_function_privilege('anon', 'public.add_reserve_contribution(uuid,numeric,text)', 'execute')
    or has_table_privilege('authenticated','public.reserve_contributions','INSERT')
  then raise exception 'Permissão de gravação excessiva'; end if;
end;
$$;
