import { Busca } from './barra/Busca'
import { Notificacoes } from './barra/Notificacoes'
import { Criar } from './barra/Criar'
import './barra/barra.css'

export function BarraSuperior() {
  return (
    <header className="barra">
      <Busca />
      <div className="barra__acoes">
        <Notificacoes />
        <Criar />
      </div>
    </header>
  )
}
