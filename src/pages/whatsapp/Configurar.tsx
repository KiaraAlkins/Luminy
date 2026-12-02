import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Circle, Pencil, Plus, Trash2 } from 'lucide-react'
import { Botao } from '../../components/ui'
import { Janela } from '../../components/Janela'
import { useSessao } from '../../lib/sessao'
import { CORES_NUMERO, excluirNumero, excluirResposta, listarNumeros, listarRespostas, salvarNumero, salvarResposta, servidorConectado, telefoneBonito, type Numero, type Resposta } from '../../lib/whatsapp'
import { AbasWhatsApp } from './AbasWhatsApp'
import './whatsapp.css'

/** Números do marketing, respostas prontas e o passo a passo para ligar ao WhatsApp oficial. */
export function Configurar() {
  const { cliente } = useSessao()
  const [numeros, setNumeros] = useState<Numero[]>([])
  const [respostas, setRespostas] = useState<Resposta[]>([])
  const [servidor, setServidor] = useState(false)
  const [editar, setEditar] = useState<Numero | 'novo' | null>(null)
  const [resposta, setResposta] = useState<Resposta | 'nova' | null>(null)
  const carregar = useCallback(async () => {
    if (!cliente) return
    const [n, r, s] = await Promise.all([listarNumeros(cliente.id), listarRespostas(cliente.id), servidorConectado()])
    setNumeros(n); setRespostas(r); setServidor(s)
  }, [cliente])
  useEffect(() => { void Promise.resolve().then(carregar) }, [carregar])
  if (!cliente) return null
  const passos = [
    { feito: true, texto: 'Luminy pronto para receber e enviar (caixa de entrada, disparos e servidor).' },
    { feito: numeros.length > 0, texto: 'Cadastrar aqui os números do marketing.' },
    { feito: false, texto: 'Passar os números que estão no WhatsApp comum para o app WhatsApp Business (gratuito; as conversas vão junto pelo backup).' },
    { feito: false, texto: 'Meta Business Suite: conta empresarial verificada e um app no developers.facebook.com com o produto WhatsApp.' },
    { feito: false, texto: 'Conectar cada número pela opção de "coexistência" (continua funcionando no celular). Pode exigir uso no WhatsApp Business por alguns dias antes.' },
    { feito: servidor, texto: 'Guardar as chaves no servidor do site (Cloudflare) e cadastrar o endereço de recebimento na Meta. Eu faço essa parte com vocês.' },
    { feito: numeros.some((n) => n.situacao === 'conectado'), texto: 'Testar mandando uma mensagem para cada número.' },
  ]
  return (
    <div className="corpo wa">
      <AbasWhatsApp />
      <div className="linha" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div><h2>Números e respostas</h2><p className="pequeno">Os números que chegam na caixa de entrada, quais podem fazer disparos e as respostas prontas da equipe.</p></div>
        <Botao icone={<Plus size={16} />} onClick={() => setEditar('novo')}>Adicionar número</Botao>
      </div>
      <ul className="wa-config-numeros">
        {numeros.map((n) => (
          <li key={n.id} style={{ '--cor': n.cor } as React.CSSProperties}>
            <i className="wa-config-numeros__cor" />
            <div><strong>{n.nome}</strong><small>{telefoneBonito(n.telefone)}{n.disparos ? ` · disparos: até ${n.limite_hora}/h e ${n.limite_dia}/dia` : ''}</small>
              <span className={`chip ${n.situacao === 'conectado' ? 'chip--sucesso' : n.situacao === 'desligado' ? 'chip--neutro' : 'chip--alerta'}`}>{{ aguardando: 'Aguardando conexão', conectado: 'Conectado', desligado: 'Desligado' }[n.situacao]}</span></div>
            <button type="button" className="icone-botao" aria-label={`Editar ${n.nome}`} onClick={() => setEditar(n)}><Pencil size={15} /></button>
          </li>
        ))}
      </ul>

      <section className="wa-passos">
        <h3>Para ligar ao WhatsApp oficial</h3>
        <ol>{passos.map((p) => <li key={p.texto} className={p.feito ? 'feito' : ''}>{p.feito ? <CheckCircle2 size={16} /> : <Circle size={16} />}<span>{p.texto}</span></li>)}</ol>
      </section>

      <section className="wa-respostas">
        <div className="linha" style={{ justifyContent: 'space-between' }}><h3>Respostas prontas</h3><Botao variante="secundario" icone={<Plus size={15} />} onClick={() => setResposta('nova')}>Nova resposta</Botao></div>
        <p className="pequeno">Na conversa, digite <b>/</b> e o atalho (ex.: <b>/horario</b>) para usar.</p>
        <ul>{respostas.map((r) => (
          <li key={r.id}><b>/{r.atalho}</b><span>{r.texto}</span>
            <button type="button" className="icone-botao" aria-label="Editar" onClick={() => setResposta(r)}><Pencil size={14} /></button>
            <button type="button" className="icone-botao" aria-label="Excluir" onClick={() => { if (confirm(`Excluir /${r.atalho}?`)) void excluirResposta(r.id).then(carregar) }}><Trash2 size={14} /></button></li>
        ))}</ul>
      </section>

      {editar && <NumeroJanela numero={editar === 'novo' ? null : editar} onFechar={() => setEditar(null)}
        onSalvar={async (d) => { await salvarNumero(cliente.id, editar === 'novo' ? null : editar.id, d); setEditar(null); await carregar() }}
        onExcluir={editar !== 'novo' ? async () => { await excluirNumero(editar.id); setEditar(null); await carregar() } : undefined} />}
      {resposta && <RespostaJanela resposta={resposta === 'nova' ? null : resposta} onFechar={() => setResposta(null)}
        onSalvar={async (d) => { await salvarResposta(cliente.id, resposta === 'nova' ? null : resposta.id, d); setResposta(null); await carregar() }} />}
    </div>
  )
}

function NumeroJanela({ numero, onFechar, onSalvar, onExcluir }: { numero: Numero | null; onFechar: () => void; onSalvar: (d: Partial<Numero>) => Promise<void>; onExcluir?: () => Promise<void> }) {
  const [nome, setNome] = useState(numero?.nome ?? '')
  const [telefone, setTelefone] = useState(numero ? telefoneBonito(numero.telefone) : '')
  const [cor, setCor] = useState(numero?.cor ?? CORES_NUMERO[0])
  const [disparos, setDisparos] = useState(numero?.disparos ?? false)
  const [limiteHora, setLimiteHora] = useState(String(numero?.limite_hora ?? 60))
  const [limiteDia, setLimiteDia] = useState(String(numero?.limite_dia ?? 250))
  const [phoneId, setPhoneId] = useState(numero?.phone_number_id ?? '')
  const [situacao, setSituacao] = useState<Numero['situacao']>(numero?.situacao ?? 'aguardando')
  const [erro, setErro] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  return (
    <Janela titulo={numero ? 'Número' : 'Adicionar número'} onFechar={onFechar} largura={520}>
      <form className="janela__corpo" onSubmit={(e) => {
        e.preventDefault()
        const tel = telefone.replace(/\D/g, '')
        if (!nome.trim() || tel.length < 10) { setErro('Informe o nome e o número com DDD.'); return }
        const lh = Number(limiteHora); const ld = Number(limiteDia)
        if (!(lh >= 1) || !(ld >= 1)) { setErro('Os limites precisam ser pelo menos 1.'); return }
        if (lh > ld) { setErro('O limite por hora não pode ser maior que o do dia.'); return }
        void onSalvar({ nome: nome.trim(), telefone: tel.length <= 11 ? `55${tel}` : tel, cor, disparos, limite_hora: Math.round(lh), limite_dia: Math.round(ld), phone_number_id: phoneId.trim() || null, situacao: phoneId.trim() ? situacao : situacao === 'conectado' ? 'aguardando' : situacao })
          .catch((x) => setErro((x as Error).message))
      }}>
        <div className="grade-2">
          <div className="campo"><label htmlFor="wn-nome">Nome</label><input id="wn-nome" className="entrada" autoFocus={!numero} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Maternidade Santa Marta" /></div>
          <div className="campo"><label htmlFor="wn-tel">Número</label><input id="wn-tel" className="entrada" inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(61) 99999-0000" /></div>
        </div>
        <div className="campo"><span className="rotulo-campo">Cor (para reconhecer na caixa de entrada)</span>
          <div className="cores-campanha" role="radiogroup" aria-label="Cor">{CORES_NUMERO.map((c) => <button key={c} type="button" role="radio" aria-checked={cor === c} aria-label={c} className={cor === c ? 'marcada' : ''} style={{ background: c }} onClick={() => setCor(c)} />)}</div></div>
        <label className="pauta-repetir-opcao"><input type="checkbox" checked={disparos} onChange={(e) => setDisparos(e.target.checked)} />
          <span><strong>Pode fazer disparos</strong><small>Mensagens em massa no privado. Recomendo deixar só um número para isso, para não arriscar os outros.</small></span></label>
        {disparos && (
          <div className="grade-2">
            <div className="campo"><label htmlFor="wn-lh">Máximo por hora</label><input id="wn-lh" className="entrada" type="number" min={1} inputMode="numeric" value={limiteHora} onChange={(e) => setLimiteHora(e.target.value)} /></div>
            <div className="campo"><label htmlFor="wn-ld">Máximo por dia (24h)</label><input id="wn-ld" className="entrada" type="number" min={1} inputMode="numeric" value={limiteDia} onChange={(e) => setLimiteDia(e.target.value)} /></div>
            <span className="pequeno" style={{ gridColumn: '1 / -1' }}>Ao chegar no limite, o disparo pausa e continua depois. Número novo na Meta começa podendo falar com 250 pessoas por dia; aumente aos poucos.</span>
          </div>
        )}
        <details className="wa-avancado"><summary>Conexão com a Meta (preencho com vocês)</summary>
          <div className="grade-2" style={{ marginTop: 8 }}>
            <div className="campo"><label htmlFor="wn-pid">ID do número (Phone number ID)</label><input id="wn-pid" className="entrada" value={phoneId} onChange={(e) => setPhoneId(e.target.value.replace(/\D/g, ''))} /></div>
            <div className="campo"><label htmlFor="wn-sit">Situação</label>
              <select id="wn-sit" className="entrada" value={situacao} onChange={(e) => setSituacao(e.target.value as Numero['situacao'])}><option value="aguardando">Aguardando conexão</option><option value="conectado">Conectado</option><option value="desligado">Desligado</option></select></div>
          </div>
        </details>
        {erro && <p className="importar__erro">{erro}</p>}
        <div className="linha" style={{ justifyContent: 'space-between' }}>
          <div>{onExcluir && (confirmar ? <Botao type="button" variante="fantasma" className="texto-perigo" onClick={() => void onExcluir()}>Confirmar (apaga as conversas deste número)</Botao>
            : <Botao type="button" variante="fantasma" icone={<Trash2 size={15} />} onClick={() => setConfirmar(true)}>Excluir</Botao>)}</div>
          <div className="linha" style={{ gap: 8 }}><Botao type="button" variante="fantasma" onClick={onFechar}>Cancelar</Botao><Botao type="submit">Salvar</Botao></div>
        </div>
      </form>
    </Janela>
  )
}

function RespostaJanela({ resposta, onFechar, onSalvar }: { resposta: Resposta | null; onFechar: () => void; onSalvar: (d: { atalho: string; texto: string }) => Promise<void> }) {
  const [atalho, setAtalho] = useState(resposta?.atalho ?? '')
  const [texto, setTexto] = useState(resposta?.texto ?? '')
  return (
    <Janela titulo={resposta ? 'Resposta pronta' : 'Nova resposta pronta'} onFechar={onFechar} largura={520}>
      <form className="janela__corpo" onSubmit={(e) => { e.preventDefault(); if (atalho && texto.trim()) void onSalvar({ atalho, texto: texto.trim() }) }}>
        <div className="campo"><label htmlFor="rp-at">Atalho</label><input id="rp-at" className="entrada" autoFocus value={atalho} onChange={(e) => setAtalho(e.target.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]/g, ''))} placeholder="ex.: horario" /></div>
        <div className="campo"><label htmlFor="rp-tx">Texto</label><textarea id="rp-tx" className="entrada" rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
        <div className="linha" style={{ justifyContent: 'flex-end' }}><Botao type="button" variante="fantasma" onClick={onFechar}>Cancelar</Botao><Botao type="submit">Salvar</Botao></div>
      </form>
    </Janela>
  )
}
