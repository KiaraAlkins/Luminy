import { NavLink } from 'react-router-dom'
import { MessageCircle, Send, Settings2 } from 'lucide-react'
import { useSessao } from '../../lib/sessao'

/** Abas do WhatsApp: Conversas · Disparos · Números (as duas últimas, só administradores). */
export function AbasWhatsApp() {
  const { ehAdminCliente } = useSessao()
  const abas = [
    { para: '/whatsapp', rotulo: 'Conversas', icone: MessageCircle, fim: true },
    ...(ehAdminCliente ? [{ para: '/whatsapp/disparos', rotulo: 'Disparos', icone: Send, fim: false }, { para: '/whatsapp/configurar', rotulo: 'Números e respostas', icone: Settings2, fim: false }] : []),
  ]
  return (
    <nav className="nav-meu-espaco" aria-label="WhatsApp">
      {abas.map(({ para, rotulo, icone: I, fim }) => <NavLink key={para} to={para} end={fim} className={({ isActive }) => `nav-meu-espaco__aba${isActive ? ' ativa' : ''}`}><I size={15} /> {rotulo}</NavLink>)}
    </nav>
  )
}
