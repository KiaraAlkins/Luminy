import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { History, RotateCcw, Search, Trash2 } from 'lucide-react'
import { Selecao } from '../components/Selecao'
import { useSessao } from '../lib/sessao'
import { supabase } from '../lib/supabase'
import { carregarQuadro, listarPessoas, type Pessoa } from '../lib/kanban'
import { TIPOS, apagarDeVez, diasRestantes, listarHistorico, listarLixeira, nomeCampo, restaurarItem, type Evento, type ItemLixeira } from '../lib/atividade'
import { FotoPessoa } from './kanban/Pessoas'
import './historico.css'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
function nomeDia(iso: string, agora: Date) {
  const d = new Date(iso); const dias = Math.round((new Date(agora.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000)
  if (dias === 0) return 'Hoje'; if (dias === 1) return 'Ontem'
  const t = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1)
}
const SITUACOES: Record<string, string> = {
  a_fazer: 'a fazer', em_andamento: 'em andamento', concluida: 'concluída', cancelada: 'cancelada', impedida: 'impedida', pendente: 'pendente', aguardando: 'aguardando',
  previsto: 'previsto', pago: 'pago', agendada: 'agendada', realizada: 'realizada', ideia: 'ideia', usada: 'usada', arquivada: 'arquivada', vigente: 'em vigor', encerrado: 'encerrado',
}

/** Histórico (quem mudou o quê) e Lixeira (o que foi excluído fica 30 dias e pode voltar). */
export function Historico() {
  const { cliente, usuario, ehAdminCliente } = useSessao()
  const eu = supabase ? usuario.id : 'p1'
  const [aba, setAba] = useState<'historico' | 'lixeira'>('historico')
  const [eventos, setEventos] = useState<Evento[] | null>(null)
  const [lixeira, setLixeira] = useState<ItemLixeira[] | null>(null)
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [colunas, setColunas] = useState<Map<string, string>>(new Map())
  const [tipo, setTipo] = useState('')
  const [quem, setQuem] = useState('')
  const [busca, setBusca] = useState('')
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  const [agora] = useState(() => new Date())

  const carregar = useCallback(async () => {
    if (!cliente) return
    const [e, l, p, q] = await Promise.all([listarHistorico(cliente.id).catch(() => []), listarLixeira(cliente.id).catch(() => []), listarPessoas(cliente.id).catch(() => []), carregarQuadro(cliente.id).catch(() => null)])
    setEventos(e); setLixeira(l); setPessoas(p); setColunas(new Map((q?.colunas ?? []).map((c) => [c.id, c.nome])))
  }, [cliente])
  useEffect(() => { void Promise.resolve().then(carregar) }, [carregar])

  const nome = (id: string | null) => (id ? pessoas.find((p) => p.usuario_id === id)?.nome.split(' ')[0] ?? 'Alguém' : 'Pelo link público')
  const pessoa = (id: string | null) => (id ? pessoas.find((p) => p.usuario_id === id) ?? null : null)
  function valor(campo: string, v: unknown): string {
    if (v === null || v === undefined || v === '') return '—'
    if (campo === 'coluna_id') return colunas.get(String(v)) ?? 'outra coluna'
    if (campo === 'responsavel_id') return nome(String(v))
    if (Array.isArray(v)) return v.length ? v.map((x) => (/^[0-9a-f-]{8,}$|^p\d$/.test(String(x)) ? nome(String(x)) : String(x))).join(', ') : 'ninguém'
    const s = String(v)
    if (SITUACOES[s]) return SITUACOES[s]
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split('-').reverse().join('/')
    if (campo === 'valor' && !Number.isNaN(Number(s))) return Number(s).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    return s
  }
  function descrever(e: Evento) {
    if (e.acao !== 'mudou') return null
    return Object.entries(e.mudancas).map(([c, [a, d]]) => d === 'alterado'
      ? <span key={c}>mexeu em <b>{nomeCampo(c)}</b></span>
      : <span key={c}><b>{nomeCampo(c)}</b>: {a !== null && a !== undefined && !(Array.isArray(a) && !a.length && c !== 'responsaveis') ? <><s>{valor(c, a)}</s> → </> : null}{valor(c, d)}</span>)
  }

  const termo = busca.trim().toLowerCase()
  const lista = useMemo(() => (eventos ?? []).filter((e) => (!tipo || e.tabela === tipo) && (!quem || e.usuario_id === quem) && (!termo || (e.titulo ?? '').toLowerCase().includes(termo))), [eventos, tipo, quem, termo])
  const porDia = useMemo(() => {
    const m = new Map<string, Evento[]>()
    lista.forEach((e) => { const k = new Date(e.em).toDateString(); m.set(k, [...(m.get(k) ?? []), e]) })
    return [...m.values()]
  }, [lista])
  const tiposUsados = [...new Set((eventos ?? []).map((e) => e.tabela))]

  if (!cliente) return <div className="corpo"><h2>Histórico</h2><p className="texto-2">Crie um cliente primeiro.</p></div>

  async function restaurar(i: ItemLixeira) {
    setAviso(null)
    try { await restaurarItem(i.id); setAviso({ ok: true, texto: `"${i.titulo}" voltou. ` }); await carregar() }
    catch (e) { setAviso({ ok: false, texto: (e as Error).message }) }
  }

  return (
    <div className="corpo">
      <div className="linha" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div><h2>Histórico e lixeira</h2><p className="pequeno">Quem mudou o quê e quando. O que for excluído fica 30 dias na lixeira e pode voltar.</p></div>
        <div className="segmentos" role="radiogroup" aria-label="Ver">
          <button type="button" role="radio" aria-checked={aba === 'historico'} className={aba === 'historico' ? 'marcado' : ''} onClick={() => setAba('historico')}><History size={14} /> Histórico</button>
          <button type="button" role="radio" aria-checked={aba === 'lixeira'} className={aba === 'lixeira' ? 'marcado' : ''} onClick={() => setAba('lixeira')}><Trash2 size={14} /> Lixeira <span>{lixeira?.length ?? 0}</span></button>
        </div>
      </div>
      {aviso && <p className={aviso.ok ? 'faixa-dica' : 'importar__erro'} role="status">{aviso.texto}</p>}

      {aba === 'historico' ? (
        <>
          <div className="hist-filtros">
            <label className="hist-busca"><Search size={15} aria-hidden /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pelo nome do card, OS, empresa…" aria-label="Buscar no histórico" /></label>
            <Selecao rotulo="Tipo" valor={tipo} onMudar={setTipo} largura={190} opcoes={[{ valor: '', rotulo: 'Tudo' }, ...tiposUsados.map((t) => ({ valor: t, rotulo: TIPOS[t]?.nome ?? t }))]} />
            <Selecao rotulo="Pessoa" valor={quem} onMudar={setQuem} largura={190} opcoes={[{ valor: '', rotulo: 'Todo mundo' }, ...pessoas.map((p) => ({ valor: p.usuario_id, rotulo: p.usuario_id === eu ? `${p.nome.split(' ')[0]} (você)` : p.nome }))]} />
          </div>
          {eventos === null ? <p className="pequeno">Carregando…</p> : lista.length === 0 ? (
            <div className="vazio-grande"><History size={34} /><h3>Nada por aqui ainda</h3><p className="texto-2">Tudo o que a equipe criar, mudar ou excluir passa a aparecer aqui.</p></div>
          ) : porDia.map((dia) => (
            <section key={dia[0].em} className="hist-dia">
              <h3>{nomeDia(dia[0].em, agora)}</h3>
              <ul>{dia.map((e) => {
                const p = pessoa(e.usuario_id)
                const t = TIPOS[e.tabela]
                return (
                  <li key={e.id} className={`hist-evento hist-evento--${e.acao}`}>
                    <span className="hist-evento__hora">{hora(e.em)}</span>
                    {p ? <FotoPessoa pessoa={p} tamanho={28} /> : <span className="hist-evento__sem">·</span>}
                    <div className="hist-evento__texto">
                      <span><b>{nome(e.usuario_id)}</b> {e.acao === 'criou' ? 'criou' : e.acao === 'excluiu' ? 'excluiu' : e.acao === 'restaurou' ? 'restaurou da lixeira' : 'mudou'} {t ? (t.nome === 'OS' ? 'a OS' : t.nome.toLowerCase()) : ''}{' '}
                        {e.acao !== 'excluiu' && t ? <Link to={t.link(e.registro_id)}>{e.titulo}</Link> : <b>{e.titulo}</b>}</span>
                      {e.acao === 'mudou' && <span className="hist-evento__mudancas">{descrever(e)}</span>}
                    </div>
                  </li>
                )
              })}</ul>
            </section>
          ))}
        </>
      ) : lixeira === null ? <p className="pequeno">Carregando…</p> : lixeira.length === 0 ? (
        <div className="vazio-grande"><Trash2 size={34} /><h3>Lixeira vazia</h3><p className="texto-2">O que for excluído (cards, OS, empresas, reuniões, ideias, gastos…) fica aqui por 30 dias.</p></div>
      ) : (
        <ul className="lixeira">
          {lixeira.map((i) => {
            const dias = diasRestantes(i.apagado_em, agora.getTime())
            return (
              <li key={i.id} className="lixeira__item">
                <span className="chip chip--neutro">{TIPOS[i.tabela]?.nome ?? i.tabela}</span>
                <div className="lixeira__texto"><strong>{i.titulo}</strong><small>Excluído por {nome(i.apagado_por)} · {new Date(i.apagado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · <span className={dias <= 5 ? 'perto' : ''}>some em {dias} {dias === 1 ? 'dia' : 'dias'}</span></small></div>
                <button type="button" className="botao botao--secundario botao--mini" onClick={() => void restaurar(i)}><RotateCcw size={14} /> Restaurar</button>
                {(ehAdminCliente || i.cliente_id === null) && <button type="button" className="botao botao--fantasma botao--mini" title="Excluir de vez" onClick={() => { if (confirm(`Excluir "${i.titulo}" de vez? Não dá para desfazer.`)) void apagarDeVez(i.id).then(carregar) }}><Trash2 size={14} /></button>}
              </li>
            )
          })}
        </ul>
      )}
      {aba === 'lixeira' && <p className="pequeno">Ao restaurar, voltam junto os comentários do card, as interações da empresa e o histórico da OS. Arquivos anexados continuam guardados. <Link to="/tarefas">Tarefas pessoais</Link> excluídas também aparecem aqui, só para quem era o dono.</p>}
    </div>
  )
}
