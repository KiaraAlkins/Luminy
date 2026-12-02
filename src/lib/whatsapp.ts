import { supabase } from './supabase'

/** WhatsApp: os números do marketing numa caixa de entrada só. Envio e recebimento passam pelo servidor do site (API oficial da Meta). */
export type Numero = { id: string; cliente_id: string; nome: string; telefone: string; cor: string; situacao: 'aguardando' | 'conectado' | 'desligado'; phone_number_id: string | null; disparos: boolean; limite_hora: number; limite_dia: number }
export type Contato = { id: string; cliente_id: string; telefone: string; nome: string | null; lead_id: string | null; empresa_id: string | null; aceita_disparos: boolean; descadastrado_em: string | null }
export type Conversa = {
  id: string; cliente_id: string; numero_id: string; contato_id: string; responsavel_id: string | null; situacao: 'aberta' | 'resolvida'; etiquetas: string[]
  ultima_mensagem: string | null; ultima_em: string | null; ultima_entrada_em: string | null; nao_lidas: number; contato: Contato
}
export type Mensagem = {
  id: string; conversa_id: string; direcao: 'entrada' | 'saida' | 'nota'; tipo: 'texto' | 'imagem' | 'documento' | 'audio' | 'video' | 'modelo' | 'outro'
  texto: string | null; midia_path: string | null; midia_nome: string | null; status: 'pendente' | 'enviada' | 'entregue' | 'lida' | 'erro' | 'recebida'; erro: string | null; autor_id: string | null; em: string
}
export type Resposta = { id: string; atalho: string; texto: string }
export type Disparo = {
  id: string; numero_id: string; nome: string; modelo: string; idioma: string; texto: string; publico: { campanhas?: string[]; segmentos?: string[]; contatos?: boolean }
  total: number; enviados: number; falhas: number; situacao: 'rascunho' | 'enviando' | 'concluido' | 'cancelado'; criado_em: string
}

export const telefoneBonito = (t: string) => {
  const d = t.replace(/\D/g, ''); const n = d.startsWith('55') ? d.slice(2) : d
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : t
}
/** Dentro das 24h desde a última mensagem do contato dá para responder livremente; depois, só modelo aprovado. */
export const janelaAberta = (c: Pick<Conversa, 'ultima_entrada_em'>, agora = Date.now()) => !!c.ultima_entrada_em && agora - new Date(c.ultima_entrada_em).getTime() < 24 * 3_600_000
export const CORES_NUMERO = ['#12A15F', '#EE46BC', '#3D2EF9', '#F79009', '#2E90FA', '#7A5AF8']

// ---------------------------------------------------------------- demonstração
const C = 'hospital'
const min = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const demo = {
  numeros: [
    { id: 'n1', cliente_id: C, nome: 'Grupo Santa Marta', telefone: '5561990000001', cor: '#3D2EF9', situacao: 'aguardando', phone_number_id: null, disparos: false, limite_hora: 60, limite_dia: 250 },
    { id: 'n2', cliente_id: C, nome: 'Maternidade Santa Marta', telefone: '5561990000002', cor: '#EE46BC', situacao: 'aguardando', phone_number_id: null, disparos: false, limite_hora: 60, limite_dia: 250 },
    { id: 'n3', cliente_id: C, nome: 'Marketing HSM', telefone: '5561990000003', cor: '#12A15F', situacao: 'aguardando', phone_number_id: null, disparos: true, limite_hora: 60, limite_dia: 250 },
    { id: 'n4', cliente_id: C, nome: 'Número 4 (sem nome)', telefone: '5561990000004', cor: '#F79009', situacao: 'aguardando', phone_number_id: null, disparos: false, limite_hora: 60, limite_dia: 250 },
  ] as Numero[],
  contatos: [
    { id: 'ct1', cliente_id: C, telefone: '5561981110001', nome: 'Juliana Rocha', lead_id: 'l1', empresa_id: null, aceita_disparos: true, descadastrado_em: null },
    { id: 'ct2', cliente_id: C, telefone: '5561981110002', nome: 'Carlos Henrique', lead_id: null, empresa_id: null, aceita_disparos: false, descadastrado_em: null },
    { id: 'ct3', cliente_id: C, telefone: '5561981110003', nome: 'Ana Paula (RH Empresa X)', lead_id: null, empresa_id: 'e1', aceita_disparos: false, descadastrado_em: null },
    { id: 'ct4', cliente_id: C, telefone: '5561981110004', nome: null, lead_id: null, empresa_id: null, aceita_disparos: false, descadastrado_em: null },
  ] as Contato[],
  conversas: [] as Omit<Conversa, 'contato'>[],
  mensagens: [] as Mensagem[],
  respostas: [
    { id: 'rp1', atalho: 'horario', texto: 'Nosso horário de atendimento é de segunda a sexta, das 8h às 18h, e aos sábados das 8h às 12h. 😊' },
    { id: 'rp2', atalho: 'agendar', texto: 'Para agendar sua consulta, é só ligar para (61) 3333-0000 ou responder aqui com seu nome completo, data de nascimento e convênio.' },
    { id: 'rp3', atalho: 'endereco', texto: 'Estamos na Av. Central, 1000 – Centro. Tem estacionamento no local. 📍' },
  ] as Resposta[],
  disparos: [
    { id: 'dp1', numero_id: 'n3', nome: 'Lembrete Dezembro Vermelho', modelo: 'campanha_dezembro_vermelho', idioma: 'pt_BR', texto: 'Olá, {nome}! Em dezembro o teste rápido de HIV é gratuito no Hospital Santa Marta. Quer agendar? Responda SIM. Para não receber mais, responda SAIR.', publico: { contatos: true }, total: 48, enviados: 46, falhas: 2, situacao: 'concluido', criado_em: min(60 * 30) },
  ] as Disparo[],
}
;(() => {
  const conv = (id: string, numero: string, contato: string, msgs: [Mensagem['direcao'], string, number][], extra: Partial<Conversa> = {}) => {
    msgs.forEach(([direcao, texto, m], i) => demo.mensagens.push({ id: `${id}-${i}`, conversa_id: id, direcao, tipo: 'texto', texto, midia_path: null, midia_nome: null,
      status: direcao === 'entrada' ? 'recebida' : direcao === 'nota' ? 'enviada' : 'lida', erro: null, autor_id: direcao === 'entrada' ? null : 'p2', em: min(m) }))
    const ult = msgs.filter(([d]) => d !== 'nota').at(-1)!
    const ent = msgs.filter(([d]) => d === 'entrada').at(-1)
    demo.conversas.push({ id, cliente_id: C, numero_id: numero, contato_id: contato, responsavel_id: null, situacao: 'aberta', etiquetas: [], ultima_mensagem: ult[1], ultima_em: min(ult[2]),
      ultima_entrada_em: ent ? min(ent[2]) : null, nao_lidas: 0, ...extra })
  }
  conv('cv1', 'n2', 'ct1', [['entrada', 'Boa tarde! Vi o cartaz do curso de gestantes. Ainda tem vaga para dezembro?', 35], ['saida', 'Boa tarde, Juliana! Tem sim 😊 As turmas são aos sábados, às 9h. Quer que eu reserve?', 30], ['entrada', 'Quero sim! Pode ser para o dia 13?', 4]], { nao_lidas: 1, etiquetas: ['Curso de gestantes'] })
  conv('cv2', 'n3', 'ct2', [['entrada', 'Oi, vocês fazem check-up executivo? Quanto custa?', 18]], { nao_lidas: 1 })
  conv('cv3', 'n1', 'ct3', [['entrada', 'Olá! Sou do RH da Empresa X. Podemos confirmar o mutirão de glicemia para o dia 06?', 60 * 5], ['nota', 'Confirmar com a enfermagem antes de responder.', 60 * 4],
    ['saida', 'Oi, Ana Paula! Confirmadíssimo: dia 06, das 8h às 12h, no refeitório. Levamos 3 técnicas de enfermagem.', 60 * 3]], { responsavel_id: 'p3', etiquetas: ['Parceria'] })
  conv('cv4', 'n4', 'ct4', [['entrada', 'Qual o telefone da recepção da maternidade?', 60 * 28], ['saida', 'Olá! É (61) 3333-0100. 😊', 60 * 27]], { situacao: 'resolvida' })
})()
const arquivosDemo = new Map<string, string>()

// ---------------------------------------------------------------- leitura
export async function listarNumeros(clienteId: string): Promise<Numero[]> {
  if (!supabase) return [...demo.numeros]
  const { data, error } = await supabase.from('whatsapp_numeros').select('*').eq('cliente_id', clienteId).order('criado_em')
  if (error) throw error
  return data as Numero[]
}
export async function listarConversas(clienteId: string): Promise<Conversa[]> {
  if (!supabase) return demo.conversas.map((c) => ({ ...c, contato: { ...demo.contatos.find((x) => x.id === c.contato_id)! } })).sort((a, b) => (b.ultima_em ?? '').localeCompare(a.ultima_em ?? ''))
  const { data, error } = await supabase.from('whatsapp_conversas').select('*, contato:whatsapp_contatos(*)').eq('cliente_id', clienteId).order('ultima_em', { ascending: false, nullsFirst: false }).limit(500)
  if (error) throw error
  return data as Conversa[]
}
export async function listarMensagens(conversaId: string): Promise<Mensagem[]> {
  if (!supabase) return demo.mensagens.filter((m) => m.conversa_id === conversaId).sort((a, b) => a.em.localeCompare(b.em))
  const { data, error } = await supabase.from('whatsapp_mensagens').select('*').eq('conversa_id', conversaId).order('em').limit(1000)
  if (error) throw error
  return data as Mensagem[]
}
export async function listarRespostas(clienteId: string): Promise<Resposta[]> {
  if (!supabase) return [...demo.respostas]
  const { data } = await supabase.from('whatsapp_respostas').select('id, atalho, texto').eq('cliente_id', clienteId).order('atalho')
  return (data ?? []) as Resposta[]
}
export async function listarDisparos(clienteId: string): Promise<Disparo[]> {
  if (!supabase) return [...demo.disparos]
  const { data } = await supabase.from('whatsapp_disparos').select('*').eq('cliente_id', clienteId).order('criado_em', { ascending: false })
  return (data ?? []) as Disparo[]
}
/** Total de conversas com mensagem não lida (para o sininho). */
export async function naoLidas(clienteId: string): Promise<{ conversas: number; ultima: string | null }> {
  if (!supabase) { const l = demo.conversas.filter((c) => c.nao_lidas > 0); return { conversas: l.length, ultima: l.map((c) => c.ultima_em ?? '').sort().at(-1) ?? null } }
  const { data } = await supabase.from('whatsapp_conversas').select('ultima_em').eq('cliente_id', clienteId).gt('nao_lidas', 0)
  const l = (data ?? []) as { ultima_em: string | null }[]
  return { conversas: l.length, ultima: l.map((c) => c.ultima_em ?? '').sort().at(-1) ?? null }
}
export async function servidorConectado(): Promise<boolean> {
  if (!supabase) return false
  try { const r = await fetch('/api/whatsapp/status'); return r.ok && !!((await r.json()) as { conectado?: boolean }).conectado } catch { return false }
}

// ---------------------------------------------------------------- escrita
async function chamarServidor(caminho: string, corpo: unknown): Promise<{ ok: boolean; erro?: string; restantes?: number; enviados?: number; falhas?: number; total?: number; pausa?: 'hora' | 'dia'; retomar_em?: string | null }> {
  if (!supabase) return { ok: false, erro: 'demo' }
  const token = (await supabase.auth.getSession()).data.session?.access_token
  try {
    const r = await fetch(caminho, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(corpo) })
    const d = await r.json().catch(() => ({})) as { erro?: string }
    return { ok: r.ok, ...d }
  } catch { return { ok: false, erro: 'Sem conexão com o servidor.' } }
}

export async function enviarMensagem(c: Conversa, dados: { texto?: string; arquivo?: File; nota?: boolean }, eu: string): Promise<Mensagem> {
  let midia_path: string | null = null; let midia_nome: string | null = null; let tipo: Mensagem['tipo'] = 'texto'
  if (dados.arquivo) {
    const f = dados.arquivo
    if (f.size > 16 * 1024 * 1024) throw new Error('O WhatsApp aceita arquivos de até 16 MB.')
    tipo = f.type.startsWith('image/') ? 'imagem' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'documento'
    midia_nome = f.name
    midia_path = `${c.cliente_id}/${c.id}/${Date.now()}-${f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').slice(-60)}`
    if (supabase) { const { error } = await supabase.storage.from('whatsapp').upload(midia_path, f, { contentType: f.type || undefined }); if (error) throw new Error('Não foi possível enviar o arquivo.') }
    else arquivosDemo.set(midia_path, URL.createObjectURL(f))
  }
  const nova = { conversa_id: c.id, cliente_id: c.cliente_id, direcao: dados.nota ? 'nota' as const : 'saida' as const, tipo, texto: dados.texto?.trim() || null, midia_path, midia_nome, status: 'pendente' as const, autor_id: eu }
  if (!supabase) {
    const m: Mensagem = { ...nova, id: crypto.randomUUID(), erro: dados.nota ? null : 'Modo de demonstração: o número ainda não está conectado.', em: new Date().toISOString(), status: dados.nota ? 'enviada' : 'pendente' }
    demo.mensagens.push(m)
    if (!dados.nota) demo.conversas = demo.conversas.map((x) => (x.id === c.id ? { ...x, ultima_mensagem: m.texto ?? `📎 ${midia_nome}`, ultima_em: m.em, nao_lidas: 0 } : x))
    return m
  }
  const { data, error } = await supabase.from('whatsapp_mensagens').insert(nova).select('*').single()
  if (error) throw error
  if (!dados.nota) void chamarServidor('/api/whatsapp/enviar', { mensagem_id: data.id })
  return data as Mensagem
}

export async function atualizarConversa(id: string, d: Partial<Pick<Conversa, 'responsavel_id' | 'situacao' | 'etiquetas' | 'nao_lidas'>>) {
  if (!supabase) { demo.conversas = demo.conversas.map((x) => (x.id === id ? { ...x, ...d } : x)); return }
  const { error } = await supabase.from('whatsapp_conversas').update(d).eq('id', id)
  if (error) throw error
}
export async function atualizarContato(id: string, d: Partial<Pick<Contato, 'nome' | 'lead_id' | 'empresa_id' | 'aceita_disparos' | 'descadastrado_em'>>) {
  if (!supabase) { demo.contatos = demo.contatos.map((x) => (x.id === id ? { ...x, ...d } : x)); return }
  const { error } = await supabase.from('whatsapp_contatos').update(d).eq('id', id)
  if (error) throw error
}
export async function novaConversa(numeroId: string, telefone: string, nome: string): Promise<string> {
  if (!supabase) {
    const tel = telefone.replace(/\D/g, ''); const t = tel.length <= 11 ? `55${tel}` : tel
    let ct = demo.contatos.find((x) => x.telefone === t)
    if (!ct) { ct = { id: crypto.randomUUID(), cliente_id: C, telefone: t, nome: nome || null, lead_id: null, empresa_id: null, aceita_disparos: false, descadastrado_em: null }; demo.contatos.push(ct) }
    let cv = demo.conversas.find((x) => x.numero_id === numeroId && x.contato_id === ct!.id)
    if (!cv) { cv = { id: crypto.randomUUID(), cliente_id: C, numero_id: numeroId, contato_id: ct.id, responsavel_id: null, situacao: 'aberta', etiquetas: [], ultima_mensagem: null, ultima_em: new Date().toISOString(), ultima_entrada_em: null, nao_lidas: 0 }; demo.conversas.push(cv) }
    return cv.id
  }
  const { data, error } = await supabase.rpc('wa_abrir_conversa', { p_numero: numeroId, p_telefone: telefone, p_nome: nome || null })
  if (error) throw error
  return data as string
}
export async function linkArquivo(caminho: string): Promise<string | null> {
  if (!supabase) return arquivosDemo.get(caminho) ?? null
  const { data } = await supabase.storage.from('whatsapp').createSignedUrl(caminho, 3600)
  return data?.signedUrl ?? null
}

// ---------------------------------------------------------------- números e respostas prontas (administradores)
export async function salvarNumero(clienteId: string, id: string | null, d: Partial<Numero>) {
  if (!supabase) {
    demo.numeros = id ? demo.numeros.map((x) => (x.id === id ? { ...x, ...d } : x)) : [...demo.numeros, { id: crypto.randomUUID(), cliente_id: clienteId, nome: '', telefone: '', cor: CORES_NUMERO[0], situacao: 'aguardando', phone_number_id: null, disparos: false, limite_hora: 60, limite_dia: 250, ...d }]
    return
  }
  const { error } = id ? await supabase.from('whatsapp_numeros').update(d).eq('id', id) : await supabase.from('whatsapp_numeros').insert({ cliente_id: clienteId, ...d })
  if (error) throw error
}
export async function excluirNumero(id: string) {
  if (!supabase) { demo.numeros = demo.numeros.filter((x) => x.id !== id); return }
  const { error } = await supabase.from('whatsapp_numeros').delete().eq('id', id)
  if (error) throw error
}
export async function salvarResposta(clienteId: string, id: string | null, d: { atalho: string; texto: string }) {
  if (!supabase) { demo.respostas = id ? demo.respostas.map((x) => (x.id === id ? { ...x, ...d } : x)) : [...demo.respostas, { id: crypto.randomUUID(), ...d }]; return }
  const { error } = id ? await supabase.from('whatsapp_respostas').update(d).eq('id', id) : await supabase.from('whatsapp_respostas').insert({ cliente_id: clienteId, ...d })
  if (error) throw error
}
export async function excluirResposta(id: string) {
  if (!supabase) { demo.respostas = demo.respostas.filter((x) => x.id !== id); return }
  await supabase.from('whatsapp_respostas').delete().eq('id', id)
}

// ---------------------------------------------------------------- disparos
export async function salvarDisparo(clienteId: string, d: Omit<Disparo, 'id' | 'total' | 'enviados' | 'falhas' | 'situacao' | 'criado_em'>): Promise<Disparo> {
  if (!supabase) { const n: Disparo = { ...d, id: crypto.randomUUID(), total: 0, enviados: 0, falhas: 0, situacao: 'rascunho', criado_em: new Date().toISOString() }; demo.disparos = [n, ...demo.disparos]; return n }
  const { data, error } = await supabase.from('whatsapp_disparos').insert({ cliente_id: clienteId, ...d }).select('*').single()
  if (error) throw error
  return data as Disparo
}
export async function publicoDisparo(id: string): Promise<{ telefone: string; nome: string | null }[]> {
  if (!supabase) return Array.from({ length: 37 }, (_, i) => ({ telefone: `55619800${String(i).padStart(5, '0')}`, nome: ['Juliana', 'Marcos', 'Patrícia', 'Fernanda', 'Rafael'][i % 5] }))
  const { data, error } = await supabase.rpc('wa_publico_disparo', { p_disparo: id })
  if (error) throw error
  return data as { telefone: string; nome: string | null }[]
}
/** Manda o próximo lote; a tela chama de novo até restantes = 0. */
export async function enviarLote(id: string) { return chamarServidor('/api/whatsapp/disparo', { disparo_id: id }) }
export async function cancelarDisparo(id: string) {
  if (!supabase) { demo.disparos = demo.disparos.map((x) => (x.id === id ? { ...x, situacao: 'cancelado' } : x)); return }
  await supabase.from('whatsapp_disparos').update({ situacao: 'cancelado' }).eq('id', id)
}
export async function excluirDisparo(id: string) {
  if (!supabase) { demo.disparos = demo.disparos.filter((x) => x.id !== id); return }
  await supabase.from('whatsapp_disparos').delete().eq('id', id)
}
