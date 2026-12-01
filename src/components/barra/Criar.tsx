import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ClipboardList, Columns3, Lightbulb, ListChecks, Plus, Presentation, Receipt } from 'lucide-react'
import { Botao } from '../ui'
import { Janela } from '../Janela'
import { useSessao } from '../../lib/sessao'
import { supabase } from '../../lib/supabase'
import { lerData } from '../../lib/datas'
import { criarTarefa } from '../../lib/tarefas'
import { carregarQuadro, criarCard, salvarCard } from '../../lib/kanban'
import { criarPauta } from '../../lib/pautas'
import { comemorar } from '../../lib/comemorar'

type Rapido = 'tarefa' | 'card' | 'ideia'
const paraInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

/** "Criar": tarefa, card e ideia na hora (sem sair da tela); OS, reunião e gasto abrem já no formulário. */
export function Criar() {
  const { cliente, usuario, ehAdminCliente } = useSessao()
  const eu = supabase ? usuario.id : 'p1'
  const navegar = useNavigate()
  const [aberto, setAberto] = useState(false)
  const [rapido, setRapido] = useState<Rapido | null>(null)
  const botao = useRef<HTMLDivElement>(null)
  const painel = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, right: 0 })

  useEffect(() => {
    if (!aberto) return
    const r = botao.current!.getBoundingClientRect(); setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) })
    const fora = (e: MouseEvent) => { if (!painel.current?.contains(e.target as Node) && !botao.current?.contains(e.target as Node)) setAberto(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc) }
  }, [aberto])

  const opcoes: { id: string; nome: string; dica: string; icone: React.ElementType; cor: string; agir: () => void; so?: boolean }[] = [
    { id: 'tarefa', nome: 'Tarefa', dica: 'Só sua, em Minhas tarefas', icone: ListChecks, cor: '#3D2EF9', agir: () => setRapido('tarefa') },
    { id: 'card', nome: 'Card no Kanban', dica: 'Post para as redes', icone: Columns3, cor: '#7A5AF8', agir: () => setRapido('card'), so: !!cliente },
    { id: 'ideia', nome: 'Ideia de pauta', dica: 'Guardar no Acervo', icone: Lightbulb, cor: '#EAAA08', agir: () => setRapido('ideia'), so: !!cliente },
    { id: 'os', nome: 'Ordem de serviço', dica: 'Pedido de um setor', icone: ClipboardList, cor: '#E8890C', agir: () => navegar('/ordens?novo=1'), so: !!cliente },
    { id: 'reuniao', nome: 'Reunião', dica: 'Agendar e montar a pauta', icone: Presentation, cor: '#D6297A', agir: () => navegar('/reunioes?novo=1'), so: !!cliente },
    { id: 'gasto', nome: 'Gasto', dica: 'Lançar no Financeiro', icone: Receipt, cor: '#12A15F', agir: () => navegar('/financeiro?novo=1'), so: !!cliente && ehAdminCliente },
  ].filter((o) => o.so !== false)

  return (
    <>
      <div ref={botao}><Botao icone={<Plus size={16} aria-hidden />} aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>Criar</Botao></div>
      {aberto && createPortal(
        <div ref={painel} className="criar-menu" role="menu" style={{ top: pos.top, right: pos.right }}>
          {opcoes.map((o) => {
            const I = o.icone
            return (
              <button key={o.id} type="button" role="menuitem" className="criar-menu__item" onClick={() => { setAberto(false); o.agir() }}>
                <span className="criar-menu__icone" style={{ color: o.cor, background: `color-mix(in srgb, ${o.cor} 13%, transparent)` }}><I size={17} /></span>
                <span><strong>{o.nome}</strong><small>{o.dica}</small></span>
              </button>
            )
          })}
        </div>,
        document.body,
      )}
      {rapido && <CriarRapido tipo={rapido} clienteId={cliente?.id ?? null} eu={eu} onFechar={() => setRapido(null)} onAbrir={(link) => { setRapido(null); navegar(link) }} />}
    </>
  )
}

function CriarRapido({ tipo, clienteId, eu, onFechar, onAbrir }: { tipo: Rapido; clienteId: string | null; eu: string; onFechar: () => void; onAbrir: (link: string) => void }) {
  const [texto, setTexto] = useState('')
  const [postagem, setPostagem] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [feito, setFeito] = useState<{ titulo: string; link: string } | null>(null)
  const [minimo] = useState(() => paraInput(new Date()))
  const lida = useMemo(() => (tipo === 'tarefa' ? lerData(texto) : null), [texto, tipo])
  const titulos: Record<Rapido, string> = { tarefa: 'Nova tarefa', card: 'Novo card no Kanban', ideia: 'Nova ideia de pauta' }
  const exemplos: Record<Rapido, string> = { tarefa: 'Ex.: Ligar para a gráfica amanhã 14h', card: 'Ex.: Carrossel do Dezembro Vermelho', ideia: 'Ex.: Bastidores da cozinha do hospital' }

  async function criar() {
    const t = (lida ? lida.titulo : texto).trim()
    if (!t) return
    setSalvando(true); setErro(null)
    try {
      if (tipo === 'tarefa') { await criarTarefa(t, lida?.prazo?.toISOString() ?? null); setFeito({ titulo: t, link: '/tarefas' }) }
      else if (tipo === 'ideia') { await criarPauta(clienteId!, eu, { titulo: t }); setFeito({ titulo: t, link: '/pauta' }) }
      else {
        const q = await carregarQuadro(clienteId!)
        if (!q || !q.colunas.length) throw new Error('Este cliente ainda não tem Kanban.')
        const col = q.colunas[0]
        const id = await criarCard(q.id, col.id, t, q.cards.filter((c) => c.coluna_id === col.id).length + 1, postagem ? new Date(postagem).toISOString() : null)
        if (postagem) await salvarCard(id, { postagem_em: new Date(postagem).toISOString() })
        setFeito({ titulo: t, link: `/kanban?card=${id}` })
      }
      comemorar(); setTexto(''); setPostagem('')
    } catch (e) { setErro((e as Error).message) }
    setSalvando(false)
  }
  return (
    <Janela titulo={titulos[tipo]} onFechar={onFechar} largura={480}>
      <form className="janela__corpo" onSubmit={(e) => { e.preventDefault(); void criar() }}>
        {feito && <p className="faixa-dica" role="status">Criado: <b>{feito.titulo}</b>. <button type="button" className="link-botao" onClick={() => onAbrir(feito.link)}>Abrir</button></p>}
        <div className="campo">
          <label htmlFor="cr-texto">{tipo === 'tarefa' ? 'O que fazer (pode escrever a data junto)' : tipo === 'card' ? 'Título do card' : 'Ideia'}</label>
          <input id="cr-texto" className="entrada" autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={exemplos[tipo]} />
          {lida?.rotulo && <span className="pequeno" style={{ color: 'var(--marca)' }}>Prazo: {lida.rotulo}</span>}
        </div>
        {tipo === 'card' && <div className="campo"><label htmlFor="cr-post">Data de postagem (opcional)</label><input id="cr-post" type="datetime-local" className="entrada" value={postagem} min={minimo} onChange={(e) => setPostagem(e.target.value)} /></div>}
        {tipo === 'card' && <p className="pequeno">Entra na primeira coluna do Kanban. Detalhes, artes e legenda você completa no card.</p>}
        {erro && <p className="importar__erro">{erro}</p>}
        <div className="linha" style={{ justifyContent: 'flex-end' }}>
          <Botao type="button" variante="fantasma" onClick={onFechar}>{feito ? 'Fechar' : 'Cancelar'}</Botao>
          <Botao type="submit" disabled={salvando || !texto.trim()}>{salvando ? 'Criando…' : feito ? 'Criar outra' : 'Criar'}</Botao>
        </div>
      </form>
    </Janela>
  )
}
