import { keepPreviousData, useQuery } from '@tanstack/react-query'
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

export interface RuntimeIntentStat {
  intent: string
  count: number
  avgConfidence: number | null
}

export interface RuntimeEntityStat {
  entity: string
  count: number
}

export interface RuntimeAnalytics {
  totalSessions: number
  totalTurns: number
  recognizedTurns: number
  fallbackTurns: number
  fallbackRate: number | null
  avgConfidence: number | null
  topIntents: RuntimeIntentStat[]
  topEntities: RuntimeEntityStat[]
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
    placeholderData: keepPreviousData,
    staleTime: 15_000,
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

export function useRuntimeAnalytics(projectIds: string[], filter: AtendimentoFilterValue, enabled: boolean) {
  const sortedIds = [...projectIds].sort()
  return useQuery({
    queryKey: ['runtime-analytics', sortedIds, filter.flowId, filter.dateFrom, filter.dateTo],
    enabled: enabled && sortedIds.length > 0 && isAtendimentoDateRangeValid(filter),
    queryFn: async ({ signal }): Promise<RuntimeAnalytics | null> => {
      const params = new URLSearchParams()
      if (filter.flowId) params.set('flowId', filter.flowId)
      if (filter.dateFrom) {
        const parsed = Date.parse(filter.dateFrom)
        if (Number.isFinite(parsed)) params.set('from', new Date(parsed).toISOString())
      }
      if (filter.dateTo) {
        const parsed = Date.parse(filter.dateTo)
        if (Number.isFinite(parsed)) params.set('to', new Date(parsed + 60_000 - 1).toISOString())
      }
      const suffix = params.toString() ? `?${params.toString()}` : ''
      const responses = await mapLimited(sortedIds, async projectId => {
        try {
          const result = await request<RuntimeAnalytics>(`/projects/${encodeURIComponent(projectId)}/runtime-analytics${suffix}`, { signal })
          return result.data
        } catch {
          return null
        }
      })
      const valid = responses.filter((item): item is RuntimeAnalytics => item !== null)
      if (!valid.length) return null
      let totalSessions = 0
      let totalTurns = 0
      let recognizedTurns = 0
      let fallbackTurns = 0
      let confWeightedSum = 0
      let confWeight = 0
      const intents = new Map<string, { count: number; confSum: number; confCount: number }>()
      const entities = new Map<string, number>()
      for (const item of valid) {
        totalSessions += item.totalSessions
        totalTurns += item.totalTurns
        recognizedTurns += item.recognizedTurns
        fallbackTurns += item.fallbackTurns
        if (item.avgConfidence !== null && item.recognizedTurns > 0) {
          confWeightedSum += item.avgConfidence * item.recognizedTurns
          confWeight += item.recognizedTurns
        }
        for (const stat of item.topIntents) {
          const prev = intents.get(stat.intent) ?? { count: 0, confSum: 0, confCount: 0 }
          prev.count += stat.count
          if (stat.avgConfidence !== null) {
            prev.confSum += stat.avgConfidence * stat.count
            prev.confCount += stat.count
          }
          intents.set(stat.intent, prev)
        }
        for (const ent of item.topEntities) {
          entities.set(ent.entity, (entities.get(ent.entity) ?? 0) + ent.count)
        }
      }
      const topIntents = [...intents.entries()]
        .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
        .slice(0, 8)
        .map(([intent, stat]) => ({ intent, count: stat.count, avgConfidence: stat.confCount > 0 ? stat.confSum / stat.confCount : null }))
      const topEntities = [...entities.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 8)
        .map(([entity, count]) => ({ entity, count }))
      return {
        totalSessions,
        totalTurns,
        recognizedTurns,
        fallbackTurns,
        fallbackRate: totalTurns > 0 ? fallbackTurns / totalTurns : null,
        avgConfidence: confWeight > 0 ? confWeightedSum / confWeight : null,
        topIntents,
        topEntities,
      }
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })
}

export function useLocalTestMessages(id: string | null) {
  return useQuery({
    queryKey: ['local-test-messages', id],
    enabled: !!id,
    queryFn: async ({ signal }) => (await request<LocalTestMessage[]>(`/local-test-conversations/${encodeURIComponent(id!)}/messages`, { signal })).data,
  })
}
