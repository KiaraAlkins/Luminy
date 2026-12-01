import { supabase } from './supabase'

/** Histórico (quem mudou o quê) e Lixeira (o que foi excluído fica 30 dias). */
export type Evento = {
  id: number; cliente_id: string; tabela: string; registro_id: string; titulo: string | null
  acao: 'criou' | 'mudou' | 'excluiu' | 'restaurou'; mudancas: Record<string, [unknown, unknown]>; usuario_id: string | null; em: string
}
export type ItemLixeira = { id: number; cliente_id: string | null; tabela: string; registro_id: string; titulo: string | null; registro: Record<string, unknown>; apagado_por: string | null; apagado_em: string }

export const TIPOS: Record<string, { nome: string; link: (id: string) => string }> = {
  cards: { nome: 'Card', link: (id) => `/kanban?card=${id}` },
  ordens_servico: { nome: 'OS', link: (id) => `/ordens?os=${id}` },
  demandas: { nome: 'Demanda', link: (id) => `/demandas?d=${id}` },
  empresas: { nome: 'Empresa', link: (id) => `/eventos/empresas/${id}` },
  reunioes: { nome: 'Reunião', link: (id) => `/reunioes?r=${id}` },
  pautas: { nome: 'Ideia', link: () => '/pauta' },
  estoque_itens: { nome: 'Estoque', link: () => '/estoque' },
  eventos: { nome: 'Evento', link: () => '/eventos/agenda' },
  lancamentos: { nome: 'Gasto', link: () => '/financeiro' },
  contratos: { nome: 'Contrato', link: () => '/contratos' },
  notas_fiscais: { nome: 'Nota fiscal', link: () => '/contratos' },
  fornecedores: { nome: 'Fornecedor', link: () => '/comercial' },
  orcamentos: { nome: 'Orçamento', link: () => '/comercial' },
  tarefas: { nome: 'Tarefa pessoal', link: () => '/tarefas' },
}

const CAMPOS: Record<string, string> = {
  titulo: 'título', nome: 'nome', descricao: 'descrição', coluna_id: 'coluna', status: 'situação', situacao: 'situação', prazo: 'prazo', entrega_em: 'entrega',
  postagem_em: 'data de postagem', responsaveis: 'responsáveis', responsavel_id: 'responsável', participantes: 'participantes', prioridade: 'prioridade',
  legenda: 'legenda', briefing: 'briefing', valor: 'valor', etapa: 'etapa', quantidade: 'quantidade', inicio: 'data', local: 'local', pauta: 'pauta',
  ata: 'anotações', encaminhamentos: 'encaminhamentos', anexos: 'anexos', checklist: 'checklist', capa_path: 'capa', capa_cor: 'capa', tipo_conteudo: 'tipo',
  redes: 'redes', data: 'data', categoria: 'categoria', fim: 'fim', postado_em: 'postado', setor: 'setor', telefone: 'telefone', email: 'e-mail',
}
export const nomeCampo = (c: string) => CAMPOS[c] ?? c.replace(/_/g, ' ')

const hora = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
let demoHistorico: Evento[] = [
  { id: 9, cliente_id: 'hospital', tabela: 'cards', registro_id: 'k4', titulo: 'Carrossel Novembro Azul', acao: 'mudou', mudancas: { coluna_id: ['c2', 'c3'] }, usuario_id: 'p2', em: hora(12) },
  { id: 8, cliente_id: 'hospital', tabela: 'cards', registro_id: 'k3', titulo: 'Campanha da vacina da gripe', acao: 'mudou', mudancas: { responsaveis: [[], ['p1', 'p3']] }, usuario_id: 'p2', em: hora(40) },
  { id: 7, cliente_id: 'hospital', tabela: 'ordens_servico', registro_id: 'o1', titulo: 'OS 48213: Placa de identificação da nova UTI', acao: 'mudou', mudancas: { situacao: ['pendente', 'em_andamento'], responsavel_id: [null, 'p1'] }, usuario_id: 'p3', em: hora(95) },
  { id: 6, cliente_id: 'hospital', tabela: 'reunioes', registro_id: 'r1', titulo: 'Alinhamento semanal do marketing', acao: 'mudou', mudancas: { pauta: [null, 'alterado'] }, usuario_id: 'p4', em: hora(180) },
  { id: 5, cliente_id: 'hospital', tabela: 'empresas', registro_id: 'e1', titulo: 'Empresa X', acao: 'mudou', mudancas: { etapa: ['contato', 'reuniao'] }, usuario_id: 'p3', em: hora(60 * 26) },
  { id: 4, cliente_id: 'hospital', tabela: 'cards', registro_id: 'k6', titulo: 'Post Doação de sangue', acao: 'criou', mudancas: {}, usuario_id: 'p1', em: hora(60 * 28) },
  { id: 3, cliente_id: 'hospital', tabela: 'lancamentos', registro_id: 'l4', titulo: 'Camisetas da corrida Novembro Azul', acao: 'mudou', mudancas: { situacao: ['previsto', 'pago'] }, usuario_id: 'p1', em: hora(60 * 50) },
]
let demoLixeira: ItemLixeira[] = [
  { id: 2, cliente_id: 'hospital', tabela: 'cards', registro_id: 'kx', titulo: 'Story antigo de outubro', registro: {}, apagado_por: 'p2', apagado_em: hora(60 * 30) },
  { id: 1, cliente_id: 'hospital', tabela: 'empresas', registro_id: 'ex', titulo: 'Loja de Teste', registro: {}, apagado_por: 'p1', apagado_em: hora(60 * 24 * 12) },
]

export async function listarHistorico(clienteId: string, limite = 300): Promise<Evento[]> {
  if (!supabase) return [...demoHistorico]
  const { data, error } = await supabase.from('historico').select('*').eq('cliente_id', clienteId).order('em', { ascending: false }).limit(limite)
  if (error) throw error
  return data as Evento[]
}
export async function historicoDe(tabela: string, registroId: string): Promise<Evento[]> {
  if (!supabase) return demoHistorico.filter((e) => e.tabela === tabela && e.registro_id === registroId)
  const { data } = await supabase.from('historico').select('*').eq('tabela', tabela).eq('registro_id', registroId).order('em', { ascending: false }).limit(100)
  return (data ?? []) as Evento[]
}
export async function listarLixeira(clienteId: string): Promise<ItemLixeira[]> {
  if (!supabase) return [...demoLixeira]
  const { data, error } = await supabase.from('lixeira').select('id, cliente_id, tabela, registro_id, titulo, apagado_por, apagado_em')
    .or(`cliente_id.eq.${clienteId},cliente_id.is.null`).is('pai_id', null).order('apagado_em', { ascending: false })
  if (error) throw error
  return (data ?? []).map((x) => ({ ...x, registro: {} })) as ItemLixeira[]
}
export async function restaurarItem(id: number): Promise<string | null> {
  if (!supabase) { const i = demoLixeira.find((x) => x.id === id); demoLixeira = demoLixeira.filter((x) => x.id !== id); return i?.titulo ?? null }
  const { data, error } = await supabase.rpc('restaurar', { p_id: id })
  if (error) throw new Error(error.message)
  return data as string | null
}
export async function apagarDeVez(id: number) {
  if (!supabase) { demoLixeira = demoLixeira.filter((x) => x.id !== id); return }
  const { error } = await supabase.rpc('apagar_da_lixeira', { p_id: id })
  if (error) throw new Error(error.message)
}
export const diasRestantes = (apagadoEm: string, agora = Date.now()) => Math.max(0, 30 - Math.floor((agora - new Date(apagadoEm).getTime()) / 86_400_000))
/** Para as notificações: evento recente em que alguém pôs a pessoa como responsável/participante. */
export function meAtribuiu(e: Evento, eu: string): boolean {
  if (e.usuario_id === eu) return false
  for (const k of ['responsaveis', 'participantes', 'responsavel_id']) {
    const m = e.mudancas[k]; if (!m) continue
    const [antes, depois] = m
    const tinha = Array.isArray(antes) ? antes.includes(eu) : antes === eu
    const tem = Array.isArray(depois) ? depois.includes(eu) : depois === eu
    if (tem && !tinha) return true
  }
  return false
}
