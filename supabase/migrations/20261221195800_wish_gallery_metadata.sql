-- Metadados de apresentação; as RPCs de compra e reserva permanecem inalteradas.
alter table public.wishes
  add column product_url text check (product_url is null or (length(product_url) <= 2048 and product_url ~* '^https://[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^[:space:][:cntrl:]\\]*)?$' and product_url !~* '^https://([0-9]+\.)+[0-9]+([/?#]|$)')),
  add column store_name text check (store_name is null or length(btrim(store_name)) between 1 and 160),
  add column image_url text check (image_url is null or (length(image_url) <= 2048 and image_url ~* '^https://[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^[:space:][:cntrl:]\\]*)?$' and image_url !~* '^https://([0-9]+\.)+[0-9]+([/?#]|$)')),
  add column image_source_url text check (image_source_url is null or (length(image_source_url) <= 2048 and image_source_url ~* '^https://[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^[:space:][:cntrl:]\\]*)?$' and image_source_url !~* '^https://([0-9]+\.)+[0-9]+([/?#]|$)')),
  add column image_credit text check (image_credit is null or length(btrim(image_credit)) between 1 and 500),
  add column gift_recipient text check (gift_recipient is null or length(btrim(gift_recipient)) between 1 and 120),
  add constraint wish_image_attribution_consistent check (image_url is not null or (image_source_url is null and image_credit is null));

grant insert (product_url,store_name,image_url,image_source_url,image_credit,gift_recipient),
  update (product_url,store_name,image_url,image_source_url,image_credit,gift_recipient)
  on public.wishes to authenticated;

-- Preserva o desejo e suas referências financeiras no backup que já existe.
create or replace function private.create_weekly_finance_backups() returns void language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare o public.owners%rowtype; payload jsonb;
begin
 for o in select * from public.owners loop
  payload=jsonb_build_object(
    'owner',to_jsonb(o),
    'transactions',coalesce((select jsonb_agg(to_jsonb(x)) from public.transactions x where x.owner_id=o.id),'[]'::jsonb),
    'obligations',coalesce((select jsonb_agg(to_jsonb(x)) from public.obligations x where x.owner_id=o.id),'[]'::jsonb),
    'cards',coalesce((select jsonb_agg(to_jsonb(x)) from public.cards x where x.owner_id=o.id),'[]'::jsonb),
    'card_purchases',coalesce((select jsonb_agg(to_jsonb(x)) from public.card_purchases x where x.owner_id=o.id),'[]'::jsonb),
    'subscriptions',coalesce((select jsonb_agg(to_jsonb(x)) from public.subscriptions x where x.owner_id=o.id),'[]'::jsonb),
    'subscription_charges',coalesce((select jsonb_agg(to_jsonb(x)) from public.subscription_charges x where x.owner_id=o.id),'[]'::jsonb),
    'investments',coalesce((select jsonb_agg(to_jsonb(x)) from public.investments x where x.owner_id=o.id),'[]'::jsonb),
    'investment_snapshots',coalesce((select jsonb_agg(to_jsonb(x)) from public.investment_snapshots x where x.owner_id=o.id),'[]'::jsonb),
    'salary_settings',coalesce((select jsonb_agg(to_jsonb(x)) from public.salary_settings x where x.owner_id=o.id),'[]'::jsonb),
    'salary_events',coalesce((select jsonb_agg(to_jsonb(x)) from public.salary_events x where x.owner_id=o.id),'[]'::jsonb),
    'custom_modules',coalesce((select jsonb_agg(to_jsonb(x)) from public.custom_modules x where x.owner_id=o.id),'[]'::jsonb),
    'custom_module_entries',coalesce((select jsonb_agg(to_jsonb(x)) from public.custom_module_entries x where x.owner_id=o.id),'[]'::jsonb),
    'reserve_contributions',coalesce((select jsonb_agg(to_jsonb(x)) from public.reserve_contributions x where x.owner_id=o.id),'[]'::jsonb),
    'wishes',coalesce((select jsonb_agg(to_jsonb(x)) from public.wishes x where x.owner_id=o.id),'[]'::jsonb)
  );
  insert into public.finance_backups(owner_id,backup_date,snapshot,checksum) values(o.id,current_date,payload,md5(payload::text)) on conflict(owner_id,backup_date) do update set snapshot=excluded.snapshot,checksum=excluded.checksum,created_at=now();
 end loop;
end $$;
revoke all on function private.create_weekly_finance_backups() from public,anon,authenticated;
