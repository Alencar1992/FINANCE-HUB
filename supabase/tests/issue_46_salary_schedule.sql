do $$
declare
  current_transaction uuid;
  previous_date date;
begin
  if public.salary_fifth_business_day(date '2027-01-19', array[]::date[]) <> date '2027-01-07'
    or public.salary_fifth_business_day(date '2027-01-01', array[date '2027-01-04', date '2027-01-04']) <> date '2027-01-08'
    or public.salary_fifth_business_day(date '2027-08-01', array[]::date[]) <> date '2027-08-06'
    or public.salary_fifth_business_day(date '2026-12-01', array[]::date[]) <> date '2026-12-05'
  then raise exception 'Calendário salarial contou domingo ou feriado, ignorou sábado, ou duplicou feriado.'; end if;

  if has_function_privilege('anon', 'public.salary_fifth_business_day(date,date[])', 'execute') then
    raise exception 'Prévia salarial não deveria permitir acesso ao papel anon.';
  end if;

  select t.id, t.transaction_date into strict current_transaction, previous_date
  from public.salary_events e join public.transactions t on e.transaction_id = t.id
  where e.owner_id = auth.uid() and e.event_type = 'salary';

  update public.salary_settings set salary_on_fifth_business_day = true where owner_id = auth.uid();

  if public.process_salary_for_owner(auth.uid()) <> 0
    or (select transaction_date from public.transactions where id = current_transaction) is distinct from previous_date
  then raise exception 'Ativar o 5º dia mudou ou repetiu salário existente.'; end if;

  update public.salary_settings set salary_on_fifth_business_day = false where owner_id = auth.uid();
end;
$$;
