-- Keep existing clients compatible while the new app uses a guarded installment.
create function public.settle_obligation_installment(
  p_owner_id uuid,
  p_obligation_id uuid,
  p_expected_paid_installments integer,
  p_expected_amount numeric
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v public.obligations;
  paid_count integer;
begin
  if p_owner_id is null or p_owner_id is distinct from (select auth.uid())
    or (select auth.jwt() ->> 'aal') is distinct from 'aal2'
    or coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') <> 'false' then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select * into v from public.obligations
  where id = p_obligation_id and owner_id = p_owner_id
  for update;
  if not found then
    raise exception 'obligation not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.custom_module_entries
    where owner_id = p_owner_id and data #>> '{_finance,obligationId}' = p_obligation_id::text
  ) then
    return jsonb_build_object('status', 'managed_at_source');
  end if;

  if v.status not in ('open', 'overdue') or v.remaining_amount <= 0
    or v.paid_installments >= v.installments
    or v.paid_installments is distinct from p_expected_paid_installments
    or (case when v.paid_installments + 1 >= v.installments then v.remaining_amount
        else least(v.remaining_amount, v.installment_amount) end) is distinct from p_expected_amount then
    return jsonb_build_object('status', 'stale');
  end if;

  paid_count := v.paid_installments + 1;
  update public.obligations
  set paid_installments = paid_count,
      remaining_amount = case when paid_count >= v.installments then 0
        else greatest(0, v.remaining_amount - v.installment_amount) end,
      next_due_date = case when paid_count >= v.installments then v.next_due_date
        else (v.next_due_date + interval '1 month')::date end,
      status = case when paid_count >= v.installments then 'paid' else 'open' end,
      updated_at = now()
  where id = p_obligation_id and owner_id = p_owner_id
  returning * into v;

  return jsonb_build_object('status', 'settled', 'obligation', to_jsonb(v));
end;
$$;

revoke execute on function public.settle_obligation_installment(uuid, uuid, integer, numeric) from public, anon;
grant execute on function public.settle_obligation_installment(uuid, uuid, integer, numeric) to authenticated;

create function public.settle_own_transaction(
  p_owner_id uuid, p_transaction_id uuid, p_expected_amount numeric, p_expected_direction text
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v public.transactions;
begin
  if p_owner_id is null or p_owner_id is distinct from (select auth.uid())
    or (select auth.jwt() ->> 'aal') is distinct from 'aal2'
    or coalesce((select auth.jwt() ->> 'is_anonymous'), 'false') <> 'false' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into v from public.transactions
  where id = p_transaction_id and owner_id = p_owner_id for update;
  if not found then
    raise exception 'transaction not found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.custom_module_entries
    where owner_id = p_owner_id and data #>> '{_finance,transactionId}' = p_transaction_id::text
  ) then
    return jsonb_build_object('status', 'managed_at_source');
  end if;
  if v.status not in ('pending', 'overdue') or v.is_installment or v.is_recurring
    or coalesce(v.total_amount, v.amount) is distinct from p_expected_amount
    or v.transaction_type is distinct from p_expected_direction then
    return jsonb_build_object('status', 'stale');
  end if;
  perform public.update_financial_movement(p_owner_id, 'transaction', p_transaction_id,
    jsonb_build_object('status', case when v.transaction_type = 'income' then 'received' else 'paid' end));
  return jsonb_build_object('status', 'settled');
end;
$$;

revoke execute on function public.settle_own_transaction(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.settle_own_transaction(uuid, uuid, numeric, text) to authenticated;
