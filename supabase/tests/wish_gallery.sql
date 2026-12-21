begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','__OWNER_A__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_A__","is_anonymous":false}',true);

do $$
declare w uuid := 'c62f941e-1242-4bb5-964e-d12b22da2551';
begin
  insert into public.wishes(id,owner_id,description,estimated_amount,product_url,store_name,image_url,gift_recipient)
  values(w,'__OWNER_A__','Teste vitrine',42,'https://loja.example/produto','Loja','https://loja.example/produto.jpg','Ana');
  if not exists (select 1 from public.wishes where id=w and gift_recipient='Ana' and store_name='Loja') then raise exception 'Metadados não persistidos'; end if;
  update public.wishes set gift_recipient=null where id=w;
  if exists(select 1 from public.wishes where id=w and gift_recipient is not null) then raise exception 'Destinatário não foi limpo'; end if;
  begin
    update public.wishes set image_url='javascript:alert(1)' where id=w;
    raise exception 'URL ativa aceita';
  exception when check_violation then null; end;
  begin
    update public.wishes set gift_recipient=' ' where id=w;
    raise exception 'Destinatário vazio aceito';
  exception when check_violation then null; end;
  begin
    update public.wishes set payment_method='pix' where id=w;
    raise exception 'Cliente pode marcar compra sem RPC';
  exception when insufficient_privilege then null; end;
  update public.wishes set gift_recipient='Ana' where id=w;
  perform public.record_wish_purchase(w,'pix','cash',null,null,(now() at time zone 'America/Sao_Paulo')::date,42,1);
  update public.wishes set gift_recipient='Outra pessoa' where id=w;
  if not exists(select 1 from public.wishes where id=w and payment_method='pix' and gift_recipient='Ana' and purchase_amount=42) then raise exception 'Compra ou histórico alterado'; end if;
end $$;

select set_config('request.jwt.claim.sub','__OWNER_B__',true);
select set_config('request.jwt.claims','{"sub":"__OWNER_B__","is_anonymous":false}',true);
do $$ begin
  if exists(select 1 from public.wishes where id='c62f941e-1242-4bb5-964e-d12b22da2551') then raise exception 'Desejo de outro usuário visível'; end if;
  update public.wishes set gift_recipient='Outra pessoa' where id='c62f941e-1242-4bb5-964e-d12b22da2551';
  if found then raise exception 'Desejo de outro usuário alterado'; end if;
end $$;
reset role;
select private.create_weekly_finance_backups();
do $$ begin
  if not exists(select 1 from public.finance_backups where owner_id='__OWNER_A__' and backup_date=current_date
    and snapshot->'wishes' @> '[{"id":"c62f941e-1242-4bb5-964e-d12b22da2551","gift_recipient":"Ana","payment_method":"pix"}]') then raise exception 'Backup não preservou desejo e destinatário'; end if;
end $$;
rollback;
