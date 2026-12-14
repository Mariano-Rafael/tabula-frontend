import { useQuery } from '@tanstack/react-query'
import { request } from '../../shared/api/client'
import type { Flow, Page, Portfolio, Project } from '../../shared/api/types'
import { isLocalFlow } from '../flows/localFlows'

export interface AtendimentoFilterValue {
  portfolioId: string | null
  projectId: string | null
  flowId: string | null
  dateFrom: string | null
  dateTo: string | null
}

export const emptyAtendimentoFilter: AtendimentoFilterValue = { portfolioId: null, projectId: null, flowId: null, dateFrom: null, dateTo: null }

export async function listAll<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const items: T[] = []
  let page = 0
  let totalPages = 1
  while (page < totalPages) {
    const { data } = await request<Page<T>>(`${path}${path.includes('?') ? '&' : '?'}page=${page}&size=100`, { signal })
    if (!Array.isArray(data.content) || !Number.isSafeInteger(data.totalPages) || data.totalPages < 0) throw new Error('Lista de filtros inválida.')
    items.push(...data.content)
    totalPages = data.totalPages
    page += 1
  }
  return items
}

export function useAtendimentoFlows(projectId: string | null) {
  return useQuery({ queryKey: ['atendimento-filter', 'flows', projectId], enabled: !!projectId, queryFn: async ({ signal }) => {
    const items = await listAll<Flow>(`/projects/${encodeURIComponent(projectId!)}/flows?includeArchived=true`, signal)
    const local = await Promise.all(items.map(item => isLocalFlow(item, signal)))
    return items.filter((_, index) => local[index])
  } })
}

export function AtendimentoFilter({ value, onChange }: { value: AtendimentoFilterValue; onChange: (value: AtendimentoFilterValue) => void }) {
  const portfolios = useQuery({ queryKey: ['atendimento-filter', 'portfolios'], queryFn: ({ signal }) => listAll<Portfolio>('/portfolios?includeArchived=true', signal) })
  const projects = useQuery({ queryKey: ['atendimento-filter', 'projects', value.portfolioId], enabled: !!value.portfolioId, queryFn: ({ signal }) => listAll<Project>(`/portfolios/${encodeURIComponent(value.portfolioId!)}/projects?includeArchived=true`, signal) })
  const flows = useAtendimentoFlows(value.projectId)

  return <div className="atendimento-filter">
    <label>Portfólio
      <select value={value.portfolioId ?? ''} onChange={event => onChange({ ...emptyAtendimentoFilter, portfolioId: event.target.value || null, dateFrom: value.dateFrom, dateTo: value.dateTo })}>
        <option value="">Todos</option>
        {portfolios.data?.map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? ' (arquivado)' : ''}</option>)}
      </select>
    </label>
    <label>Projeto
      <select value={value.projectId ?? ''} disabled={!value.portfolioId} onChange={event => onChange({ ...value, projectId: event.target.value || null, flowId: null })}>
        <option value="">Todos</option>
        {projects.data?.map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? ' (arquivado)' : ''}</option>)}
      </select>
    </label>
    <label>Fluxo
      <select value={value.flowId ?? ''} disabled={!value.projectId} onChange={event => onChange({ ...value, flowId: event.target.value || null })}>
        <option value="">Todos</option>
        {flows.data?.map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? ' (arquivado)' : ''}</option>)}
      </select>
    </label>
    <div className="atendimento-date-range" aria-label="Filtro por data e hora">
      <label>De (data e hora)<input type="datetime-local" value={value.dateFrom ?? ''} max={value.dateTo ?? undefined} onChange={event => onChange({ ...value, dateFrom: event.target.value || null })} /></label>
      <label>Até (data e hora)<input type="datetime-local" value={value.dateTo ?? ''} min={value.dateFrom ?? undefined} onChange={event => onChange({ ...value, dateTo: event.target.value || null })} /></label>
    </div>
    {(value.portfolioId || value.projectId || value.flowId || value.dateFrom || value.dateTo) && <div className="atendimento-filter-actions">
      {(value.dateFrom || value.dateTo) && <button type="button" className="text-link atendimento-date-clear" onClick={() => onChange({ ...value, dateFrom: null, dateTo: null })}>Limpar período</button>}
      <button type="button" className="text-link atendimento-date-clear" onClick={() => onChange(emptyAtendimentoFilter)}>Limpar filtros</button>
    </div>}
    {value.dateFrom && value.dateTo && Date.parse(value.dateTo) < Date.parse(value.dateFrom) && <p role="alert">A data/hora final deve ser igual ou posterior à inicial.</p>}
    {(portfolios.isPending || (value.portfolioId && projects.isPending) || (value.projectId && flows.isPending)) && <p role="status">Carregando filtros...</p>}
    {(portfolios.isError || projects.isError || flows.isError) && <p role="alert">Não foi possível carregar as opções do filtro. <button type="button" className="text-link" onClick={() => { if (portfolios.isError) void portfolios.refetch(); if (projects.isError) void projects.refetch(); if (flows.isError) void flows.refetch() }}>Tentar novamente</button></p>}
  </div>
}
