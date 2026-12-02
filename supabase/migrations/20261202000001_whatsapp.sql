-- Luminy · WhatsApp: os números do marketing numa caixa de entrada só, respostas pela equipe e disparos para quem aceitou.
-- Só quem tem acesso a leads vê (as conversas têm dados de pacientes). Números e disparos: administradores.
-- O recebimento e o envio de verdade passam pelo servidor do site (Cloudflare) ligado à API oficial do WhatsApp (Meta).

create table public.whatsapp_numeros (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  telefone text not null,
  cor text not null default '#12A15F',
  situacao text not null default 'aguardando' check (situacao in ('aguardando', 'conectado', 'desligado')),
  phone_number_id text unique,                      -- id do número na API da Meta (preenchido ao conectar)
  disparos boolean not null default false,          -- pode mandar mensagens em massa (no privado)
  criado_em timestamptz not null default now(),
  unique (cliente_id, telefone)
);

create table public.whatsapp_contatos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  telefone text not null,                           -- só dígitos, com DDI (ex.: 5561999990000)
  nome text,
  lead_id uuid references public.leads (id) on delete set null,
  empresa_id uuid references public.empresas (id) on delete set null,
  aceita_disparos boolean not null default false,   -- aceitou receber campanhas por aqui
  descadastrado_em timestamptz,                     -- pediu para não receber mais
  criado_em timestamptz not null default now(),
  unique (cliente_id, telefone)
);

create table public.whatsapp_conversas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  numero_id uuid not null references public.whatsapp_numeros (id) on delete cascade,
  contato_id uuid not null references public.whatsapp_contatos (id) on delete cascade,
  responsavel_id uuid references auth.users (id) on delete set null,
  situacao text not null default 'aberta' check (situacao in ('aberta', 'resolvida')),
  etiquetas text[] not null default '{}',
  ultima_mensagem text,
  ultima_em timestamptz,
  ultima_entrada_em timestamptz,                    -- última mensagem do contato (janela de 24h)
  nao_lidas int not null default 0,
  criado_em timestamptz not null default now(),
  unique (numero_id, contato_id)
);
create index on public.whatsapp_conversas (cliente_id, ultima_em desc);

create table public.whatsapp_mensagens (
  id uuid primary key default gen_random_uuid(),
  conversa_id uuid not null references public.whatsapp_conversas (id) on delete cascade,
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  direcao text not null check (direcao in ('entrada', 'saida', 'nota')),
  tipo text not null default 'texto' check (tipo in ('texto', 'imagem', 'documento', 'audio', 'video', 'modelo', 'outro')),
  texto text,
  midia_path text,
  midia_nome text,
  status text not null default 'pendente' check (status in ('pendente', 'enviada', 'entregue', 'lida', 'erro', 'recebida')),
  erro text,
  autor_id uuid default auth.uid() references auth.users (id),
  wa_id text unique,                                -- id da mensagem no WhatsApp
  disparo_id uuid,
  em timestamptz not null default now()
);
create index on public.whatsapp_mensagens (conversa_id, em);

create table public.whatsapp_respostas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  atalho text not null,
  texto text not null,
  unique (cliente_id, atalho)
);

create table public.whatsapp_disparos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  numero_id uuid not null references public.whatsapp_numeros (id) on delete cascade,
  nome text not null,
  modelo text not null,                             -- nome do modelo aprovado na Meta
  idioma text not null default 'pt_BR',
  texto text not null,                              -- como aparece (com {nome})
  publico jsonb not null default '{}',              -- {campanhas: [...], segmentos: [...], contatos: true}
  total int not null default 0,
  enviados int not null default 0,
  falhas int not null default 0,
  situacao text not null default 'rascunho' check (situacao in ('rascunho', 'enviando', 'concluido', 'cancelado')),
  agendado_para timestamptz,
  criado_por uuid not null default auth.uid() references auth.users (id),
  criado_em timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['whatsapp_numeros', 'whatsapp_contatos', 'whatsapp_conversas', 'whatsapp_mensagens', 'whatsapp_respostas', 'whatsapp_disparos'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
create policy wa_numeros_ver on public.whatsapp_numeros for select to authenticated using (pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id));
create policy wa_numeros_gerir on public.whatsapp_numeros for all to authenticated using (eh_admin_cliente(cliente_id)) with check (eh_admin_cliente(cliente_id));
create policy wa_contatos_equipe on public.whatsapp_contatos for all to authenticated
  using (pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id)) with check (pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id));
create policy wa_conversas_equipe on public.whatsapp_conversas for all to authenticated
  using (pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id)) with check (pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id));
create policy wa_mensagens_ver on public.whatsapp_mensagens for select to authenticated using (pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id));
-- A equipe só escreve mensagens de saída (pendentes) e notas internas; entrada e status vêm do servidor
create policy wa_mensagens_escrever on public.whatsapp_mensagens for insert to authenticated
  with check ((pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id)) and direcao in ('saida', 'nota') and status = 'pendente' and autor_id = auth.uid()
    and exists (select 1 from whatsapp_conversas c where c.id = conversa_id and c.cliente_id = whatsapp_mensagens.cliente_id));
create policy wa_respostas_ver on public.whatsapp_respostas for select to authenticated using (pode_ver_leads(cliente_id) or eh_admin_cliente(cliente_id));
create policy wa_respostas_gerir on public.whatsapp_respostas for all to authenticated using (eh_admin_cliente(cliente_id)) with check (eh_admin_cliente(cliente_id));
create policy wa_disparos_gerir on public.whatsapp_disparos for all to authenticated using (eh_admin_cliente(cliente_id)) with check (eh_admin_cliente(cliente_id));

-- Cada mensagem atualiza o resumo da conversa (e reabre quando o contato escreve de novo)
create or replace function public.tg_wa_mensagem() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.direcao = 'nota' then return null; end if;
  update whatsapp_conversas set
    ultima_mensagem = coalesce(new.texto, case new.tipo when 'imagem' then '📷 Foto' when 'documento' then '📎 ' || coalesce(new.midia_nome, 'Documento') when 'audio' then '🎤 Áudio' when 'video' then '🎬 Vídeo' else 'Mensagem' end),
    ultima_em = new.em,
    ultima_entrada_em = case when new.direcao = 'entrada' then new.em else ultima_entrada_em end,
    nao_lidas = case when new.direcao = 'entrada' then nao_lidas + 1 else 0 end,
    situacao = case when new.direcao = 'entrada' then 'aberta' else situacao end
  where id = new.conversa_id;
  return null;
end $$;
create trigger wa_mensagem after insert on public.whatsapp_mensagens for each row execute function public.tg_wa_mensagem();

-- Contato novo: liga sozinho ao lead com o mesmo WhatsApp
create or replace function public.tg_wa_contato() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.lead_id is null then
    select l.id into new.lead_id from leads l
     where l.cliente_id = new.cliente_id and l.whatsapp is not null
       and right(regexp_replace(l.whatsapp, '\D', '', 'g'), 10) = right(new.telefone, 10)
     order by l.criado_em desc limit 1;
    if new.nome is null and new.lead_id is not null then select nome into new.nome from leads where id = new.lead_id; end if;
  end if;
  return new;
end $$;
create trigger wa_contato before insert on public.whatsapp_contatos for each row execute function public.tg_wa_contato();

-- Abrir uma conversa (ou começar uma nova com um telefone)
create or replace function public.wa_abrir_conversa(p_numero uuid, p_telefone text, p_nome text default null) returns uuid
language plpgsql security invoker set search_path = public as $$
declare v_cliente uuid; v_contato uuid; v_conversa uuid; v_tel text := regexp_replace(p_telefone, '\D', '', 'g');
begin
  select cliente_id into v_cliente from whatsapp_numeros where id = p_numero;
  if v_cliente is null then raise exception 'Número não encontrado.'; end if;
  if length(v_tel) <= 11 then v_tel := '55' || v_tel; end if;
  insert into whatsapp_contatos (cliente_id, telefone, nome) values (v_cliente, v_tel, nullif(trim(p_nome), ''))
    on conflict (cliente_id, telefone) do update set nome = coalesce(whatsapp_contatos.nome, excluded.nome) returning id into v_contato;
  insert into whatsapp_conversas (cliente_id, numero_id, contato_id) values (v_cliente, p_numero, v_contato)
    on conflict (numero_id, contato_id) do update set situacao = whatsapp_conversas.situacao returning id into v_conversa;
  return v_conversa;
end $$;
grant execute on function public.wa_abrir_conversa(uuid, text, text) to authenticated;

-- Fotos, áudios e documentos das conversas: armazenamento PRIVADO, pasta por cliente
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('whatsapp', 'whatsapp', false, 104857600)
    on conflict (id) do update set public = false;
    execute $p$ create policy wa_arquivos_ver on storage.objects for select to authenticated
      using (bucket_id = 'whatsapp' and (public.pode_ver_leads(((storage.foldername(name))[1])::uuid) or public.eh_admin_cliente(((storage.foldername(name))[1])::uuid))) $p$;
    execute $p$ create policy wa_arquivos_enviar on storage.objects for insert to authenticated
      with check (bucket_id = 'whatsapp' and (public.pode_ver_leads(((storage.foldername(name))[1])::uuid) or public.eh_admin_cliente(((storage.foldername(name))[1])::uuid))) $p$;
  end if;
end $$;

-- Público de um disparo: quem aceitou campanhas (leads) ou aceitou pelo WhatsApp, sem os descadastrados
create or replace function public.wa_publico_disparo(p_disparo uuid)
returns table (telefone text, nome text) language sql stable security invoker set search_path = public as $$
  with d as (select * from whatsapp_disparos where id = p_disparo),
  brutos as (
    select case when length(regexp_replace(l.whatsapp, '\D', '', 'g')) <= 11 then '55' else '' end || regexp_replace(l.whatsapp, '\D', '', 'g') as telefone, l.nome
      from leads l, d
     where l.cliente_id = d.cliente_id and l.whatsapp is not null and l.aceite_campanhas_em is not null and l.descadastrado_em is null
       and (coalesce(jsonb_array_length(d.publico->'campanhas'), 0) = 0 or l.campanha_id::text in (select jsonb_array_elements_text(d.publico->'campanhas')))
       and (coalesce(jsonb_array_length(d.publico->'segmentos'), 0) = 0 or l.segmentos && array(select jsonb_array_elements_text(d.publico->'segmentos')))
    union
    select c.telefone, c.nome from whatsapp_contatos c, d
     where c.cliente_id = d.cliente_id and c.aceita_disparos and coalesce((d.publico->>'contatos')::boolean, true)
  )
  select distinct on (b.telefone) b.telefone, b.nome from brutos b, d
   where length(b.telefone) >= 12
     and not exists (select 1 from whatsapp_contatos c where c.cliente_id = d.cliente_id and c.telefone = b.telefone and c.descadastrado_em is not null)
   order by b.telefone;
$$;
grant execute on function public.wa_publico_disparo(uuid) to authenticated;
