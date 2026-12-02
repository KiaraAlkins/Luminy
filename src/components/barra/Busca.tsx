import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight, Building2, CalendarRange, ClipboardList, Columns3, CornerDownLeft, FileSignature, Inbox, Lightbulb, ListChecks, Package, Presentation, Search, Store, User, Users,
} from 'lucide-react'
import { useSessao } from '../../lib/sessao'
import { carregarQuadro } from '../../lib/kanban'
import { listarOS } from '../../lib/os'
import { listarDemandas } from '../../lib/demandas'
import { listarEmpresas, listarEventos } from '../../lib/parcerias'
import { listarReunioes } from '../../lib/reunioes'
import { listarPautas } from '../../lib/pautas'
import { listarItens } from '../../lib/estoque'
import { listarTarefasPessoais } from '../../lib/tarefas'
import { listarLeads } from '../../lib/campanhas'
import { carregarNegocios } from '../../lib/negocios'

type Resultado = { id: string; tipo: string; icone: React.ElementType; titulo: string; sub?: string; link: string }
const normal = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const PAGINAS: { titulo: string; link: string; admin?: boolean; leads?: boolean }[] = [
  { titulo: 'Início', link: '/' }, { titulo: 'Minhas tarefas', link: '/tarefas' }, { titulo: 'Calendário', link: '/calendario' }, { titulo: 'Meu Kanban', link: '/meu-kanban' },
  { titulo: 'Minha rotina', link: '/minha-rotina' }, { titulo: 'Kanban redes sociais', link: '/kanban' }, { titulo: 'Aprovações', link: '/aprovacoes' }, { titulo: 'Agendamento', link: '/agendamento' },
  { titulo: 'Acervo de Pauta', link: '/pauta' }, { titulo: 'Empresas', link: '/eventos' }, { titulo: 'Parcerias', link: '/eventos/parcerias' }, { titulo: 'Agenda de eventos', link: '/eventos/agenda' },
  { titulo: 'Demandas', link: '/demandas' }, { titulo: 'Planos de saúde', link: '/eventos/planos' }, { titulo: 'Campanhas QR', link: '/eventos/campanhas', leads: true }, { titulo: 'Leads', link: '/eventos/leads', leads: true }, { titulo: 'WhatsApp', link: '/whatsapp', leads: true },
  { titulo: 'Comercial', link: '/comercial', admin: true }, { titulo: 'Financeiro', link: '/financeiro', admin: true }, { titulo: 'Contratos e notas', link: '/contratos', admin: true },
  { titulo: 'Relatório do mês', link: '/relatorio', admin: true }, { titulo: 'Rotinas', link: '/rotinas' }, { titulo: 'Reuniões', link: '/reunioes' }, { titulo: 'Ponto', link: '/ponto' },
  { titulo: 'Ordens de serviço', link: '/ordens' }, { titulo: 'Estoque', link: '/estoque' }, { titulo: 'Histórico e lixeira', link: '/historico' }, { titulo: 'Configurações', link: '/configuracoes' },
]

/** Busca única (Ctrl K / ⌘K): cards, OS, demandas, empresas, reuniões, ideias, estoque, eventos, tarefas, leads e páginas. */
export function Busca() {
  const { cliente, ehAdminCliente, acessoLeads } = useSessao()
  const navegar = useNavigate()
  const [aberta, setAberta] = useState(false)
  const [termo, setTermo] = useState('')
  const [indice, setIndice] = useState<Resultado[] | null>(null)
  const [sel, setSel] = useState(0)
  const campo = useRef<HTMLInputElement>(null)
  const lista = useRef<HTMLUListElement>(null)

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setAberta((a) => !a) } }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])

  // Monta o índice ao abrir (sempre atualizado)
  useEffect(() => {
    if (!aberta) return
    setTimeout(() => campo.current?.focus(), 20)
    if (!cliente) { void Promise.resolve().then(() => setIndice([])); return }
    const c = cliente.id
    const ok = <T,>(p: Promise<T>, vazio: T) => p.catch(() => vazio)
    void Promise.all([
      ok(carregarQuadro(c), null), ok(listarOS(c), []), ok(listarDemandas(c), []), ok(listarEmpresas(c).then((r) => r.empresas), []), ok(listarReunioes(c), []),
      ok(listarPautas(c), []), ok(listarItens(c).then((r) => r.ativos), []), ok(listarEventos(c), []), ok(listarTarefasPessoais(), []),
      acessoLeads ? ok(listarLeads(c), []) : Promise.resolve([]), ehAdminCliente ? ok(carregarNegocios(c), null) : Promise.resolve(null),
    ]).then(([q, os, dem, emp, reu, pau, est, eve, tar, lea, neg]) => {
      const r: Resultado[] = []
      q?.cards.forEach((x) => r.push({ id: `c${x.id}`, tipo: 'Card', icone: Columns3, titulo: x.titulo, sub: q.colunas.find((k) => k.id === x.coluna_id)?.nome, link: `/kanban?card=${x.id}` }))
      os.forEach((x) => r.push({ id: `o${x.id}`, tipo: 'OS', icone: ClipboardList, titulo: `OS ${x.numero}: ${x.titulo}`, sub: [x.setor, x.solicitante].filter(Boolean).join(' · '), link: `/ordens?os=${x.id}` }))
      dem.forEach((x) => r.push({ id: `d${x.id}`, tipo: 'Demanda', icone: Inbox, titulo: x.titulo, sub: x.setor_solicitante ?? undefined, link: `/demandas?d=${x.id}` }))
      emp.forEach((x) => r.push({ id: `e${x.id}`, tipo: 'Empresa', icone: Building2, titulo: x.nome, sub: x.segmento ?? undefined, link: `/eventos/empresas/${x.id}` }))
      reu.forEach((x) => r.push({ id: `r${x.id}`, tipo: 'Reunião', icone: Presentation, titulo: x.titulo, sub: new Date(x.inicio).toLocaleDateString('pt-BR'), link: `/reunioes?r=${x.id}` }))
      pau.forEach((x) => r.push({ id: `p${x.id}`, tipo: 'Ideia', icone: Lightbulb, titulo: x.titulo, sub: x.tema ?? undefined, link: '/pauta' }))
      est.forEach((x) => r.push({ id: `s${x.id}`, tipo: 'Estoque', icone: Package, titulo: x.nome, sub: `${x.quantidade} ${x.unidade}`, link: '/estoque' }))
      eve.forEach((x) => r.push({ id: `v${x.id}`, tipo: 'Evento', icone: CalendarRange, titulo: x.nome, sub: x.data.split('-').reverse().join('/'), link: '/eventos/agenda' }))
      tar.forEach((x) => r.push({ id: `t${x.id}`, tipo: 'Tarefa', icone: ListChecks, titulo: x.titulo, sub: 'Pessoal', link: '/tarefas' }))
      lea.forEach((x) => r.push({ id: `l${x.id}`, tipo: 'Lead', icone: User, titulo: x.nome, sub: 'Sigiloso', link: `/eventos/leads?lead=${x.id}` }))
      neg?.fornecedores.forEach((x) => r.push({ id: `f${x.id}`, tipo: 'Fornecedor', icone: Store, titulo: x.nome, sub: x.categoria ?? undefined, link: '/comercial' }))
      neg?.contratos.forEach((x) => r.push({ id: `k${x.id}`, tipo: 'Contrato', icone: FileSignature, titulo: x.titulo, sub: x.referente ?? undefined, link: '/contratos' }))
      setIndice(r)
    })
  }, [aberta, cliente, ehAdminCliente, acessoLeads])

  const resultados = useMemo(() => {
    const t = normal(termo.trim())
    const paginas: Resultado[] = PAGINAS.filter((p) => (!p.admin || ehAdminCliente) && (!p.leads || acessoLeads))
      .map((p) => ({ id: `pg${p.link}`, tipo: 'Página', icone: ArrowRight, titulo: p.titulo, link: p.link }))
    if (!t) return paginas.slice(0, 8)
    const palavras = t.split(/\s+/)
    const casa = (x: Resultado) => { const alvo = normal(`${x.titulo} ${x.sub ?? ''} ${x.tipo}`); return palavras.every((p) => alvo.includes(p)) }
    const pontos = (x: Resultado) => (normal(x.titulo).startsWith(t) ? 0 : normal(x.titulo).includes(t) ? 1 : 2)
    return [...paginas.filter(casa), ...(indice ?? []).filter(casa)].sort((a, b) => pontos(a) - pontos(b)).slice(0, 40)
  }, [termo, indice, ehAdminCliente, acessoLeads])

  function ir(r: Resultado) { setAberta(false); setTermo(''); navegar(r.link) }
  useEffect(() => { lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [sel])

  return (
    <>
      <button type="button" className="busca" onClick={() => setAberta(true)} aria-label="Buscar (Ctrl K)">
        <Search size={18} aria-hidden />
        <span>Buscar em {cliente?.nome ?? 'Luminy'}…</span>
        <kbd className="tecla">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
      </button>
      {aberta && createPortal(
        <div className="busca-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) setAberta(false) }}>
          <div className="busca-janela" role="dialog" aria-modal="true" aria-label="Buscar">
            <label className="busca-janela__campo">
              <Search size={18} aria-hidden />
              <input ref={campo} value={termo} placeholder="Buscar cards, OS, empresas, reuniões, ideias, estoque…" aria-label="Buscar"
                onChange={(e) => { setTermo(e.target.value); setSel(0) }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setAberta(false)
                  else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(resultados.length - 1, s + 1)) }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) }
                  else if (e.key === 'Enter' && resultados[sel]) ir(resultados[sel])
                }} />
              <kbd className="tecla">Esc</kbd>
            </label>
            <ul ref={lista} className="busca-janela__lista" role="listbox" aria-label="Resultados">
              {!termo.trim() && <li className="busca-janela__grupo">Ir para</li>}
              {resultados.map((r, i) => {
                const I = r.icone
                return (
                  <li key={r.id} role="option" aria-selected={i === sel}>
                    <button type="button" className={`busca-item${i === sel ? ' ativo' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => ir(r)}>
                      <span className="busca-item__icone"><I size={15} /></span>
                      <span className="busca-item__texto"><strong>{r.titulo}</strong>{r.sub && <small>{r.sub}</small>}</span>
                      <span className="busca-item__tipo">{r.tipo}</span>
                      {i === sel && <CornerDownLeft size={14} className="busca-item__enter" />}
                    </button>
                  </li>
                )
              })}
              {termo.trim() && indice === null && <li className="busca-janela__vazio">Procurando…</li>}
              {termo.trim() && indice !== null && resultados.length === 0 && <li className="busca-janela__vazio"><Users size={20} /> Nada encontrado para "{termo}".</li>}
            </ul>
            <div className="busca-janela__rodape"><span><kbd className="tecla">↑</kbd><kbd className="tecla">↓</kbd> escolher</span><span><kbd className="tecla">Enter</kbd> abrir</span></div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
