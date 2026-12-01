import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react'
import { Botao } from '../components/ui'
import { useSessao } from '../lib/sessao'
import { carregarQuadro, type Quadro } from '../lib/kanban'
import { listarAprovacoes, type Aprovacao } from '../lib/aprovacoes'
import { listarOS, type OS } from '../lib/os'
import { listarDemandas, type Demanda } from '../lib/demandas'
import { listarEventos, type Evento } from '../lib/parcerias'
import { listarCampanhas, listarLeads, type Campanha, type Lead } from '../lib/campanhas'
import { carregarNegocios, corCategoria, mesIso, reais, type DadosNegocios } from '../lib/negocios'
import { listarReunioes, type Reuniao } from '../lib/reunioes'
import logo from '../assets/luminy-logo.svg'
import './relatorio.css'

type Dados = { quadro: Quadro | null; aprovacoes: Aprovacao[]; os: OS[]; demandas: Demanda[]; eventos: Evento[]; leads: Lead[]; campanhas: Campanha[]; negocios: DadosNegocios | null; reunioes: Reuniao[] }
const nomeMes = (d: Date) => { const t = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1) }
const contar = <T,>(lista: T[], chave: (x: T) => string | null | undefined) => {
  const m = new Map<string, number>(); lista.forEach((x) => { const k = chave(x) || 'Sem informação'; m.set(k, (m.get(k) ?? 0) + 1) })
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

function Barras({ itens, cor = 'var(--marca)', formato = (n: number) => String(n), cores }: { itens: [string, number][]; cor?: string; formato?: (n: number) => string; cores?: (k: string) => string }) {
  const max = Math.max(1, ...itens.map(([, n]) => n))
  if (!itens.length) return <p className="pequeno">Nada neste mês.</p>
  return (
    <ul className="rel-barras">
      {itens.map(([k, n]) => (
        <li key={k}><span className="rel-barras__nome">{cores && <i style={{ background: cores(k) }} />}{k}</span>
          <span className="rel-barras__trilho"><span style={{ width: `${(n / max) * 100}%`, background: cores ? cores(k) : cor }} /></span>
          <b>{formato(n)}</b></li>
      ))}
    </ul>
  )
}
const Numero = ({ valor, rotulo, destaque }: { valor: string | number; rotulo: string; destaque?: 'bom' | 'ruim' }) => (
  <div className={`rel-numero${destaque ? ` rel-numero--${destaque}` : ''}`}><strong>{valor}</strong><span>{rotulo}</span></div>
)

/** Relatório do mês para mostrar à diretoria: redes sociais, OS, eventos, leads, verba e reuniões. Imprime ou salva em PDF. */
export function Relatorio() {
  const { cliente, acessoLeads } = useSessao()
  const [mes, setMes] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [dados, setDados] = useState<Dados | null>(null)
  const [mostrarLeads, setMostrarLeads] = useState(true)
  const [geradoEm] = useState(() => new Date().toLocaleDateString('pt-BR'))

  const carregar = useCallback(async () => {
    if (!cliente) return
    const c = cliente.id; const ok = <T,>(p: Promise<T>, v: T) => p.catch(() => v)
    const [quadro, aprovacoes, os, demandas, eventos, leads, campanhas, negocios, reunioes] = await Promise.all([
      ok(carregarQuadro(c), null), ok(listarAprovacoes(c), []), ok(listarOS(c), []), ok(listarDemandas(c), []), ok(listarEventos(c), []),
      acessoLeads ? ok(listarLeads(c), []) : Promise.resolve([]), acessoLeads ? ok(listarCampanhas(c).then((r) => r.campanhas), []) : Promise.resolve([]),
      ok(carregarNegocios(c), null), ok(listarReunioes(c), []),
    ])
    setDados({ quadro, aprovacoes, os, demandas, eventos, leads, campanhas, negocios, reunioes })
  }, [cliente, acessoLeads])
  useEffect(() => { void Promise.resolve().then(carregar) }, [carregar])

  const r = useMemo(() => {
    if (!dados) return null
    const de = mesIso(mes); const ate = mesIso(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))
    const noMes = (iso: string | null | undefined) => !!iso && iso.slice(0, 10) >= de && iso.slice(0, 10) < ate
    const colunaDe = (id: string) => dados.quadro?.colunas.find((c) => c.id === id)?.nome ?? ''
    const posts = (dados.quadro?.cards ?? []).filter((c) => noMes(c.postado_em) || (!c.postado_em && /^postado/i.test(colunaDe(c.coluna_id)) && noMes(c.postagem_em)))
    const programados = (dados.quadro?.cards ?? []).filter((c) => !c.postado_em && !/^postado/i.test(colunaDe(c.coluna_id)) && noMes(c.postagem_em))
    const respondidas = dados.aprovacoes.filter((a) => noMes(a.respondido_em))
    const osAbertas = dados.os.filter((o) => noMes(o.pedido_em) || noMes(o.criado_em))
    const osConcluidas = dados.os.filter((o) => noMes(o.concluida_em))
    const dias = osConcluidas.map((o) => (new Date(o.concluida_em!).getTime() - new Date(o.pedido_em ?? o.criado_em).getTime()) / 86_400_000).filter((n) => n >= 0)
    const osNoPrazo = osConcluidas.filter((o) => !o.prazo || o.concluida_em!.slice(0, 10) <= o.prazo).length
    const leadsMes = dados.leads.filter((l) => noMes(l.criado_em))
    const gastos = (dados.negocios?.lancamentos ?? []).filter((l) => noMes(l.data))
    const verba = dados.negocios?.verbas.find((v) => v.mes === de)?.valor ?? null
    const reunioes = dados.reunioes.filter((x) => noMes(x.inicio) && x.situacao === 'realizada')
    const enc = reunioes.flatMap((x) => x.encaminhamentos)
    return {
      posts, programados, porTipo: contar(posts, (c) => c.tipo_conteudo), porRede: contar(posts.flatMap((c) => c.redes.map((x) => ({ x }))), (o) => o.x),
      aprovados: respondidas.filter((a) => a.situacao === 'aprovado').length, ajustes: respondidas.filter((a) => a.situacao === 'ajuste').length,
      osAbertas, osConcluidas, osPorSetor: contar(osAbertas, (o) => o.setor), mediaDias: dias.length ? dias.reduce((a, b) => a + b, 0) / dias.length : null, osNoPrazo,
      osPendentes: dados.os.filter((o) => !['concluida', 'cancelada'].includes(o.situacao)).length,
      demandas: dados.demandas.filter((d) => noMes(d.concluida_em)).length,
      eventos: dados.eventos.filter((e) => noMes(e.data) && e.situacao !== 'cancelado').sort((a, b) => a.data.localeCompare(b.data)),
      leadsMes, leadsPorCampanha: contar(leadsMes, (l) => dados.campanhas.find((c) => c.id === l.campanha_id)?.nome ?? 'Importados / sem campanha'),
      convertidos: leadsMes.filter((l) => l.etapa === 'convertido').length,
      gastoTotal: gastos.reduce((t, l) => t + l.valor, 0), gastoPago: gastos.filter((l) => l.situacao === 'pago').reduce((t, l) => t + l.valor, 0), verba,
      porCategoria: [...gastos.reduce((m, l) => m.set(l.categoria ?? 'Outros', (m.get(l.categoria ?? 'Outros') ?? 0) + l.valor), new Map<string, number>())].sort((a, b) => b[1] - a[1]),
      temFinanceiro: !!dados.negocios, reunioes, encFeitos: enc.filter((e) => e.feito).length, encTotal: enc.length,
    }
  }, [dados, mes])

  if (!cliente) return <div className="corpo"><h2>Relatório do mês</h2><p className="texto-2">Crie um cliente primeiro.</p></div>
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')

  return (
    <div className="corpo relatorio">
      <div className="linha rel-controles" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div><h2>Relatório do mês</h2><p className="pequeno">Resumo para mostrar à diretoria. Use "Imprimir / PDF" e escolha "Salvar como PDF".</p></div>
        <div className="linha" style={{ gap: 8 }}>
          {acessoLeads && <label className="ponto-lembretes"><input type="checkbox" checked={mostrarLeads} onChange={(e) => setMostrarLeads(e.target.checked)} /> Incluir leads (só números)</label>}
          <div className="mes-nav">
            <button type="button" className="icone-botao" aria-label="Mês anterior" onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))}><ChevronLeft size={18} /></button>
            <strong>{nomeMes(mes)}</strong>
            <button type="button" className="icone-botao" aria-label="Próximo mês" onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))}><ChevronRight size={18} /></button>
          </div>
          <Botao icone={<Printer size={16} />} onClick={() => window.print()}>Imprimir / PDF</Botao>
        </div>
      </div>

      {!r ? <p className="pequeno">Carregando…</p> : (
        <article className="rel-folha">
          <header className="rel-capa">
            <div><span className="rel-capa__cliente">{cliente.nome}</span><h1>Marketing · {nomeMes(mes)}</h1></div>
            <img src={logo} alt="Luminy" />
          </header>

          <section className="rel-secao">
            <h3>Redes sociais</h3>
            <div className="rel-numeros">
              <Numero valor={r.posts.length} rotulo="posts publicados" />
              <Numero valor={r.programados.length} rotulo="programados e ainda não publicados" />
              <Numero valor={r.aprovados} rotulo="aprovados pela diretoria" destaque="bom" />
              <Numero valor={r.ajustes} rotulo="voltaram para ajuste" />
            </div>
            <div className="rel-duas">
              <div><h4>Por formato</h4><Barras itens={r.porTipo} /></div>
              <div><h4>Por rede</h4><Barras itens={r.porRede} cor="#D6297A" /></div>
            </div>
          </section>

          <section className="rel-secao">
            <h3>Ordens de serviço e demandas</h3>
            <div className="rel-numeros">
              <Numero valor={r.osAbertas.length} rotulo="OS recebidas" />
              <Numero valor={r.osConcluidas.length} rotulo="OS concluídas" destaque="bom" />
              <Numero valor={pct(r.osNoPrazo, r.osConcluidas.length)} rotulo="entregues no prazo" />
              <Numero valor={r.mediaDias === null ? '—' : `${r.mediaDias.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias`} rotulo="tempo médio de entrega" />
              <Numero valor={r.osPendentes} rotulo="OS em aberto hoje" destaque={r.osPendentes ? 'ruim' : undefined} />
              <Numero valor={r.demandas} rotulo="demandas concluídas" />
            </div>
            <h4>OS por setor</h4><Barras itens={r.osPorSetor} cor="#E8890C" />
          </section>

          <section className="rel-secao">
            <h3>Eventos</h3>
            {r.eventos.length ? (
              <ul className="rel-lista">{r.eventos.map((e) => <li key={e.id}><b>{e.data.split('-').reverse().slice(0, 2).join('/')}</b> {e.nome}{e.local ? ` · ${e.local}` : ''}<span className={`chip ${e.situacao === 'realizado' ? 'chip--sucesso' : 'chip--neutro'}`}>{e.situacao}</span></li>)}</ul>
            ) : <p className="pequeno">Nenhum evento neste mês.</p>}
          </section>

          {acessoLeads && mostrarLeads && (
            <section className="rel-secao">
              <h3>Captação de leads</h3>
              <div className="rel-numeros">
                <Numero valor={r.leadsMes.length} rotulo="leads novos" />
                <Numero valor={r.convertidos} rotulo="já convertidos" destaque="bom" />
                <Numero valor={pct(r.convertidos, r.leadsMes.length)} rotulo="conversão" />
              </div>
              <h4>Por campanha</h4><Barras itens={r.leadsPorCampanha} cor="#7A5AF8" />
              <p className="pequeno">Só números: nenhum nome ou contato de lead aparece no relatório.</p>
            </section>
          )}

          {r.temFinanceiro && (
            <section className="rel-secao">
              <h3>Verba e gastos</h3>
              <div className="rel-numeros">
                <Numero valor={r.verba === null ? '—' : reais(r.verba)} rotulo="verba do mês" />
                <Numero valor={reais(r.gastoTotal)} rotulo="gasto (pago + previsto)" />
                <Numero valor={r.verba ? pct(r.gastoTotal, r.verba) : '—'} rotulo="da verba usada" destaque={r.verba && r.gastoTotal > r.verba ? 'ruim' : undefined} />
                <Numero valor={reais(r.gastoPago)} rotulo="já pago" />
              </div>
              <h4>Por categoria</h4><Barras itens={r.porCategoria} formato={reais} cores={corCategoria} />
            </section>
          )}

          <section className="rel-secao">
            <h3>Reuniões</h3>
            <div className="rel-numeros">
              <Numero valor={r.reunioes.length} rotulo="reuniões realizadas" />
              <Numero valor={`${r.encFeitos}/${r.encTotal}`} rotulo="encaminhamentos cumpridos" destaque={r.encTotal && r.encFeitos === r.encTotal ? 'bom' : undefined} />
            </div>
            {r.reunioes.length > 0 && <ul className="rel-lista">{r.reunioes.map((x) => <li key={x.id}><b>{new Date(x.inicio).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</b> {x.titulo}</li>)}</ul>}
          </section>
          <footer className="rel-rodape">Gerado pelo Luminy em {geradoEm}</footer>
        </article>
      )}
    </div>
  )
}
