create table public.debt_people (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  normalized_name text generated always as (upper(regexp_replace(btrim(name),'\s+',' ','g'))) stored,
  active boolean not null default true,
  is_default boolean not null default false check (not is_default or active),
  unique (owner_id,id),
  unique (owner_id,normalized_name)
);
create unique index debt_people_one_default on public.debt_people(owner_id) where is_default;
alter table public.debt_people enable row level security;
create policy debt_people_account on public.debt_people for all to authenticated
using (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'),'false') = 'false')
with check (owner_id = (select auth.uid()) and coalesce((select auth.jwt()->>'is_anonymous'),'false') = 'false');
revoke all on public.debt_people from public, anon, authenticated;
grant select, insert, update on public.debt_people to authenticated;
create trigger finance_audit_immutable after insert or update on public.debt_people
for each row execute function private.write_finance_audit();

alter table public.expense_plan_items add column responsible_id uuid, add column expense_date date,
  add constraint expense_plan_responsible_owner foreign key (owner_id,responsible_id) references public.debt_people(owner_id,id);
alter table public.card_purchases add column responsible_id uuid,
  add constraint card_purchase_responsible_owner foreign key (owner_id,responsible_id) references public.debt_people(owner_id,id);
alter table public.obligations add column responsible_id uuid,
  add constraint obligation_responsible_owner foreign key (owner_id,responsible_id) references public.debt_people(owner_id,id);
create index expense_plan_responsible_idx on public.expense_plan_items(owner_id,responsible_id) where responsible_id is not null;
create index card_purchase_responsible_idx on public.card_purchases(owner_id,responsible_id) where responsible_id is not null;
create index obligation_responsible_idx on public.obligations(owner_id,responsible_id) where responsible_id is not null;

-- A alteração de padrão é atômica e serializada por conta.
create function public.set_default_debt_person(p_person_id uuid) returns void
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_owner_id uuid := auth.uid();
begin
  perform 1 from public.owners where id=v_owner_id for update;
  perform 1 from public.debt_people where owner_id=v_owner_id and id=p_person_id and active for update;
  if not found then raise exception 'Responsável ativo não encontrado' using errcode='22023'; end if;
  update public.debt_people set is_default=false where owner_id=v_owner_id and is_default and id<>p_person_id;
  update public.debt_people set is_default=true where owner_id=v_owner_id and id=p_person_id and not is_default;
end $$;
revoke all on function public.set_default_debt_person(uuid) from public, anon;
grant execute on function public.set_default_debt_person(uuid) to authenticated;

-- Preserva os vínculos legados identificados pelo nome anterior antes de renomear.
create function public.rename_debt_person(p_person_id uuid, p_name text) returns void
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_owner_id uuid := auth.uid(); old_name text;
begin
  select normalized_name into old_name from public.debt_people where owner_id=v_owner_id and id=p_person_id for update;
  if not found then raise exception 'Pessoa não encontrada' using errcode='22023'; end if;
  update public.card_purchases set responsible_id=p_person_id
    where owner_id=v_owner_id and responsible_id is null and upper(regexp_replace(btrim(purchased_by),'\s+',' ','g'))=old_name;
  update public.obligations set responsible_id=p_person_id
    where owner_id=v_owner_id and responsible_id is null and direction='receivable'
      and upper(regexp_replace(btrim(counterparty_name),'\s+',' ','g'))=old_name;
  update public.debt_people set name=p_name where owner_id=v_owner_id and id=p_person_id;
end $$;
revoke all on function public.rename_debt_person(uuid,text) from public, anon;
grant execute on function public.rename_debt_person(uuid,text) to authenticated;

-- Mantém as regras da edição financeira original e altera o vínculo na mesma transação.
create function public.update_debt_movement(
  p_owner_id uuid, p_source_type text, p_source_id uuid, p_payload jsonb, p_responsible_id uuid
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  person_name text;
  person_active boolean;
  previous_responsible uuid;
  previous_direction text;
  previous_phone text;
  previous_name text;
  result jsonb;
begin
  if p_owner_id is null or p_owner_id is distinct from auth.uid()
     or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' then
    raise exception 'not authorized' using errcode='42501';
  end if;
  select name, active into person_name, person_active from public.debt_people where owner_id=p_owner_id and id=p_responsible_id for share;
  if not found then raise exception 'Responsável inválido' using errcode='22023'; end if;
  if p_source_type='obligation' then
    select responsible_id, direction, phone, counterparty_name into previous_responsible, previous_direction, previous_phone, previous_name from public.obligations where owner_id=p_owner_id and id=p_source_id for update;
  elsif p_source_type='card_purchase' then
    select responsible_id into previous_responsible from public.card_purchases where owner_id=p_owner_id and id=p_source_id for update;
  else
    raise exception 'invalid debt source' using errcode='22023';
  end if;
  if not found then raise exception 'movement not found' using errcode='P0002'; end if;
  if not person_active and previous_responsible is distinct from p_responsible_id then
    raise exception 'Responsável inválido ou arquivado' using errcode='22023';
  end if;
  if p_source_type='card_purchase' then
    p_payload := p_payload || jsonb_build_object('purchased_by',person_name);
  elsif coalesce(p_payload->>'direction',previous_direction)='receivable' then
    p_payload := p_payload || jsonb_build_object('counterparty_name',person_name);
    if (previous_direction <> 'receivable' or
      (previous_responsible is distinct from p_responsible_id and (previous_responsible is not null or
       upper(regexp_replace(btrim(previous_name),'\s+',' ','g')) <> upper(regexp_replace(btrim(person_name),'\s+',' ','g')))))
      and (nullif(regexp_replace(p_payload->>'phone','\D','','g'),'') is null or
           regexp_replace(p_payload->>'phone','\D','','g') = regexp_replace(previous_phone,'\D','','g')) then
      p_payload := p_payload || jsonb_build_object('phone','');
    end if;
  end if;
  result := public.update_financial_movement(p_owner_id,p_source_type,p_source_id,p_payload);
  if previous_responsible is distinct from p_responsible_id then
    if p_source_type='obligation' then
      update public.obligations set responsible_id=p_responsible_id where owner_id=p_owner_id and id=p_source_id;
    else
      update public.card_purchases set responsible_id=p_responsible_id where owner_id=p_owner_id and id=p_source_id;
    end if;
  end if;
  return result;
end $$;
revoke all on function public.update_debt_movement(uuid,text,uuid,jsonb,uuid) from public, anon;
grant execute on function public.update_debt_movement(uuid,text,uuid,jsonb,uuid) to authenticated;
