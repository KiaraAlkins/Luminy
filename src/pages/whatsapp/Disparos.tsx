import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Plus, Send, ShieldCheck, Trash2, Users, XCircle } from 'lucide-react'
import { Botao } from '../../components/ui'
import { Janela } from '../../components/Janela'
import { Selecao } from '../../components/Selecao'
import { useSessao } from '../../lib/sessao'
import { supabase } from '../../lib/supabase'
import { listarCampanhas, type Campanha } from '../../lib/campanhas'
import { cancelarDisparo, enviarLote, excluirDisparo, listarDisparos, listarNumeros, publicoDisparo, salvarDisparo, type Disparo, type Numero } from '../../lib/whatsapp'
import { AbasWhatsApp } from './AbasWhatsApp'
import './whatsapp.css'

/** Disparos no privado: só para quem aceitou receber campanhas, por um número liberado, com modelo aprovado pela Meta. */
export function Disparos() {
  const { cliente } = useSessao()
  const [disparos, setDisparos] = useState<Disparo[] | null>(null)
  const [numeros, setNumeros] = useState<Numero[]>([])
  const [campanhas, setCampanhas] = useState<Campanha[]>([])
  const [novo, setNovo] = useState(false)
  const [enviando, setEnviando] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  const parar = useRef(false)

  const carregar = useCallback(async () => {
    if (!cliente) return
    const [d, n, c] = await Promise.all([listarDisparos(cliente.id), listarNumeros(cliente.id), listarCampanhas(cliente.id).then((r) => r.campanhas).catch(() => [])])
    setDisparos(d); setNumeros(n); setCampanhas(c)
  }, [cliente])
  useEffect(() => { void Promise.resolve().then(carregar) }, [carregar])

  async function disparar(d: Disparo) {
    if (!supabase) { setAviso({ ok: false, texto: 'Modo de demonstração: o disparo de verdade começa quando o número estiver conectado ao WhatsApp oficial.' }); return }
    parar.current = false; setEnviando(d.id); setAviso(null)
    try {
      for (;;) {
        const r = await enviarLote(d.id)
        if (!r.ok) { setAviso({ ok: false, texto: r.erro ?? 'Não foi possível enviar.' }); break }
        await carregar()
        if (!r.restantes || parar.current) { if (!r.restantes) setAviso({ ok: true, texto: 'Disparo concluído.' }); break }
        if (r.pausa) {
          const quando = r.retomar_em ? new Date(r.retomar_em) : new Date(Date.now() + 60 * 60_000)
          const hora = quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          if (r.pausa === 'dia') {
            setAviso({ ok: true, texto: `Limite do dia deste número atingido. Dá para continuar ${quando.toDateString() === new Date().toDateString() ? 'hoje' : 'amanhã'} a partir das ${hora}: é só clicar em "Continuar".` })
            break
          }
          // Limite da hora: espera sozinho (com a página aberta) e continua
          setAviso({ ok: true, texto: `Limite por hora atingido. Continua sozinho às ${hora} se esta página ficar aberta.` })
          while (Date.now() < quando.getTime() + 5_000 && !parar.current) await new Promise((ok) => setTimeout(ok, 1_000))
          if (parar.current) break
          setAviso(null)
        }
      }
    } finally { setEnviando(null); await carregar() }
  }
  const liberados = numeros.filter((n) => n.disparos)
  if (!cliente) return null

  return (
    <div className="corpo wa">
      <AbasWhatsApp />
      <div className="linha" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div style={{ maxWidth: 700 }}><h2>Disparos</h2><p className="pequeno">Mensagem no privado para muita gente de uma vez, por um número liberado para isso. Vai só para quem aceitou receber campanhas, e quem responder SAIR não recebe mais.</p></div>
        <Botao icone={<Plus size={16} />} disabled={!liberados.length} onClick={() => setNovo(true)}>Novo disparo</Botao>
      </div>
      {!liberados.length && <p className="faixa-dica"><AlertTriangle size={15} /> Nenhum número está liberado para disparos. Libere em "Números e respostas".</p>}
      {aviso && <p className={aviso.ok ? 'faixa-dica' : 'importar__erro'} role="status">{aviso.texto}</p>}

      <section className="wa-regras">
        <ShieldCheck size={18} />
        <div><strong>Para não ter o número bloqueado pelo WhatsApp</strong>
          <ul><li>Mande só para quem aceitou (leads com aceite de campanhas ou contatos marcados).</li><li>O texto precisa ser um <b>modelo aprovado pela Meta</b> (aprovação leva de minutos a 1 dia).</li><li>Sempre diga como sair: "Para não receber mais, responda SAIR".</li><li>Cada número tem um limite por hora e por dia (em "Números e respostas"). Ao chegar nele, o envio pausa e continua depois.</li><li>Cada mensagem de campanha é cobrada pela Meta.</li></ul></div>
      </section>

      {disparos === null ? <p className="pequeno">Carregando…</p> : disparos.length === 0 ? (
        <div className="vazio-grande"><Send size={32} /><h3>Nenhum disparo ainda</h3></div>
      ) : (
        <ul className="wa-disparos">
          {disparos.map((d) => {
            const n = numeros.find((x) => x.id === d.numero_id)
            const pct = d.total ? Math.round(((d.enviados + d.falhas) / d.total) * 100) : 0
            return (
              <li key={d.id} className="wa-disparo">
                <div className="wa-disparo__topo">
                  <strong>{d.nome}</strong>
                  <span className={`chip ${d.situacao === 'concluido' ? 'chip--sucesso' : d.situacao === 'cancelado' ? 'chip--perigo' : d.situacao === 'enviando' ? 'chip--alerta' : 'chip--neutro'}`}>
                    {{ rascunho: 'Pronto para enviar', enviando: 'Enviando', concluido: 'Concluído', cancelado: 'Cancelado' }[d.situacao]}</span>
                </div>
                <span className="pequeno">Pelo <b style={{ color: n?.cor }}>{n?.nome}</b>{n ? ` (até ${n.limite_hora}/hora e ${n.limite_dia}/dia)` : ''} · modelo <code>{d.modelo}</code> · {new Date(d.criado_em).toLocaleDateString('pt-BR')}</span>
                <p className="wa-disparo__texto">{d.texto}</p>
                {d.total > 0 && (
                  <div className="wa-disparo__progresso"><span style={{ width: `${pct}%` }} /></div>
                )}
                <div className="linha" style={{ justifyContent: 'space-between' }}>
                  <span className="pequeno">{d.total ? <><CheckCircle2 size={12} /> {d.enviados} enviados{d.falhas ? <> · <XCircle size={12} /> {d.falhas} com erro</> : null} de {d.total}</> : 'Ainda não enviado'}</span>
                  <div className="linha" style={{ gap: 6 }}>
                    {(d.situacao === 'rascunho' || d.situacao === 'enviando') && (enviando === d.id
                      ? <Botao variante="secundario" onClick={() => { parar.current = true }}>Pausar</Botao>
                      : <Botao icone={<Send size={15} />} disabled={!!enviando} onClick={() => { if (confirm(`Enviar "${d.nome}" agora?`)) void disparar(d) }}>{d.situacao === 'enviando' ? 'Continuar' : 'Enviar agora'}</Botao>)}
                    {d.situacao !== 'concluido' && d.situacao !== 'cancelado' && enviando !== d.id && <Botao variante="fantasma" onClick={() => void cancelarDisparo(d.id).then(carregar)}>Cancelar</Botao>}
                    {(d.situacao === 'rascunho' || d.situacao === 'cancelado') && <button type="button" className="icone-botao" aria-label="Excluir disparo" onClick={() => { if (confirm('Excluir este disparo?')) void excluirDisparo(d.id).then(carregar) }}><Trash2 size={15} /></button>}
                  </div>
                </div>
                {enviando === d.id && <p className="pequeno">Mantenha esta página aberta até terminar. Os envios vão em pequenos lotes.</p>}
              </li>
            )
          })}
        </ul>
      )}
      {novo && <NovoDisparo numeros={liberados} campanhas={campanhas} onFechar={() => setNovo(false)}
        onSalvar={async (d) => { await salvarDisparo(cliente.id, d); setNovo(false); await carregar() }} />}
    </div>
  )
}

function NovoDisparo({ numeros, campanhas, onFechar, onSalvar }: { numeros: Numero[]; campanhas: Campanha[]; onFechar: () => void; onSalvar: (d: Omit<Disparo, 'id' | 'total' | 'enviados' | 'falhas' | 'situacao' | 'criado_em'>) => Promise<void> }) {
  const [nome, setNome] = useState('')
  const [numero, setNumero] = useState(numeros[0]?.id ?? '')
  const [modelo, setModelo] = useState('')
  const [texto, setTexto] = useState('Olá, {nome}! \n\nPara não receber mais, responda SAIR.')
  const [campanha, setCampanha] = useState('')
  const [contatos, setContatos] = useState(true)
  const [previa, setPrevia] = useState<number | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => { void publicoDisparo('previa').then((l) => setPrevia(l.length)).catch(() => setPrevia(null)) }, [])
  return (
    <Janela titulo="Novo disparo" onFechar={onFechar} largura={600}>
      <form className="janela__corpo" onSubmit={(e) => {
        e.preventDefault()
        if (!nome.trim() || !modelo.trim() || !texto.trim()) { setErro('Preencha nome, modelo e texto.'); return }
        if (!/sair/i.test(texto)) { setErro('Inclua no texto como parar de receber, por exemplo: "Para não receber mais, responda SAIR".'); return }
        void onSalvar({ nome: nome.trim(), numero_id: numero, modelo: modelo.trim(), idioma: 'pt_BR', texto: texto.trim(), publico: { campanhas: campanha ? [campanha] : [], contatos } }).catch((x) => setErro((x as Error).message))
      }}>
        <div className="grade-2">
          <div className="campo"><label htmlFor="dp-nome">Nome do disparo</label><input id="dp-nome" className="entrada" autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Convite mutirão de dezembro" /></div>
          <div className="campo"><label htmlFor="dp-num">Enviar pelo número</label><Selecao id="dp-num" valor={numero} onMudar={setNumero} opcoes={numeros.map((n) => ({ valor: n.id, rotulo: n.nome, cor: n.cor }))} /></div>
        </div>
        <div className="campo"><label htmlFor="dp-modelo">Nome do modelo aprovado na Meta</label><input id="dp-modelo" className="entrada" value={modelo} onChange={(e) => setModelo(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))} placeholder="ex.: convite_mutirao_dezembro" />
          <span className="pequeno">É o nome que aparece no Gerenciador do WhatsApp, em "Modelos de mensagem".</span></div>
        <div className="campo"><label htmlFor="dp-texto">Texto (igual ao modelo; {'{nome}'} vira o primeiro nome)</label>
          <textarea id="dp-texto" className="entrada" rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
        <div className="campo"><span className="rotulo-campo">Para quem</span>
          <Selecao rotulo="Campanha" valor={campanha} onMudar={setCampanha} opcoes={[{ valor: '', rotulo: 'Leads de todas as campanhas (que aceitaram)' }, ...campanhas.map((c) => ({ valor: c.id, rotulo: `Só leads da campanha: ${c.nome}` }))]} />
          <label className="ponto-lembretes" style={{ marginTop: 6 }}><input type="checkbox" checked={contatos} onChange={(e) => setContatos(e.target.checked)} /> Incluir contatos do WhatsApp marcados como "aceita receber campanhas"</label>
          {previa !== null && <span className="pequeno"><Users size={12} /> A lista final é calculada na hora do envio, sem os que pediram para sair.</span>}
        </div>
        <div className="wa-previa"><span className="rotulo-campo">Como chega</span><div className="wa-msg wa-msg--saida"><p>{texto.replaceAll('{nome}', 'Juliana')}</p></div></div>
        {erro && <p className="importar__erro">{erro}</p>}
        <div className="linha" style={{ justifyContent: 'flex-end' }}><Botao type="button" variante="fantasma" onClick={onFechar}>Cancelar</Botao><Botao type="submit">Salvar disparo</Botao></div>
      </form>
    </Janela>
  )
}
