import { NavLink } from 'react-router'

export function ProjectTabs({ projectId }: { projectId: string }) {
  const base = `/projects/${encodeURIComponent(projectId)}`
  return <nav className="project-tabs" aria-label="Áreas do projeto">
    <NavLink end to={base}>Fluxos</NavLink>
    <NavLink to={`${base}/nlu`}>Intenções e entidades</NavLink>
    <NavLink to={`${base}/ai-settings`}>IA e NLU</NavLink>
    <NavLink to={`${base}/knowledge`}>Conhecimento</NavLink>
    <NavLink to={`${base}/channels`}>Canais</NavLink>
  </nav>
}
