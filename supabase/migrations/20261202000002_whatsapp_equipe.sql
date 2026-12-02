-- Responder no WhatsApp é trabalho da equipe toda (inclusive jovens aprendizes).
-- Continuam só para administradores: números, respostas prontas e disparos. A lista de leads segue restrita.
drop policy if exists wa_numeros_ver on public.whatsapp_numeros;
create policy wa_numeros_ver on public.whatsapp_numeros for select to authenticated using (eh_membro_cliente(cliente_id));

drop policy if exists wa_contatos_equipe on public.whatsapp_contatos;
create policy wa_contatos_equipe on public.whatsapp_contatos for all to authenticated
  using (eh_membro_cliente(cliente_id)) with check (eh_membro_cliente(cliente_id));

drop policy if exists wa_conversas_equipe on public.whatsapp_conversas;
create policy wa_conversas_equipe on public.whatsapp_conversas for all to authenticated
  using (eh_membro_cliente(cliente_id)) with check (eh_membro_cliente(cliente_id));

drop policy if exists wa_mensagens_ver on public.whatsapp_mensagens;
create policy wa_mensagens_ver on public.whatsapp_mensagens for select to authenticated using (eh_membro_cliente(cliente_id));

drop policy if exists wa_mensagens_escrever on public.whatsapp_mensagens;
create policy wa_mensagens_escrever on public.whatsapp_mensagens for insert to authenticated
  with check (eh_membro_cliente(cliente_id) and direcao in ('saida', 'nota') and status = 'pendente' and autor_id = auth.uid() and disparo_id is null
    and exists (select 1 from whatsapp_conversas c where c.id = conversa_id and c.cliente_id = whatsapp_mensagens.cliente_id));

drop policy if exists wa_respostas_ver on public.whatsapp_respostas;
create policy wa_respostas_ver on public.whatsapp_respostas for select to authenticated using (eh_membro_cliente(cliente_id));

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute 'drop policy if exists wa_arquivos_ver on storage.objects';
    execute 'drop policy if exists wa_arquivos_enviar on storage.objects';
    execute $p$ create policy wa_arquivos_ver on storage.objects for select to authenticated
      using (bucket_id = 'whatsapp' and public.eh_membro_cliente(((storage.foldername(name))[1])::uuid)) $p$;
    execute $p$ create policy wa_arquivos_enviar on storage.objects for insert to authenticated
      with check (bucket_id = 'whatsapp' and public.eh_membro_cliente(((storage.foldername(name))[1])::uuid)) $p$;
  end if;
end $$;

-- Limite de disparos por número (por hora e por 24h), para não arriscar bloqueio do WhatsApp.
-- Número novo na API começa podendo falar com 250 pessoas novas por dia; por isso o padrão.
alter table public.whatsapp_numeros
  add column if not exists limite_hora int not null default 60 check (limite_hora between 1 and 10000),
  add column if not exists limite_dia int not null default 250 check (limite_dia between 1 and 100000);

-- Quantas mensagens de disparo o número mandou na última hora e nas últimas 24h, e quando libera de novo
create or replace function public.wa_uso_disparos(p_numero uuid)
returns table (hora int, dia int, libera_hora timestamptz, libera_dia timestamptz)
language sql stable security invoker set search_path = public as $$
  with m as (
    select me.em from whatsapp_mensagens me join whatsapp_disparos d on d.id = me.disparo_id
     where d.numero_id = p_numero and me.status <> 'erro' and me.em > now() - interval '24 hours'
  )
  select (select count(*)::int from m where em > now() - interval '1 hour'),
         (select count(*)::int from m),
         (select min(em) + interval '1 hour' from m where em > now() - interval '1 hour'),
         (select min(em) + interval '24 hours' from m);
$$;
grant execute on function public.wa_uso_disparos(uuid) to authenticated;
