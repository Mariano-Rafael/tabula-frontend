import { useQuery } from '@tanstack/react-query'
import { request } from '../../shared/api/client'
import type { Flow, Page, Portfolio, Project } from '../../shared/api/types'
import { listRuntimeEvents, listRuntimeSessions, type RuntimeHistoryItem, type RuntimeSessionSummary } from '../editor/runtimeClient'
import { listAll, type AtendimentoFilterValue } from './AtendimentoFilter'

export interface LocalTestConversation {
  id: string
  projectId: string
  flowId: string
  versionId: string | null
  versionRevision: number | null
  canvasDirty: boolean
  createdBy: string
  state: 'ACTIVE' | 'CLOSED'
  openedAt: string
  closedAt: string | null
  source: 'BROWSER_SIMULATION'
}

export interface LocalTestMessage {
  id: string
  sequence: number
  role: 'user' | 'bot'
  text: string
  nodeId?: string | null
  options?: { id: string; label: string }[] | null
}

export interface SimulationOverview {
  portfolios: Portfolio[]
  projects: Project[]
  flows: Flow[]
  conversations: LocalTestConversation[]
  runtimeSessions: RuntimeSessionSummary[]
}

export async function listProjectRuntimeSessions(projectId: string, signal?: AbortSignal): Promise<RuntimeSessionSummary[]> {
  const items: RuntimeSessionSummary[] = []
  let page = 0
  let totalPages: number
  do {
    const result = await listRuntimeSessions(projectId, page, 100, signal)
    items.push(...result.data.items)
    totalPages = result.data.totalPages
    page++
  } while (page < totalPages)
  return items
}

export async function listAllRuntimeEvents(sessionId: string, signal?: AbortSignal): Promise<RuntimeHistoryItem[]> {
  const first = await listRuntimeEvents(sessionId, 0, 100, signal)
  const items = [...first.data.items]
  for (let page = 1; page < first.data.totalPages; page++) {
    const result = await listRuntimeEvents(sessionId, page, 100, signal)
    items.push(...result.data.items)
  }
  if (items.length !== first.data.totalElements || items.some((item, index) => index > 0 && item.revision !== items[index - 1].revision + 1)) {
    throw new Error('O histórico runtime retornado está incompleto.')
  }
  return items
}

async function mapLimited<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await work(items[index])
    }
  }))
  return results
}

export function useSimulationOverview(filter: AtendimentoFilterValue) {
  return useQuery({
    queryKey: ['local-test-overview', filter.portfolioId, filter.projectId],
    queryFn: async ({ signal }): Promise<SimulationOverview> => {
      const portfolios = await listAll<Portfolio>('/portfolios?includeArchived=true', signal)
      const selectedPortfolios = filter.portfolioId ? portfolios.filter(item => item.id === filter.portfolioId) : portfolios
      const projects = (await mapLimited(selectedPortfolios, portfolio => listAll<Project>(`/portfolios/${encodeURIComponent(portfolio.id)}/projects?includeArchived=true`, signal))).flat()
      const selectedProjects = filter.projectId ? projects.filter(item => item.id === filter.projectId) : projects
      const batches = await mapLimited(selectedProjects, async project => {
        const [conversations, runtimeSessions] = await Promise.all([listProjectSimulations(project.id, signal), listProjectRuntimeSessions(project.id, signal)])
        const flows = conversations.length || runtimeSessions.length ? await listAll<Flow>(`/projects/${encodeURIComponent(project.id)}/flows?includeArchived=true`, signal) : []
        return { conversations, runtimeSessions, flows: flows.filter(flow => flow.type === 'LOCAL' && !flow.targetId) }
      })
      return { portfolios: selectedPortfolios, projects: selectedProjects, flows: batches.flatMap(batch => batch.flows), conversations: batches.flatMap(batch => batch.conversations).sort((a, b) => b.openedAt.localeCompare(a.openedAt) || b.id.localeCompare(a.id)), runtimeSessions: batches.flatMap(batch => batch.runtimeSessions) }
    },
    select: data => ({ ...data, conversations: filter.flowId ? data.conversations.filter(item => item.flowId === filter.flowId) : data.conversations, runtimeSessions: filter.flowId ? data.runtimeSessions.filter(item => item.flowId === filter.flowId) : data.runtimeSessions }),
  })
}

export function isAtendimentoDateRangeValid(filter: AtendimentoFilterValue): boolean {
  if (!filter.dateFrom || !filter.dateTo) return true
  const from = Date.parse(filter.dateFrom)
  const to = Date.parse(filter.dateTo)
  return Number.isFinite(from) && Number.isFinite(to) && to >= from
}

export function filterByAtendimentoDate<T extends { openedAt?: string | null }>(items: T[], filter: AtendimentoFilterValue): T[] {
  if (!isAtendimentoDateRangeValid(filter)) return []
  const from = filter.dateFrom ? Date.parse(filter.dateFrom) : null
  const to = filter.dateTo ? Date.parse(filter.dateTo) + 60_000 - 1 : null
  return items.filter(item => {
    if (!filter.dateFrom && !filter.dateTo) return true
    if (!item.openedAt) return false
    const opened = Date.parse(item.openedAt)
    return Number.isFinite(opened) && (from === null || opened >= from) && (to === null || opened <= to)
  })
}

const pageSize = 20

export async function listProjectSimulations(projectId: string, signal?: AbortSignal): Promise<LocalTestConversation[]> {
  const items: LocalTestConversation[] = []
  let page = 0
  let totalPages: number
  do {
    const result = (await request<Page<LocalTestConversation>>(`/projects/${encodeURIComponent(projectId)}/local-test-conversations?page=${page}&size=100`, { signal })).data
    if (!Array.isArray(result.content) || !Number.isSafeInteger(result.totalPages) || result.totalPages < 0) throw new Error('Lista de atendimentos inválida.')
    items.push(...result.content)
    totalPages = result.totalPages
    page++
  } while (page < totalPages)
  return items
}

export function useFlowSimulations(projectId: string | null, flowId: string | null) {
  return useQuery({
    queryKey: ['local-test-conversations', projectId, 'all'],
    enabled: !!projectId && !!flowId,
    queryFn: ({ signal }) => listProjectSimulations(projectId!, signal),
    select: items => items.filter(item => item.flowId === flowId),
  })
}

export function useLocalTestConversations(projectId: string | null, page = 0, flowId: string | null = null) {
  const project = useQuery({
    queryKey: ['local-test-conversations', projectId, page],
    enabled: !!projectId && !flowId,
    queryFn: async ({ signal }) => (await request<Page<LocalTestConversation>>(`/projects/${encodeURIComponent(projectId!)}/local-test-conversations?page=${page}&size=${pageSize}`, { signal })).data,
  })
  const flow = useFlowSimulations(projectId, flowId)
  if (!flowId) return project
  return { ...flow, data: flow.data ? { content: flow.data.slice(page * pageSize, (page + 1) * pageSize), page, size: pageSize, totalElements: flow.data.length, totalPages: Math.ceil(flow.data.length / pageSize) } : undefined }
}

export function useLocalTestStats(projectId: string | null, flowId: string | null) {
  const project = useQuery({
    queryKey: ['local-test-stats', projectId], enabled: !!projectId && !flowId,
    queryFn: async ({ signal }) => (await request<{ total: number; active: number; closed: number }>(`/projects/${encodeURIComponent(projectId!)}/local-test-conversations/stats`, { signal })).data,
  })
  const flow = useFlowSimulations(projectId, flowId)
  if (!flowId) return project
  return { ...flow, data: flow.data ? { total: flow.data.length, active: flow.data.filter(item => item.state === 'ACTIVE').length, closed: flow.data.filter(item => item.state === 'CLOSED').length } : undefined }
}

export function useRuntimeHistory(id: string | null) {
  return useQuery({
    queryKey: ['runtime-session-events', id],
    enabled: !!id,
    queryFn: ({ signal }) => listAllRuntimeEvents(id!, signal),
  })
}

export function useLocalTestMessages(id: string | null) {
  return useQuery({
    queryKey: ['local-test-messages', id],
    enabled: !!id,
    queryFn: async ({ signal }) => (await request<LocalTestMessage[]>(`/local-test-conversations/${encodeURIComponent(id!)}/messages`, { signal })).data,
  })
}
