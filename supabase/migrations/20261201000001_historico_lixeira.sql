-- Luminy · Histórico (quem mudou o quê e quando) e Lixeira (o que foi excluído fica 30 dias e pode voltar)
-- Sem chave estrangeira para clientes de propósito: se um cliente inteiro for apagado, nada aqui atrapalha.

create table public.historico (
  id bigint generated always as identity primary key,
  cliente_id uuid not null,
  tabela text not null,
  registro_id text not null,
  titulo text,
  acao text not null check (acao in ('criou', 'mudou', 'excluiu', 'restaurou')),
  mudancas jsonb not null default '{}',      -- {campo: [antes, depois]}
  restrito boolean not null default false,   -- financeiro, contratos, reunião restrita: só administradores
  usuario_id uuid,
  em timestamptz not null default now()
);
create index on public.historico (cliente_id, em desc);
create index on public.historico (tabela, registro_id);
alter table public.historico enable row level security;
create policy historico_ver on public.historico for select to authenticated
  using (eh_membro_cliente(cliente_id) and (not restrito or eh_admin_cliente(cliente_id)));

create table public.lixeira (
  id bigint generated always as identity primary key,
  cliente_id uuid,                           -- null = coisa pessoal (tarefa)
  dono_id uuid,                              -- tarefas pessoais: só o dono vê
  tabela text not null,
  registro_id text not null,
  titulo text,
  registro jsonb not null,
  pai_tabela text,                           -- itens que foram junto (comentários de um card, interações de uma empresa…)
  pai_id text,
  restrito boolean not null default false,
  apagado_por uuid,
  apagado_em timestamptz not null default now()
);
create index on public.lixeira (cliente_id, apagado_em desc);
create index on public.lixeira (pai_tabela, pai_id);
alter table public.lixeira enable row level security;
create policy lixeira_ver on public.lixeira for select to authenticated
  using (pai_id is null and (
    (cliente_id is null and dono_id = auth.uid())
    or (cliente_id is not null and eh_membro_cliente(cliente_id) and (not restrito or eh_admin_cliente(cliente_id)))));

-- Contexto de cada registro: cliente, título e se é restrito
create or replace function public.contexto_registro(p_tabela text, r jsonb, out cliente uuid, out titulo text, out restrito boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_tabela = 'cards' then select q.cliente_id into cliente from quadros q where q.id = (r->>'quadro_id')::uuid;
  elsif r ? 'cliente_id' then cliente := (r->>'cliente_id')::uuid; end if;
  titulo := left(coalesce(case when p_tabela = 'ordens_servico' then 'OS ' || (r->>'numero') || ': ' || (r->>'titulo') end,
    r->>'titulo', r->>'nome', r->>'descricao', r->>'referente', case when r ? 'numero' then 'Nota ' || (r->>'numero') end, 'Sem título'), 140);
  restrito := p_tabela in ('lancamentos', 'contratos', 'notas_fiscais', 'fornecedores', 'orcamentos') or coalesce((r->>'restrita')::boolean, false);
end $$;

create or replace function public.tg_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  novo jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  velho jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  ctx record; mud jsonb := '{}'; k text; a jsonb; d jsonb;
  ignorar text[] := array['atualizado_em', 'posicao', 'criado_em', 'id'];
  chaves_insert text[] := array['responsaveis', 'responsavel_id', 'participantes', 'coluna_id', 'situacao', 'status', 'prazo', 'valor'];
begin
  select * into ctx from contexto_registro(tg_table_name, coalesce(novo, velho));
  if ctx.cliente is null then return null; end if;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(novo) loop
      continue when k = any (ignorar);
      a := velho->k; d := novo->k;
      continue when a is not distinct from d;
      if jsonb_typeof(d) = 'string' and length(d #>> '{}') > 80 then d := to_jsonb(left(d #>> '{}', 80) || '…'); a := 'null'; end if;
      if jsonb_typeof(d) in ('array', 'object') and k not in ('responsaveis', 'participantes', 'redes', 'esquecidos') then a := 'null'; d := '"alterado"'; end if;
      mud := mud || jsonb_build_object(k, jsonb_build_array(a, d));
    end loop;
    if mud = '{}' then return null; end if;
  elsif tg_op = 'INSERT' then
    foreach k in array chaves_insert loop
      if novo ? k and novo->k is not null and novo->k <> 'null'::jsonb and novo->k <> '[]'::jsonb then mud := mud || jsonb_build_object(k, jsonb_build_array(null, novo->k)); end if;
    end loop;
  end if;
  insert into historico (cliente_id, tabela, registro_id, titulo, acao, mudancas, restrito, usuario_id)
  values (ctx.cliente, tg_table_name, coalesce(novo, velho)->>'id', ctx.titulo,
    case when tg_op = 'INSERT' and current_setting('luminy.restaurando', true) = '1' then 'restaurou'
         when tg_op = 'INSERT' then 'criou' when tg_op = 'UPDATE' then 'mudou' else 'excluiu' end,
    mud, ctx.restrito, auth.uid());
  return null;
end $$;

create or replace function public.tg_lixeira() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(old); ctx record; pai_tab text := tg_argv[0]; pai_col text := tg_argv[1]; pai_existe boolean;
begin
  delete from lixeira where apagado_em < now() - interval '30 days';
  if pai_tab is not null then
    -- Item de dentro (comentário, interação…): só guarda quando foi junto com o "pai"
    execute format('select exists (select 1 from public.%I where id = $1)', pai_tab) into pai_existe using (r->>pai_col)::uuid;
    if pai_existe then return null; end if;
    select * into ctx from contexto_registro(tg_table_name, r);
    insert into lixeira (cliente_id, tabela, registro_id, titulo, registro, pai_tabela, pai_id, apagado_por)
    values (ctx.cliente, tg_table_name, r->>'id', ctx.titulo, r, pai_tab, r->>pai_col, auth.uid());
    return null;
  end if;
  select * into ctx from contexto_registro(tg_table_name, r);
  if tg_table_name = 'tarefas' then
    insert into lixeira (dono_id, tabela, registro_id, titulo, registro, apagado_por) values ((r->>'dono_id')::uuid, 'tarefas', r->>'id', ctx.titulo, r, auth.uid());
  elsif ctx.cliente is not null then
    insert into lixeira (cliente_id, tabela, registro_id, titulo, registro, restrito, apagado_por) values (ctx.cliente, tg_table_name, r->>'id', ctx.titulo, r, ctx.restrito, auth.uid());
  end if;
  return null;
end $$;

-- Liga o histórico e a lixeira nas tabelas principais
do $$
declare t text;
begin
  foreach t in array array['cards', 'ordens_servico', 'demandas', 'empresas', 'reunioes', 'pautas', 'estoque_itens', 'lancamentos', 'contratos', 'notas_fiscais', 'fornecedores', 'orcamentos', 'eventos'] loop
    execute format('create trigger historico after insert or update or delete on public.%I for each row execute function public.tg_historico()', t);
  end loop;
  foreach t in array array['cards', 'ordens_servico', 'demandas', 'empresas', 'reunioes', 'pautas', 'lancamentos', 'contratos', 'notas_fiscais', 'fornecedores', 'orcamentos', 'eventos', 'tarefas'] loop
    execute format('create trigger lixeira after delete on public.%I for each row execute function public.tg_lixeira()', t);
  end loop;
end $$;
create trigger lixeira after delete on public.card_comentarios for each row execute function public.tg_lixeira('cards', 'card_id');
create trigger lixeira after delete on public.aprovacoes for each row execute function public.tg_lixeira('cards', 'card_id');
create trigger lixeira after delete on public.contatos_empresa for each row execute function public.tg_lixeira('empresas', 'empresa_id');
create trigger lixeira after delete on public.interacoes for each row execute function public.tg_lixeira('empresas', 'empresa_id');
create trigger lixeira after delete on public.os_eventos for each row execute function public.tg_lixeira('ordens_servico', 'os_id');
create trigger lixeira after delete on public.demanda_eventos for each row execute function public.tg_lixeira('demandas', 'demanda_id');
create trigger lixeira after delete on public.cotacoes for each row execute function public.tg_lixeira('orcamentos', 'orcamento_id');

-- Restaurar: confere a permissão, devolve o registro e o que foi junto, e tira da lixeira
create or replace function public.restaurar(p_id bigint) returns text
language plpgsql security definer set search_path = public as $$
declare l lixeira; f lixeira; ordem text[] := array['contatos_empresa', 'interacoes', 'card_comentarios', 'aprovacoes', 'os_eventos', 'demanda_eventos', 'cotacoes'];
begin
  select * into l from lixeira where id = p_id and pai_id is null;
  if l.id is null then raise exception 'Item não encontrado na lixeira (pode ter passado dos 30 dias).'; end if;
  if l.cliente_id is null then
    if l.dono_id is distinct from auth.uid() then raise exception 'Sem permissão para restaurar este item.'; end if;
  elsif not eh_membro_cliente(l.cliente_id) or (l.restrito and not eh_admin_cliente(l.cliente_id)) then
    raise exception 'Sem permissão para restaurar este item.';
  end if;
  perform set_config('luminy.restaurando', '1', true);
  begin
    execute format('insert into public.%I overriding system value select * from jsonb_populate_record(null::public.%I, $1)', l.tabela, l.tabela) using l.registro;
  exception
    when unique_violation then raise exception 'Já existe um registro igual (talvez ele já tenha sido restaurado ou recriado).';
    when foreign_key_violation then raise exception 'Não dá para restaurar: algo de que ele dependia também foi excluído (por exemplo, a coluna do Kanban ou o fornecedor).';
  end;
  for f in select * from lixeira where pai_tabela = l.tabela and pai_id = l.registro_id
           order by array_position(ordem, tabela), apagado_em loop
    begin
      execute format('insert into public.%I overriding system value select * from jsonb_populate_record(null::public.%I, $1)', f.tabela, f.tabela) using f.registro;
    exception when others then null;  -- um comentário que não volta não impede o resto
    end;
    delete from lixeira where id = f.id;
  end loop;
  delete from lixeira where id = l.id;
  perform set_config('luminy.restaurando', '', true);
  return l.titulo;
end $$;
grant execute on function public.restaurar(bigint) to authenticated;

-- Excluir de vez (só administradores; tarefas pessoais, o dono)
create or replace function public.apagar_da_lixeira(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare l lixeira;
begin
  select * into l from lixeira where id = p_id;
  if l.id is null then return; end if;
  if (l.cliente_id is null and l.dono_id = auth.uid()) or (l.cliente_id is not null and eh_admin_cliente(l.cliente_id)) then
    delete from lixeira where pai_tabela = l.tabela and pai_id = l.registro_id;
    delete from lixeira where id = l.id;
  else raise exception 'Só administradores excluem de vez.'; end if;
end $$;
grant execute on function public.apagar_da_lixeira(bigint) to authenticated;
