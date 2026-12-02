/**
 * Servidor do Luminy na Cloudflare: entrega o site e cuida do WhatsApp.
 *  • /api/whatsapp/webhook  recebe as mensagens e os status da Meta (API oficial do WhatsApp)
 *  • /api/whatsapp/enviar   manda uma mensagem escrita pela equipe
 *  • /api/whatsapp/disparo  manda um disparo em lotes (só administradores)
 * As chaves ficam como "secrets" na Cloudflare: nunca vão para o navegador.
 * Sem as chaves, o resto do site funciona normalmente e o WhatsApp responde "não conectado".
 */
interface Env {
  ASSETS: { fetch: (r: Request) => Promise<Response> }
  SUPABASE_URL?: string
  SUPABASE_ANON_KEY?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  WHATSAPP_TOKEN?: string
  WHATSAPP_APP_SECRET?: string
  WHATSAPP_VERIFY_TOKEN?: string
}
const GRAPH = 'https://graph.facebook.com/v21.0'
const json = (dados: unknown, status = 200) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    try {
      if (url.pathname === '/api/whatsapp/webhook') return req.method === 'GET' ? verificar(url, env) : await receber(req, env)
      if (url.pathname === '/api/whatsapp/enviar' && req.method === 'POST') return await enviar(req, env)
      if (url.pathname === '/api/whatsapp/disparo' && req.method === 'POST') return await disparo(req, env)
      if (url.pathname === '/api/whatsapp/status') return json({ conectado: configurado(env) })
      return json({ erro: 'Não encontrado' }, 404)
    } catch (e) {
      return json({ erro: (e as Error).message || 'Erro no servidor' }, 500)
    }
  },
}

const configurado = (env: Env) => !!(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY && env.WHATSAPP_TOKEN && env.WHATSAPP_APP_SECRET)

// ---------------------------------------------------------------- Supabase (REST)
function sb(env: Env, chave: 'servico' | string) {
  const token = chave === 'servico' ? env.SUPABASE_SERVICE_ROLE_KEY! : chave
  const base = { apikey: chave === 'servico' ? env.SUPABASE_SERVICE_ROLE_KEY! : env.SUPABASE_ANON_KEY!, authorization: `Bearer ${token}`, 'content-type': 'application/json' }
  const rest = async (caminho: string, init: RequestInit = {}) => {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${caminho}`, { ...init, headers: { ...base, ...(init.headers as Record<string, string> | undefined) } })
    const texto = await r.text()
    if (!r.ok) throw new Error(`Supabase ${r.status}: ${texto.slice(0, 200)}`)
    return texto ? JSON.parse(texto) : null
  }
  return {
    get: (c: string) => rest(c),
    post: (c: string, corpo: unknown, prefer = 'return=representation') => rest(c, { method: 'POST', body: JSON.stringify(corpo), headers: { prefer } }),
    patch: (c: string, corpo: unknown) => rest(c, { method: 'PATCH', body: JSON.stringify(corpo), headers: { prefer: 'return=minimal' } }),
    rpc: (f: string, args: unknown) => rest(`rpc/${f}`, { method: 'POST', body: JSON.stringify(args) }),
    upload: async (caminho: string, corpo: ArrayBuffer, tipo: string) => {
      const r = await fetch(`${env.SUPABASE_URL}/storage/v1/object/whatsapp/${caminho}`, { method: 'POST', body: corpo, headers: { apikey: base.apikey, authorization: base.authorization, 'content-type': tipo, 'x-upsert': 'true' } })
      if (!r.ok) throw new Error('Falha ao guardar o arquivo')
    },
    linkAssinado: async (caminho: string) => {
      const r = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/whatsapp/${caminho}`, { method: 'POST', body: JSON.stringify({ expiresIn: 3600 }), headers: base })
      const d = await r.json() as { signedURL?: string }
      return d.signedURL ? `${env.SUPABASE_URL}/storage/v1${d.signedURL}` : null
    },
  }
}
const tokenUsuario = (req: Request) => req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''

// ---------------------------------------------------------------- Meta
async function graph(env: Env, caminho: string, corpo?: unknown) {
  const r = await fetch(`${GRAPH}/${caminho}`, corpo ? { method: 'POST', body: JSON.stringify(corpo), headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'content-type': 'application/json' } }
    : { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` } })
  const d = await r.json() as { error?: { message?: string; error_data?: { details?: string } }; messages?: { id: string }[]; url?: string; mime_type?: string }
  if (!r.ok || d.error) throw new Error(d.error?.error_data?.details ?? d.error?.message ?? `WhatsApp ${r.status}`)
  return d
}

function verificar(url: URL, env: Env) {
  if (url.searchParams.get('hub.mode') === 'subscribe' && env.WHATSAPP_VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === env.WHATSAPP_VERIFY_TOKEN)
    return new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 })
  return new Response('Proibido', { status: 403 })
}

async function assinaturaValida(corpo: string, assinatura: string | null, segredo: string) {
  if (!assinatura?.startsWith('sha256=')) return false
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(corpo)))
  const esperado = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
  const recebido = assinatura.slice(7)
  if (esperado.length !== recebido.length) return false
  let dif = 0
  for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i)
  return dif === 0
}

type MsgMeta = {
  id: string; from: string; to?: string; timestamp: string; type: string
  text?: { body: string }; image?: { id: string; caption?: string; mime_type?: string }; video?: { id: string; caption?: string; mime_type?: string }
  audio?: { id: string; mime_type?: string }; document?: { id: string; filename?: string; caption?: string; mime_type?: string }; sticker?: { id: string; mime_type?: string }
  button?: { text: string }; interactive?: { button_reply?: { title: string }; list_reply?: { title: string } }; location?: { latitude: number; longitude: number; name?: string }
}
type ValorMeta = { metadata?: { phone_number_id: string }; contacts?: { wa_id: string; profile?: { name?: string } }[]; messages?: MsgMeta[]; message_echoes?: MsgMeta[]; statuses?: { id: string; status: string; errors?: { title?: string }[] }[] }

/** Recebe mensagens e status. Sempre responde 200 rápido (senão a Meta reenvia). */
async function receber(req: Request, env: Env) {
  if (!configurado(env)) return new Response('não configurado', { status: 200 })
  const corpo = await req.text()
  if (!(await assinaturaValida(corpo, req.headers.get('x-hub-signature-256'), env.WHATSAPP_APP_SECRET!))) return new Response('assinatura inválida', { status: 401 })
  const dados = JSON.parse(corpo) as { entry?: { changes?: { value: ValorMeta }[] }[] }
  const db = sb(env, 'servico')
  for (const entrada of dados.entry ?? []) for (const mudanca of entrada.changes ?? []) {
    const v = mudanca.value
    for (const s of v.statuses ?? []) {
      const status = s.status === 'failed' ? 'erro' : ['sent', 'delivered', 'read'].includes(s.status) ? ({ sent: 'enviada', delivered: 'entregue', read: 'lida' } as Record<string, string>)[s.status] : null
      if (status) await db.patch(`whatsapp_mensagens?wa_id=eq.${encodeURIComponent(s.id)}`, { status, ...(s.errors?.[0]?.title ? { erro: s.errors[0].title } : {}) })
    }
    // Coexistência: o que a equipe responde pelo app no celular chega como "eco" e entra na conversa como mensagem enviada
    const recebidas = [...(v.messages ?? []).map((m) => ({ m, telefone: m.from, saida: false })), ...(v.message_echoes ?? []).filter((m) => m.to).map((m) => ({ m, telefone: m.to!, saida: true }))]
    if (!recebidas.length || !v.metadata) continue
    const [numero] = await db.get(`whatsapp_numeros?phone_number_id=eq.${encodeURIComponent(v.metadata.phone_number_id)}&select=id,cliente_id`) as { id: string; cliente_id: string }[]
    if (!numero) continue
    for (const { m, telefone, saida } of recebidas) {
      const nome = saida ? null : v.contacts?.find((c) => c.wa_id === telefone)?.profile?.name ?? null
      await db.post('whatsapp_contatos?on_conflict=cliente_id,telefone', { cliente_id: numero.cliente_id, telefone, nome }, 'resolution=ignore-duplicates,return=minimal')
      const [contato] = await db.get(`whatsapp_contatos?cliente_id=eq.${numero.cliente_id}&telefone=eq.${encodeURIComponent(telefone)}&select=id,nome`) as { id: string; nome: string | null }[]
      if (!contato.nome && nome) await db.patch(`whatsapp_contatos?id=eq.${contato.id}`, { nome })
      await db.post('whatsapp_conversas?on_conflict=numero_id,contato_id', { cliente_id: numero.cliente_id, numero_id: numero.id, contato_id: contato.id }, 'resolution=ignore-duplicates,return=minimal')
      const [conversa] = await db.get(`whatsapp_conversas?numero_id=eq.${numero.id}&contato_id=eq.${contato.id}&select=id`) as { id: string }[]

      let tipo = 'outro'; let texto: string | null = null; let midia: { id: string; mime_type?: string; filename?: string } | null = null
      if (m.text) { tipo = 'texto'; texto = m.text.body }
      else if (m.image) { tipo = 'imagem'; texto = m.image.caption ?? null; midia = m.image }
      else if (m.video) { tipo = 'video'; texto = m.video.caption ?? null; midia = m.video }
      else if (m.audio) { tipo = 'audio'; midia = m.audio }
      else if (m.document) { tipo = 'documento'; texto = m.document.caption ?? null; midia = m.document }
      else if (m.sticker) { tipo = 'imagem'; midia = m.sticker }
      else if (m.button) { tipo = 'texto'; texto = m.button.text }
      else if (m.interactive) { tipo = 'texto'; texto = m.interactive.button_reply?.title ?? m.interactive.list_reply?.title ?? null }
      else if (m.location) { tipo = 'texto'; texto = `📍 ${m.location.name ?? 'Localização'}: https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}` }
      else texto = 'Mensagem de um tipo que o Luminy ainda não mostra (veja no celular).'

      let midiaPath: string | null = null
      if (midia) {
        try {
          const info = await graph(env, midia.id)
          const arq = await fetch(info.url!, { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` } })
          const ext = (midia.filename?.split('.').pop() ?? (info.mime_type ?? midia.mime_type ?? '').split('/')[1]?.split(';')[0] ?? 'bin').slice(0, 8)
          midiaPath = `${numero.cliente_id}/${conversa.id}/${m.id.replace(/[^\w-]/g, '')}.${ext}`
          await db.upload(midiaPath, await arq.arrayBuffer(), info.mime_type ?? 'application/octet-stream')
        } catch { midiaPath = null }
      }
      await db.post('whatsapp_mensagens?on_conflict=wa_id', {
        conversa_id: conversa.id, cliente_id: numero.cliente_id, direcao: saida ? 'saida' : 'entrada', tipo, texto, midia_path: midiaPath, midia_nome: midia?.filename ?? null,
        status: saida ? 'enviada' : 'recebida', autor_id: null, wa_id: m.id, em: new Date(Number(m.timestamp) * 1000).toISOString(),
      }, 'resolution=ignore-duplicates,return=minimal')
      // "SAIR" ou "PARAR": não recebe mais disparos (LGPD)
      if (!saida && texto && /^\s*(sair|parar|pare|stop|descadastrar)\s*$/i.test(texto)) await db.patch(`whatsapp_contatos?id=eq.${contato.id}`, { descadastrado_em: new Date().toISOString(), aceita_disparos: false })
    }
  }
  return new Response('ok', { status: 200 })
}

type MensagemEnvio = { id: string; tipo: string; texto: string | null; midia_path: string | null; midia_nome: string | null; status: string; direcao: string
  whatsapp_conversas: { whatsapp_numeros: { phone_number_id: string | null; situacao: string }; whatsapp_contatos: { telefone: string } } }

/** A equipe escreveu uma mensagem (já salva como pendente): manda pelo número da conversa. */
async function enviar(req: Request, env: Env) {
  if (!configurado(env)) return json({ erro: 'O WhatsApp ainda não está conectado ao Luminy.' }, 503)
  const { mensagem_id } = await req.json() as { mensagem_id: string }
  // Lê com o login de quem enviou: as regras de acesso do banco garantem que a pessoa pode ver essa conversa
  const usuario = sb(env, tokenUsuario(req))
  const [m] = await usuario.get(`whatsapp_mensagens?id=eq.${mensagem_id}&select=id,tipo,texto,midia_path,midia_nome,status,direcao,whatsapp_conversas(whatsapp_numeros(phone_number_id,situacao),whatsapp_contatos(telefone))`) as MensagemEnvio[]
  if (!m || m.direcao !== 'saida') return json({ erro: 'Mensagem não encontrada.' }, 404)
  if (m.status !== 'pendente') return json({ ok: true })
  const numero = m.whatsapp_conversas.whatsapp_numeros
  const db = sb(env, 'servico')
  if (!numero.phone_number_id || numero.situacao !== 'conectado') {
    await db.patch(`whatsapp_mensagens?id=eq.${m.id}`, { status: 'erro', erro: 'Este número ainda não está conectado.' })
    return json({ erro: 'Este número ainda não está conectado.' }, 409)
  }
  try {
    const para = m.whatsapp_conversas.whatsapp_contatos.telefone
    let corpo: Record<string, unknown>
    if (m.midia_path && m.tipo !== 'texto') {
      const link = await db.linkAssinado(m.midia_path)
      const tipo = m.tipo === 'imagem' ? 'image' : m.tipo === 'video' ? 'video' : m.tipo === 'audio' ? 'audio' : 'document'
      corpo = { type: tipo, [tipo]: { link, ...(tipo !== 'audio' && m.texto ? { caption: m.texto } : {}), ...(tipo === 'document' ? { filename: m.midia_nome ?? 'arquivo' } : {}) } }
    } else corpo = { type: 'text', text: { body: m.texto ?? '', preview_url: true } }
    const r = await graph(env, `${numero.phone_number_id}/messages`, { messaging_product: 'whatsapp', to: para, ...corpo })
    await db.patch(`whatsapp_mensagens?id=eq.${m.id}`, { status: 'enviada', wa_id: r.messages?.[0]?.id ?? null })
    return json({ ok: true })
  } catch (e) {
    const erro = /24|re-engage|131047/i.test((e as Error).message) ? 'Passou de 24 horas desde a última mensagem do contato: só dá para mandar um modelo aprovado.' : (e as Error).message
    await db.patch(`whatsapp_mensagens?id=eq.${m.id}`, { status: 'erro', erro })
    return json({ erro }, 502)
  }
}

/** Disparo em lotes (a Cloudflare limita quantas chamadas cabem numa vez): a tela chama de novo até acabar. */
async function disparo(req: Request, env: Env) {
  if (!configurado(env)) return json({ erro: 'O WhatsApp ainda não está conectado ao Luminy.' }, 503)
  const { disparo_id } = await req.json() as { disparo_id: string }
  const usuario = sb(env, tokenUsuario(req))
  const [d] = await usuario.get(`whatsapp_disparos?id=eq.${disparo_id}&select=*,whatsapp_numeros(phone_number_id,situacao,disparos,limite_hora,limite_dia)`) as {
    id: string; cliente_id: string; numero_id: string; modelo: string; idioma: string; texto: string; situacao: string; enviados: number; falhas: number
    whatsapp_numeros: { phone_number_id: string | null; situacao: string; disparos: boolean; limite_hora: number; limite_dia: number } }[]
  if (!d) return json({ erro: 'Disparo não encontrado (só administradores fazem disparos).' }, 404)
  if (d.situacao === 'cancelado' || d.situacao === 'concluido') return json({ restantes: 0 })
  if (!d.whatsapp_numeros.phone_number_id || d.whatsapp_numeros.situacao !== 'conectado' || !d.whatsapp_numeros.disparos) return json({ erro: 'Este número não está liberado para disparos.' }, 409)
  const db = sb(env, 'servico')
  const publico = await usuario.rpc('wa_publico_disparo', { p_disparo: d.id }) as { telefone: string; nome: string | null }[]
  const feitos = await db.get(`whatsapp_mensagens?disparo_id=eq.${d.id}&select=whatsapp_conversas(whatsapp_contatos(telefone))`) as { whatsapp_conversas: { whatsapp_contatos: { telefone: string } } }[]
  const ja = new Set(feitos.map((f) => f.whatsapp_conversas.whatsapp_contatos.telefone))
  const faltam = publico.filter((p) => !ja.has(p.telefone))
  // Limite do número (por hora e por 24h): para antes de passar, e diz quando dá para continuar
  const [uso] = await db.rpc('wa_uso_disparos', { p_numero: d.numero_id }) as { hora: number; dia: number; libera_hora: string | null; libera_dia: string | null }[]
  const livreHora = d.whatsapp_numeros.limite_hora - (uso?.hora ?? 0)
  const livreDia = d.whatsapp_numeros.limite_dia - (uso?.dia ?? 0)
  if (faltam.length && (livreHora <= 0 || livreDia <= 0)) {
    await db.patch(`whatsapp_disparos?id=eq.${d.id}`, { situacao: 'enviando', total: publico.length })
    const pausa = livreDia <= 0 ? 'dia' : 'hora'
    return json({ restantes: faltam.length, enviados: 0, falhas: 0, total: publico.length, pausa, retomar_em: pausa === 'dia' ? uso.libera_dia : uso.libera_hora })
  }
  const lote = faltam.slice(0, Math.min(12, livreHora, livreDia))  // cada pessoa custa ~3 chamadas; cabe no limite do plano gratuito
  let enviados = 0; let falhas = 0
  await db.patch(`whatsapp_disparos?id=eq.${d.id}`, { situacao: 'enviando', total: publico.length })
  for (const p of lote) {
    const primeiro = (p.nome ?? '').trim().split(/\s+/)[0] || 'tudo bem'
    const conversa = await usuario.rpc('wa_abrir_conversa', { p_numero: d.numero_id, p_telefone: p.telefone, p_nome: p.nome }) as string
    let wa: string | null = null; let erro: string | null = null
    try {
      const r = await graph(env, `${d.whatsapp_numeros.phone_number_id}/messages`, {
        messaging_product: 'whatsapp', to: p.telefone, type: 'template',
        template: { name: d.modelo, language: { code: d.idioma }, ...(d.texto.includes('{nome}') ? { components: [{ type: 'body', parameters: [{ type: 'text', text: primeiro }] }] } : {}) },
      })
      wa = r.messages?.[0]?.id ?? null; enviados++
    } catch (e) { erro = (e as Error).message; falhas++ }
    await db.post('whatsapp_mensagens', { conversa_id: conversa, cliente_id: d.cliente_id, direcao: 'saida', tipo: 'modelo', texto: d.texto.replaceAll('{nome}', primeiro),
      status: erro ? 'erro' : 'enviada', erro, wa_id: wa, disparo_id: d.id, autor_id: null }, 'return=minimal')
  }
  const restantes = faltam.length - lote.length
  await db.patch(`whatsapp_disparos?id=eq.${d.id}`, { enviados: d.enviados + enviados, falhas: d.falhas + falhas, ...(restantes === 0 ? { situacao: 'concluido' } : {}) })
  return json({ restantes, enviados, falhas, total: publico.length })
}
