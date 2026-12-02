import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Check, CheckCheck, Clock, FileText, Image as ImageIcon, Lock, MessageCirclePlus, Paperclip, Search, Send, StickyNote, Tag, User, X, Zap,
} from 'lucide-react'
import { Botao } from '../../components/ui'
import { Janela } from '../../components/Janela'
import { Selecao } from '../../components/Selecao'
import { useSessao } from '../../lib/sessao'
import { supabase } from '../../lib/supabase'
import { listarPessoas, type Pessoa } from '../../lib/kanban'
import { listarEmpresas, type Empresa } from '../../lib/parcerias'
import {
  atualizarContato, atualizarConversa, enviarMensagem, janelaAberta, linkArquivo, listarConversas, listarMensagens, listarNumeros, listarRespostas, novaConversa, telefoneBonito,
  type Conversa, type Mensagem, type Numero, type Resposta,
} from '../../lib/whatsapp'
import { FotoPessoa } from '../kanban/Pessoas'
import { AbasWhatsApp } from './AbasWhatsApp'
import './whatsapp.css'

type Filtro = 'abertas' | 'minhas' | 'nao_lidas' | 'resolvidas'
const hora = (iso: string | null, agora: number) => {
  if (!iso) return ''
  const d = new Date(iso); const dias = Math.round((new Date(new Date(agora).toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000)
  return dias === 0 ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : dias === 1 ? 'ontem' : dias < 7 ? d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '') : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}
const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

/** Caixa de entrada: as conversas dos números do marketing juntas, com a etiqueta de qual número veio cada uma. */
export function Conversas() {
  const { cliente, usuario } = useSessao()
  const eu = supabase ? usuario.id : 'p1'
  const [params, setParams] = useSearchParams()
  const [numeros, setNumeros] = useState<Numero[]>([])
  const [conversas, setConversas] = useState<Conversa[] | null>(null)
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [respostas, setRespostas] = useState<Resposta[]>([])
  const [filtroNumero, setFiltroNumero] = useState<string>('')
  const [filtro, setFiltro] = useState<Filtro>('abertas')
  const [busca, setBusca] = useState('')
  const [nova, setNova] = useState(false)
  const [agora, setAgora] = useState(() => Date.now())
  const aberta = params.get('c')

  const carregar = useCallback(async () => {
    if (!cliente) return
    const [n, c] = await Promise.all([listarNumeros(cliente.id).catch(() => []), listarConversas(cliente.id).catch(() => [])])
    setNumeros(n); setConversas(c); setAgora(Date.now())
  }, [cliente])
  useEffect(() => {
    void Promise.resolve().then(carregar)
    if (!cliente) return
    void Promise.all([listarPessoas(cliente.id).catch(() => []), listarEmpresas(cliente.id).then((r) => r.empresas).catch(() => []), listarRespostas(cliente.id).catch(() => [])])
      .then(([p, e, r]) => { setPessoas(p); setEmpresas(e); setRespostas(r) })
    // Atualiza sozinho a cada 5 segundos enquanto a aba estiver aberta
    const t = setInterval(() => { if (document.visibilityState === 'visible') void carregar() }, 5000)
    return () => clearInterval(t)
  }, [carregar, cliente])

  const termo = busca.trim().toLowerCase()
  const lista = useMemo(() => (conversas ?? []).filter((c) => {
    if (filtroNumero && c.numero_id !== filtroNumero) return false
    if (termo) return [c.contato.nome, c.contato.telefone, c.ultima_mensagem, ...c.etiquetas].some((x) => x?.toLowerCase().includes(termo))
    if (filtro === 'resolvidas') return c.situacao === 'resolvida'
    if (c.situacao === 'resolvida') return false
    if (filtro === 'minhas') return c.responsavel_id === eu
    if (filtro === 'nao_lidas') return c.nao_lidas > 0
    return true
  }), [conversas, filtroNumero, filtro, termo, eu])
  const conversa = (conversas ?? []).find((c) => c.id === aberta) ?? null
  const numero = (id: string) => numeros.find((n) => n.id === id)
  const contar = (f: Filtro) => (conversas ?? []).filter((c) => (!filtroNumero || c.numero_id === filtroNumero) && (f === 'resolvidas' ? c.situacao === 'resolvida' : c.situacao === 'aberta' && (f === 'abertas' || (f === 'minhas' ? c.responsavel_id === eu : c.nao_lidas > 0)))).length

  if (!cliente) return <div className="corpo"><h2>WhatsApp</h2><p className="texto-2">Crie um cliente primeiro.</p></div>
  const algumConectado = numeros.some((n) => n.situacao === 'conectado')

  return (
    <div className="corpo wa">
      <AbasWhatsApp />
      {!algumConectado && numeros.length > 0 && (
        <p className="faixa-dica"><AlertTriangle size={15} /><span>Os números ainda não estão ligados ao WhatsApp oficial. Por enquanto, as conversas abaixo são de exemplo e as mensagens não saem. <Link to="/whatsapp/configurar">Ver como conectar</Link></span></p>
      )}
      <div className="wa-numeros" role="group" aria-label="Filtrar por número">
        <button type="button" className={`wa-numero-chip${!filtroNumero ? ' ativo' : ''}`} onClick={() => setFiltroNumero('')}>Todos os números</button>
        {numeros.map((n) => {
          const nl = (conversas ?? []).filter((c) => c.numero_id === n.id && c.nao_lidas > 0).length
          return (
            <button key={n.id} type="button" className={`wa-numero-chip${filtroNumero === n.id ? ' ativo' : ''}`} style={{ '--cor': n.cor } as React.CSSProperties} onClick={() => setFiltroNumero(filtroNumero === n.id ? '' : n.id)}>
              <i /> {n.nome}{nl > 0 && <b>{nl}</b>}
            </button>
          )
        })}
      </div>

      <div className={`wa-corpo${conversa ? ' com-conversa' : ''}`}>
        <aside className="wa-lista">
          <div className="wa-lista__topo">
            <label className="wa-busca"><Search size={15} aria-hidden /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, telefone, mensagem" aria-label="Buscar conversas" /></label>
            <button type="button" className="icone-botao" title="Nova conversa" aria-label="Nova conversa" onClick={() => setNova(true)}><MessageCirclePlus size={17} /></button>
          </div>
          {!termo && (
            <div className="wa-filtros" role="radiogroup" aria-label="Mostrar">
              {([['abertas', 'Abertas'], ['nao_lidas', 'Não lidas'], ['minhas', 'Minhas'], ['resolvidas', 'Resolvidas']] as [Filtro, string][]).map(([f, r]) => (
                <button key={f} type="button" role="radio" aria-checked={filtro === f} className={filtro === f ? 'marcado' : ''} onClick={() => setFiltro(f)}>{r} <span>{contar(f)}</span></button>
              ))}
            </div>
          )}
          {conversas === null ? <p className="pequeno" style={{ padding: 12 }}>Carregando…</p> : lista.length === 0 ? (
            <p className="wa-lista__vazio">{termo ? 'Nada encontrado.' : filtro === 'nao_lidas' ? 'Nenhuma mensagem esperando resposta. 🎉' : 'Nenhuma conversa aqui.'}</p>
          ) : (
            <ul>{lista.map((c) => {
              const n = numero(c.numero_id); const resp = pessoas.find((p) => p.usuario_id === c.responsavel_id)
              const nome = c.contato.nome ?? telefoneBonito(c.contato.telefone)
              return (
                <li key={c.id}>
                  <button type="button" className={`wa-item${aberta === c.id ? ' ativo' : ''}${c.nao_lidas ? ' nao-lida' : ''}`} onClick={() => setParams({ c: c.id }, { replace: true })}>
                    <span className="wa-avatar" style={{ background: n?.cor }}>{c.contato.nome ? iniciais(c.contato.nome) : <User size={16} />}</span>
                    <span className="wa-item__texto">
                      <span className="wa-item__linha"><strong>{nome}</strong><small>{hora(c.ultima_em, agora)}</small></span>
                      <span className="wa-item__linha"><span className="wa-item__previa">{c.ultima_mensagem ?? 'Sem mensagens ainda'}</span>{c.nao_lidas > 0 && <b className="wa-item__conta">{c.nao_lidas}</b>}</span>
                      <span className="wa-item__meta">
                        <span className="wa-tag-numero" style={{ '--cor': n?.cor } as React.CSSProperties}>{n?.nome}</span>
                        {c.etiquetas.slice(0, 2).map((e) => <span key={e} className="wa-tag">{e}</span>)}
                        {resp && <FotoPessoa pessoa={resp} tamanho={18} />}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}</ul>
          )}
        </aside>

        {conversa ? (
          <Chat key={conversa.id} conversa={conversa} numero={numero(conversa.numero_id)} pessoas={pessoas} empresas={empresas} respostas={respostas} eu={eu}
            onVoltar={() => setParams({}, { replace: true })} onMudou={carregar} />
        ) : (
          <section className="wa-vazio"><MessageCirclePlus size={40} /><h3>Escolha uma conversa</h3><p className="texto-2">As mensagens dos {numeros.length} números do marketing chegam todas aqui. Cada conversa mostra de qual número veio.</p></section>
        )}
      </div>

      {nova && <NovaConversa numeros={numeros} onFechar={() => setNova(false)} onCriar={async (n, t, nome) => { const id = await novaConversa(n, t, nome); setNova(false); await carregar(); setParams({ c: id }, { replace: true }) }} />}
    </div>
  )
}

function Chat({ conversa: c, numero, pessoas, empresas, respostas, eu, onVoltar, onMudou }: {
  conversa: Conversa; numero?: Numero; pessoas: Pessoa[]; empresas: Empresa[]; respostas: Resposta[]; eu: string; onVoltar: () => void; onMudou: () => Promise<void>
}) {
  const [mensagens, setMensagens] = useState<Mensagem[] | null>(null)
  const [texto, setTexto] = useState('')
  const [nota, setNota] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [painel, setPainel] = useState(() => window.matchMedia('(min-width: 1181px)').matches)
  const [agora] = useState(() => Date.now())
  const fim = useRef<HTMLDivElement>(null)
  const arquivo = useRef<HTMLInputElement>(null)
  const nomeContato = c.contato.nome ?? telefoneBonito(c.contato.telefone)
  const aberta24h = janelaAberta(c, agora) || numero?.situacao !== 'conectado'
  const sugestoes = texto.startsWith('/') ? respostas.filter((r) => r.atalho.startsWith(texto.slice(1).toLowerCase())) : []

  const carregar = useCallback(async () => { setMensagens(await listarMensagens(c.id).catch(() => [])) }, [c.id])
  useEffect(() => {
    void Promise.resolve().then(carregar)
    if (c.nao_lidas) void atualizarConversa(c.id, { nao_lidas: 0 }).then(onMudou)
    const t = setInterval(() => { if (document.visibilityState === 'visible') void carregar() }, 4000)
    return () => clearInterval(t)
  }, [c.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }) }, [mensagens?.length])

  async function mandar(arq?: File) {
    if (!texto.trim() && !arq) return
    setEnviando(true); setErro(null)
    try { await enviarMensagem(c, { texto, arquivo: arq, nota }, eu); setTexto(''); await carregar(); await onMudou() }
    catch (e) { setErro((e as Error).message) }
    setEnviando(false)
  }
  const nome = (id: string | null) => pessoas.find((p) => p.usuario_id === id)?.nome.split(' ')[0] ?? ''

  return (
    <>
      <section className="wa-chat">
        <header className="wa-chat__topo">
          <button type="button" className="icone-botao wa-voltar" aria-label="Voltar" onClick={onVoltar}><ArrowLeft size={18} /></button>
          <span className="wa-avatar" style={{ background: numero?.cor }}>{c.contato.nome ? iniciais(c.contato.nome) : <User size={16} />}</span>
          <div className="wa-chat__quem"><strong>{nomeContato}</strong><small>{telefoneBonito(c.contato.telefone)} · pelo <b style={{ color: numero?.cor }}>{numero?.nome}</b></small></div>
          {c.situacao === 'aberta'
            ? <Botao variante="secundario" icone={<CheckCheck size={15} />} onClick={() => void atualizarConversa(c.id, { situacao: 'resolvida' }).then(onMudou)}>Resolver</Botao>
            : <Botao variante="secundario" onClick={() => void atualizarConversa(c.id, { situacao: 'aberta' }).then(onMudou)}>Reabrir</Botao>}
          <button type="button" className="icone-botao" aria-label="Detalhes do contato" aria-pressed={painel} onClick={() => setPainel(!painel)}><User size={17} /></button>
        </header>
        <div className="wa-chat__mensagens">
          {mensagens === null ? <p className="pequeno">Carregando…</p> : mensagens.map((m, i) => {
            const dia = new Date(m.em).toDateString()
            const novoDia = i === 0 || new Date(mensagens[i - 1].em).toDateString() !== dia
            return (
              <div key={m.id} className="wa-msg-caixa">
                {novoDia && <span className="wa-dia">{new Date(m.em).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}
                <div className={`wa-msg wa-msg--${m.direcao}${m.status === 'erro' ? ' erro' : ''}`}>
                  {m.direcao === 'nota' && <span className="wa-msg__nota"><Lock size={11} /> Nota interna · {nome(m.autor_id)}</span>}
                  {m.direcao === 'saida' && m.autor_id && <span className="wa-msg__autor">{nome(m.autor_id)}</span>}
                  {m.midia_path && <Midia m={m} />}
                  {m.texto && <p>{m.texto}</p>}
                  <span className="wa-msg__hora">{new Date(m.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    {m.direcao === 'saida' && (m.status === 'pendente' ? <Clock size={12} /> : m.status === 'erro' ? <AlertTriangle size={12} /> : m.status === 'enviada' ? <Check size={13} /> : <CheckCheck size={13} className={m.status === 'lida' ? 'lida' : ''} />)}</span>
                  {m.status === 'erro' && m.erro && <span className="wa-msg__erro">{m.erro}</span>}
                </div>
              </div>
            )
          })}
          <div ref={fim} />
        </div>
        <footer className={`wa-escrever${nota ? ' wa-escrever--nota' : ''}`}>
          {!aberta24h && !nota && <p className="wa-aviso24"><Clock size={14} /> Passou de 24 horas desde a última mensagem de {nomeContato.split(' ')[0]}. O WhatsApp só deixa mandar um modelo aprovado (pelo Disparo) ou uma nota interna.</p>}
          {sugestoes.length > 0 && (
            <ul className="wa-sugestoes">{sugestoes.map((r) => <li key={r.id}><button type="button" onClick={() => setTexto(r.texto)}><b>/{r.atalho}</b> {r.texto}</button></li>)}</ul>
          )}
          {erro && <p className="importar__erro">{erro}</p>}
          <div className="wa-escrever__linha">
            <button type="button" className={`icone-botao${nota ? ' ativo-nota' : ''}`} title={nota ? 'Escrevendo nota interna (o contato não vê)' : 'Escrever nota interna'} aria-pressed={nota} onClick={() => setNota(!nota)}><StickyNote size={17} /></button>
            {!nota && <button type="button" className="icone-botao" title="Anexar foto ou arquivo" aria-label="Anexar" disabled={!aberta24h} onClick={() => arquivo.current?.click()}><Paperclip size={17} /></button>}
            <textarea rows={1} value={texto} disabled={!aberta24h && !nota} placeholder={nota ? 'Nota interna: só a equipe vê' : 'Escreva uma mensagem (use / para respostas prontas)'} aria-label="Mensagem"
              onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (sugestoes.length === 1) setTexto(sugestoes[0].texto); else void mandar() } }} />
            <button type="button" className="wa-enviar" aria-label="Enviar" disabled={enviando || !texto.trim() || (!aberta24h && !nota)} onClick={() => void mandar()}>{nota ? <StickyNote size={17} /> : <Send size={17} />}</button>
          </div>
          <input ref={arquivo} type="file" hidden accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void mandar(f) }} />
        </footer>
      </section>
      {painel && <PainelContato conversa={c} numero={numero} pessoas={pessoas} empresas={empresas} onMudou={onMudou} />}
    </>
  )
}

function Midia({ m }: { m: Mensagem }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { if (m.midia_path) void linkArquivo(m.midia_path).then(setUrl) }, [m.midia_path])
  if (!url) return <span className="wa-midia wa-midia--arquivo">{m.tipo === 'imagem' ? <ImageIcon size={16} /> : <FileText size={16} />} Carregando…</span>
  if (m.tipo === 'imagem') return <a href={url} target="_blank" rel="noreferrer"><img className="wa-midia" src={url} alt="" /></a>
  if (m.tipo === 'video') return <video className="wa-midia" src={url} controls />
  if (m.tipo === 'audio') return <audio src={url} controls />
  return <a className="wa-midia wa-midia--arquivo" href={url} target="_blank" rel="noreferrer"><FileText size={16} /> {m.midia_nome ?? 'Arquivo'}</a>
}

function PainelContato({ conversa: c, numero, pessoas, empresas, onMudou }: { conversa: Conversa; numero?: Numero; pessoas: Pessoa[]; empresas: Empresa[]; onMudou: () => Promise<void> }) {
  const { acessoLeads } = useSessao()
  const [nome, setNome] = useState(c.contato.nome ?? '')
  const [etiqueta, setEtiqueta] = useState('')
  const salvarEtiquetas = (l: string[]) => void atualizarConversa(c.id, { etiquetas: l }).then(onMudou)
  return (
    <aside className="wa-painel">
      <div className="campo"><label htmlFor="wa-nome">Nome</label>
        <input id="wa-nome" className="entrada" value={nome} placeholder="Nome do contato" onChange={(e) => setNome(e.target.value)} onBlur={() => nome.trim() !== (c.contato.nome ?? '') && void atualizarContato(c.contato.id, { nome: nome.trim() || null }).then(onMudou)} /></div>
      <dl className="wa-dados">
        <dt>Telefone</dt><dd><a href={`tel:+${c.contato.telefone}`}>{telefoneBonito(c.contato.telefone)}</a></dd>
        <dt>Chegou pelo</dt><dd><span className="wa-tag-numero" style={{ '--cor': numero?.cor } as React.CSSProperties}>{numero?.nome}</span></dd>
      </dl>
      <div className="campo"><label htmlFor="wa-resp">Responsável</label>
        <Selecao id="wa-resp" valor={c.responsavel_id ?? ''} onMudar={(v) => void atualizarConversa(c.id, { responsavel_id: v || null }).then(onMudou)}
          opcoes={[{ valor: '', rotulo: 'Ninguém ainda' }, ...pessoas.map((p) => ({ valor: p.usuario_id, rotulo: p.nome }))]} /></div>
      <div className="campo"><span className="rotulo-campo">Etiquetas</span>
        <div className="wa-etiquetas">
          {c.etiquetas.map((e) => <span key={e} className="wa-tag">{e}<button type="button" aria-label={`Tirar ${e}`} onClick={() => salvarEtiquetas(c.etiquetas.filter((x) => x !== e))}><X size={11} /></button></span>)}
          <form onSubmit={(e) => { e.preventDefault(); const t = etiqueta.trim(); if (t && !c.etiquetas.includes(t)) salvarEtiquetas([...c.etiquetas, t]); setEtiqueta('') }}>
            <Tag size={12} /><input value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder="Nova etiqueta" aria-label="Nova etiqueta" />
          </form>
        </div>
      </div>
      <div className="campo"><span className="rotulo-campo">Ligado a</span>
        {c.contato.lead_id && acessoLeads ? <Link className="botao botao--secundario botao--mini" to={`/eventos/leads?lead=${c.contato.lead_id}`}><User size={14} /> Ver o lead</Link> : <span className="pequeno">{c.contato.lead_id ? 'É um lead das campanhas.' : 'Não é um lead das campanhas.'}</span>}
        <Selecao rotulo="Empresa" valor={c.contato.empresa_id ?? ''} onMudar={(v) => void atualizarContato(c.contato.id, { empresa_id: v || null }).then(onMudou)} busca={empresas.length > 6}
          opcoes={[{ valor: '', rotulo: 'Nenhuma empresa' }, ...empresas.map((e) => ({ valor: e.id, rotulo: e.nome }))]} />
        {c.contato.empresa_id && <Link className="pequeno" to={`/eventos/empresas/${c.contato.empresa_id}`}>Abrir empresa</Link>}
      </div>
      <label className="pauta-repetir-opcao">
        <input type="checkbox" checked={c.contato.aceita_disparos && !c.contato.descadastrado_em} disabled={!!c.contato.descadastrado_em}
          onChange={(e) => void atualizarContato(c.contato.id, { aceita_disparos: e.target.checked }).then(onMudou)} />
        <span><strong><Zap size={12} /> Aceita receber campanhas</strong><small>{c.contato.descadastrado_em ? 'Pediu para sair (respondeu SAIR). Não recebe mais disparos.' : 'Marque só se a pessoa pediu ou concordou (LGPD).'}</small></span>
      </label>
    </aside>
  )
}

function NovaConversa({ numeros, onFechar, onCriar }: { numeros: Numero[]; onFechar: () => void; onCriar: (numero: string, telefone: string, nome: string) => Promise<void> }) {
  const [numero, setNumero] = useState(numeros[0]?.id ?? '')
  const [telefone, setTelefone] = useState('')
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  return (
    <Janela titulo="Nova conversa" onFechar={onFechar} largura={460}>
      <form className="janela__corpo" onSubmit={(e) => {
        e.preventDefault(); if (telefone.replace(/\D/g, '').length < 10) { setErro('Informe o telefone com DDD.'); return }
        void onCriar(numero, telefone, nome).catch((x) => setErro((x as Error).message))
      }}>
        <div className="campo"><label htmlFor="nc-num">Mandar pelo número</label><Selecao id="nc-num" valor={numero} onMudar={setNumero} opcoes={numeros.map((n) => ({ valor: n.id, rotulo: n.nome, cor: n.cor }))} /></div>
        <div className="campo"><label htmlFor="nc-tel">WhatsApp do contato</label><input id="nc-tel" className="entrada" inputMode="tel" autoFocus value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(61) 99999-0000" /></div>
        <div className="campo"><label htmlFor="nc-nome">Nome (opcional)</label><input id="nc-nome" className="entrada" value={nome} onChange={(e) => setNome(e.target.value)} /></div>
        <p className="pequeno">Se a pessoa não mandou mensagem nas últimas 24 horas, o WhatsApp só deixa começar com um modelo aprovado.</p>
        {erro && <p className="importar__erro">{erro}</p>}
        <div className="linha" style={{ justifyContent: 'flex-end' }}><Botao type="button" variante="fantasma" onClick={onFechar}>Cancelar</Botao><Botao type="submit">Abrir conversa</Botao></div>
      </form>
    </Janela>
  )
}
