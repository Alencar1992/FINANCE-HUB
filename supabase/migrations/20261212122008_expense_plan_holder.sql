create table public.expense_plan_holder (
  owner_id uuid primary key references public.owners(id) on delete cascade,
  holder_id uuid not null,
  constraint expense_plan_holder_same_owner foreign key (owner_id,holder_id)
    references public.debt_people(owner_id,id)
);

alter table public.expense_plan_holder enable row level security;
revoke all on public.expense_plan_holder from public, anon, authenticated;
grant select, insert on public.expense_plan_holder to authenticated;

create policy expense_plan_holder_read on public.expense_plan_holder
  for select to authenticated using (
    owner_id=(select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false'
  );
create policy expense_plan_holder_create on public.expense_plan_holder
  for insert to authenticated with check (
    owner_id=(select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'),'false')='false'
    and exists (select 1 from public.debt_people p where p.id=holder_id and p.owner_id=expense_plan_holder.owner_id and p.active)
  );

create function public.set_expense_plan_holder(p_holder_id uuid) returns void
language sql security invoker set search_path = pg_catalog, public as $$
  insert into public.expense_plan_holder(owner_id,holder_id) values ((select auth.uid()),p_holder_id);
$$;
revoke all on function public.set_expense_plan_holder(uuid) from public, anon;
grant execute on function public.set_expense_plan_holder(uuid) to authenticated;

-- Compatível com o portal anterior enquanto o titular não estiver definido.
create function private.enforce_expense_plan_holder() returns trigger
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare plan_holder uuid;
begin
  select holder_id into plan_holder from public.expense_plan_holder where owner_id=new.owner_id;
  if plan_holder is null then return new; end if;
  if new.responsible_id is distinct from plan_holder then
    raise exception 'Gasto fora do plano deste titular' using errcode='23514';
  end if;
  if tg_op='UPDATE' and old.responsible_id is distinct from plan_holder then
    raise exception 'Não é possível reatribuir gastos antigos pelo plano' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function private.enforce_expense_plan_holder() from public, anon, authenticated;
create trigger enforce_expense_plan_holder before insert or update on public.expense_plan_items
for each row execute function private.enforce_expense_plan_holder();
