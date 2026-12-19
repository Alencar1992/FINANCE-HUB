do $$
declare
  owner uuid := auth.uid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  first_day date := date_trunc('month', today::timestamp)::date;
  extras date[];
  expected_date date;
begin
  -- Sem cinco dias disponíveis, não pode recair para o dia fixo.
  select array_agg(first_day + n) into extras
  from generate_series(0, ((first_day + interval '1 month')::date - first_day) - 1) as days(n);
  update public.salary_settings
    set salary_on_fifth_business_day = true, salary_extra_holidays = extras
    where owner_id = owner;
  if public.process_salary_for_owner(owner) <> 0
    or exists(select 1 from public.salary_events where owner_id = owner)
  then raise exception 'Modo 5º dia lançou pagamento quando não havia data.'; end if;

  update public.salary_settings set salary_extra_holidays = '{}' where owner_id = owner;
  expected_date := public.salary_fifth_business_day(first_day, array[]::date[]);
  if today < expected_date then
    if public.process_salary_for_owner(owner) <> 0 then
      raise exception 'Salário lançado antes do 5º dia útil.';
    end if;
  else
    if public.process_salary_for_owner(owner) <> 1 then
      raise exception 'Salário não lançado no 5º dia útil.';
    end if;
    if public.process_salary_for_owner(owner) <> 0 or not exists(
      select 1 from public.salary_events e join public.transactions t on t.id = e.transaction_id
      where e.owner_id = owner and e.event_type = 'salary' and t.transaction_date = expected_date
    ) then raise exception 'Automação duplicada ou divergente da prévia.'; end if;
  end if;
end;
$$;
