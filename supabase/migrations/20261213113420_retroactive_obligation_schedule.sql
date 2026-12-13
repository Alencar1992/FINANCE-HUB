alter table public.obligations
  add column due_day_anchor smallint,
  add constraint obligations_retroactive_progress_check check (
    due_day_anchor is null or (
      due_day_anchor between 1 and 31 and is_installment and installments between 2 and 120
      and total_amount * 100 >= installments
      and paid_installments between 0 and installments
      and installment_amount = least(round(total_amount / installments, 2),
        floor((total_amount * 100 - 1) / nullif(installments - 1, 0)) / 100)
      and (case when paid_installments = installments
        then status in ('paid', 'cancelled') and remaining_amount = 0 and next_due_date is null
        else status in ('open', 'overdue', 'cancelled')
          and remaining_amount = total_amount - paid_installments * installment_amount
          and next_due_date is not null
          and extract(day from next_due_date) = least(due_day_anchor,
            extract(day from date_trunc('month', next_due_date::timestamp) + interval '1 month - 1 day'))
      end)
    )
  );

create function private.preserve_retroactive_obligation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  month_start date;
begin
  if old.due_day_anchor is null then
    if new.due_day_anchor is not null then
      raise exception 'retroactive schedule must be registered on creation' using errcode = '23514';
    end if;
    return new;
  end if;

  new.due_day_anchor := old.due_day_anchor;
  if old.paid_installments > 0 and
      (new.total_amount is distinct from old.total_amount or new.installments is distinct from old.installments) then
    raise exception 'cannot change total or installments after recording payments' using errcode = '23514';
  end if;
  if new.installments not between 2 and 120 then
    raise exception 'invalid retroactive installment count' using errcode = '23514';
  end if;
  new.installment_amount := least(round(new.total_amount / new.installments, 2),
    floor((new.total_amount * 100 - 1) / (new.installments - 1)) / 100);

  if new.paid_installments is distinct from old.paid_installments then
    if old.status not in ('open', 'overdue') or new.paid_installments <> old.paid_installments + 1
        or new.total_amount is distinct from old.total_amount or new.installments is distinct from old.installments then
      raise exception 'invalid installment payment' using errcode = '23514';
    end if;
    if new.paid_installments = new.installments then
      new.next_due_date := null;
      new.status := 'paid';
    else
      month_start := (date_trunc('month', old.next_due_date::timestamp) + interval '1 month')::date;
      new.next_due_date := month_start + (least(old.due_day_anchor,
        extract(day from month_start + interval '1 month - 1 day'))::integer - 1);
    end if;
  elsif new.next_due_date is distinct from old.next_due_date and new.next_due_date is not null then
    new.due_day_anchor := extract(day from new.next_due_date)::smallint;
  end if;

  new.remaining_amount := case when new.paid_installments = new.installments then 0
    else new.total_amount - new.paid_installments * new.installment_amount end;
  return new;
end;
$$;

revoke all on function private.preserve_retroactive_obligation() from public, anon, authenticated;
create trigger preserve_retroactive_obligation
  before update on public.obligations
  for each row when (old.due_day_anchor is not null or new.due_day_anchor is not null)
  execute function private.preserve_retroactive_obligation();
