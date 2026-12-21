import { NavLink } from 'react-router'

export function PortfolioTabs({ portfolioId }: { portfolioId: string }) {
  const base = `/portfolios/${encodeURIComponent(portfolioId)}`
  return <nav className="project-tabs" aria-label="Áreas do portfólio">
    <NavLink end to={base}>Projetos</NavLink>
    <NavLink to={`${base}/nlu`}>Intenções e entidades</NavLink>
    <NavLink to={`${base}/ai-settings`}>IA e NLU</NavLink>
    <NavLink to={`${base}/knowledge`}>Conhecimento</NavLink>
    <NavLink to={`${base}/channels`}>Canais</NavLink>
  </nav>
}
