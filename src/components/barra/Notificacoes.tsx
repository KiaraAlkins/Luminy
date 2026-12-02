import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, BadgeCheck, Bell, CalendarClock, CheckCheck, FileSignature, MessageCircle, Package, PenLine, UserPlus, Users } from 'lucide-react'
import { useSessao } from '../../lib/sessao'
import { supabase } from '../../lib/supabase'
import { listarAprovacoes } from '../../lib/aprovacoes'
import { listarLeads } from '../../lib/campanhas'
import { listarItens, situacao } from '../../lib/estoque'
import { carregarNegocios, situacaoContrato } from '../../lib/negocios'
import { meusItens } from '../../lib/tarefas'
import { TIPOS, listarHistorico, meAtribuiu } from '../../lib/atividade'
import { listarPessoas } from '../../lib/kanban'
import { naoLidas as whatsappNaoLidas } from '../../lib/whatsapp'

type Aviso = { id: string; icone: React.ElementType; cor: string; titulo: string; texto: string; em: string; link: string }
const SEMANA = 7 * 86_400_000
const chave = (cliente: string, eu: string) => `luminy.notificacoes.${cliente}.${eu}`
function lerLidas(k: string): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(k) ?? '[]') as string[]) } catch { return new Set() } }
function salvarLidas(k: string, s: Set<string>) { try { localStorage.setItem(k, JSON.stringify([...s].slice(-400))) } catch { /* sem armazenamento */ } }
function quando(iso: string, agora: number) {
  const m = Math.round((agora - new Date(iso).getTime()) / 60_000)
  if (m < 1) return 'agora'; if (m < 60) return `há ${m} min`; if (m < 1440) return `há ${Math.round(m / 60)} h`
  const d = Math.round(m / 1440); return d === 1 ? 'ontem' : `há ${d} dias`
}

/** Sininho: aprovações respondidas, coisas que puseram no seu nome, prazos de hoje, leads novos, estoque baixo e contratos a renovar. */
export function Notificacoes() {
  const { cliente, usuario, ehAdminCliente, acessoLeads } = useSessao()
  const eu = supabase ? usuario.id : 'p1'
  const navegar = useNavigate()
  const [avisos, setAvisos] = useState<Aviso[]>([])
  const [lidas, setLidas] = useState<Set<string>>(new Set())
  const [aberto, setAberto] = useState(false)
  const [agora, setAgora] = useState(() => Date.now())
  const botao = useRef<HTMLButtonElement>(null)
  const painel = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, right: 0 })
  const k = cliente ? chave(cliente.id, eu) : ''

  const carregar = useCallback(async () => {
    if (!cliente) { setAvisos([]); return }
    const c = cliente.id; const t = Date.now(); setAgora(t)
    const ok = <T,>(p: Promise<T>, v: T) => p.catch(() => v)
    const [apr, hist, pessoas, itens, leads, estoque, neg, wa] = await Promise.all([
      ok(listarAprovacoes(c), []), ok(listarHistorico(c, 200), []), ok(listarPessoas(c), []), ok(meusItens(eu), []),
      acessoLeads ? ok(listarLeads(c), []) : Promise.resolve([]), ok(listarItens(c).then((r) => r.ativos), []), ehAdminCliente ? ok(carregarNegocios(c), null) : Promise.resolve(null),
      acessoLeads ? ok(whatsappNaoLidas(c), { conversas: 0, ultima: null }) : Promise.resolve({ conversas: 0, ultima: null }),
    ])
    const nome = (id: string | null) => pessoas.find((p) => p.usuario_id === id)?.nome.split(' ')[0] ?? 'Alguém'
    const lista: Aviso[] = []
    apr.filter((a) => a.respondido_em && t - new Date(a.respondido_em).getTime() < SEMANA && (a.situacao === 'aprovado' || a.situacao === 'ajuste')).forEach((a) => lista.push({
      id: `apr-${a.id}-${a.situacao}`, icone: a.situacao === 'aprovado' ? BadgeCheck : PenLine, cor: a.situacao === 'aprovado' ? 'var(--sucesso)' : '#E8890C',
      titulo: a.situacao === 'aprovado' ? `${a.respondido_por_nome ?? 'A diretoria'} aprovou` : `${a.respondido_por_nome ?? 'A diretoria'} pediu ajuste`,
      texto: a.situacao === 'ajuste' && a.resposta ? `${a.titulo}: "${a.resposta}"` : a.titulo, em: a.respondido_em!, link: `/kanban?card=${a.card_id}`,
    }))
    hist.filter((e) => t - new Date(e.em).getTime() < SEMANA && meAtribuiu(e, eu)).forEach((e) => lista.push({
      id: `atr-${e.id}`, icone: UserPlus, cor: 'var(--marca)', titulo: `${nome(e.usuario_id)} pôs você ${e.tabela === 'reunioes' ? 'na reunião' : `como responsável (${(TIPOS[e.tabela]?.nome ?? '').toLowerCase()})`}`,
      texto: e.titulo ?? '', em: e.em, link: TIPOS[e.tabela]?.link(e.registro_id) ?? '/',
    }))
    const fimHoje = new Date(); fimHoje.setHours(23, 59, 59, 999)
    const vencendo = itens.filter((i) => !i.concluida && i.prazo && new Date(i.prazo) <= fimHoje && i.origem !== 'rotina' && (!i.cliente_id || i.cliente_id === c))
    const atrasadas = vencendo.filter((i) => new Date(i.prazo!).getTime() < t)
    if (vencendo.length) {
      const dia = new Date(t).toDateString()
      lista.push({ id: `prazo-${dia}-${vencendo.length}-${atrasadas.length}`, icone: atrasadas.length ? AlertTriangle : CalendarClock, cor: atrasadas.length ? 'var(--perigo)' : '#E8890C',
        titulo: atrasadas.length ? `${atrasadas.length} ${atrasadas.length === 1 ? 'coisa atrasada' : 'coisas atrasadas'}${vencendo.length > atrasadas.length ? ` e ${vencendo.length - atrasadas.length} para hoje` : ''}` : `${vencendo.length} ${vencendo.length === 1 ? 'coisa vence' : 'coisas vencem'} hoje`,
        texto: vencendo.slice(0, 3).map((i) => i.titulo).join(' · '), em: new Date(new Date(t).setHours(7, 0, 0, 0)).toISOString(), link: '/tarefas' })
    }
    const novos = leads.filter((l) => l.etapa === 'novo' && t - new Date(l.criado_em).getTime() < SEMANA)
    if (novos.length) {
      const ultimo = novos.reduce((m, l) => (l.criado_em > m ? l.criado_em : m), novos[0].criado_em)
      lista.push({ id: `leads-${ultimo}`, icone: Users, cor: '#D6297A', titulo: `${novos.length} ${novos.length === 1 ? 'lead novo' : 'leads novos'} esperando contato`, texto: 'Chegaram pelas campanhas QR nesta semana', em: ultimo, link: '/eventos/leads' })
    }
    if (wa.conversas && wa.ultima) lista.push({ id: `wa-${wa.ultima}`, icone: MessageCircle, cor: '#12A15F', titulo: `${wa.conversas} ${wa.conversas === 1 ? 'conversa esperando' : 'conversas esperando'} resposta`, texto: 'No WhatsApp do marketing', em: wa.ultima, link: '/whatsapp' })
    const baixo = estoque.filter((i) => situacao(i) !== 'ok')
    if (baixo.length) lista.push({ id: `estoque-${baixo.map((i) => i.id).sort().join('')}`, icone: Package, cor: '#E8890C', titulo: `${baixo.length} ${baixo.length === 1 ? 'item acabando' : 'itens acabando'} no estoque`,
      texto: baixo.slice(0, 3).map((i) => `${i.nome} (${i.quantidade})`).join(' · '), em: new Date(Math.min(t, new Date(baixo.reduce((m, i) => (i.atualizado_em > m ? i.atualizado_em : m), baixo[0].atualizado_em)).getTime())).toISOString(), link: '/estoque' })
    neg?.contratos.filter((x) => ['renovar', 'vencido'].includes(situacaoContrato(x, t))).forEach((x) => lista.push({
      id: `contrato-${x.id}-${situacaoContrato(x, t)}`, icone: FileSignature, cor: situacaoContrato(x, t) === 'vencido' ? 'var(--perigo)' : '#E8890C',
      titulo: situacaoContrato(x, t) === 'vencido' ? 'Contrato vencido' : 'Contrato perto de vencer', texto: x.titulo, em: new Date(new Date(t).setHours(7, 0, 0, 0)).toISOString(), link: '/contratos',
    }))
    setAvisos(lista.sort((a, b) => b.em.localeCompare(a.em)))
  }, [cliente, eu, ehAdminCliente, acessoLeads])

  useEffect(() => { if (k) void Promise.resolve().then(() => setLidas(lerLidas(k))) }, [k])
  useEffect(() => {
    void Promise.resolve().then(carregar)
    const t = setInterval(() => void carregar(), 120_000)
    const foco = () => void carregar()
    window.addEventListener('focus', foco)
    return () => { clearInterval(t); window.removeEventListener('focus', foco) }
  }, [carregar])
  useEffect(() => {
    if (!aberto) return
    const r = botao.current!.getBoundingClientRect(); setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) })
    const fora = (e: MouseEvent) => { if (!painel.current?.contains(e.target as Node) && !botao.current?.contains(e.target as Node)) setAberto(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc) }
  }, [aberto])

  const naoLidas = avisos.filter((a) => !lidas.has(a.id)).length
  const marcar = (ids: string[]) => { const n = new Set(lidas); ids.forEach((i) => n.add(i)); setLidas(n); salvarLidas(k, n) }
  function abrir(a: Aviso) { marcar([a.id]); setAberto(false); navegar(a.link) }

  return (
    <>
      <button ref={botao} className="icone-botao sino" type="button" aria-label={`Notificações${naoLidas ? ` (${naoLidas} novas)` : ''}`} aria-expanded={aberto} onClick={() => { setAberto(!aberto); if (!aberto) void carregar() }}>
        <Bell size={18} aria-hidden />
        {naoLidas > 0 && <span className="sino__conta">{naoLidas > 9 ? '9+' : naoLidas}</span>}
      </button>
      {aberto && createPortal(
        <div ref={painel} className="notificacoes" role="dialog" aria-label="Notificações" style={{ top: pos.top, right: pos.right }}>
          <header className="notificacoes__topo">
            <strong>Notificações</strong>
            {naoLidas > 0 && <button type="button" onClick={() => marcar(avisos.map((a) => a.id))}><CheckCheck size={14} /> Marcar todas como lidas</button>}
          </header>
          {avisos.length === 0 ? (
            <div className="notificacoes__vazio"><Bell size={26} /><span>Tudo em dia por aqui.</span></div>
          ) : (
            <ul>{avisos.map((a) => {
              const I = a.icone; const nova = !lidas.has(a.id)
              return (
                <li key={a.id}>
                  <button type="button" className={`notificacao${nova ? ' nova' : ''}`} onClick={() => abrir(a)}>
                    <span className="notificacao__icone" style={{ color: a.cor, background: `color-mix(in srgb, ${a.cor} 13%, transparent)` }}><I size={16} /></span>
                    <span className="notificacao__texto"><strong>{a.titulo}</strong>{a.texto && <small>{a.texto}</small>}<em>{quando(a.em, agora)}</em></span>
                    {nova && <span className="notificacao__ponto" aria-label="Nova" />}
                  </button>
                </li>
              )
            })}</ul>
          )}
        </div>,
        document.body,
      )}
    </>
  )
}
