import { useQuery } from '@tanstack/react-query'
import { request } from '../../shared/api/client'
import type { ConversationView, Page } from '../../shared/api/types'

export function useAtendimentos(projectId: string | null) {
  return useQuery({
    queryKey: ['atendimentos', projectId],
    enabled: !!projectId,
    queryFn: async ({ signal }) => (await request<Page<ConversationView>>(`/projects/${projectId}/conversations?page=0&size=100`, { signal })).data,
  })
}

const stateLabels: Record<string, string> = {
  ACTIVE: 'Ativo',
  OPENING: 'Abrindo',
  OPEN_FAILED: 'Falha ao abrir',
  OPEN_UNKNOWN: 'Aguardando',
  CLOSED: 'Encerrado',
  CLOSING: 'Encerrando',
  RESERVED: 'Reservado',
}

export function conversationStateLabel(state: string): string {
  return stateLabels[state] ?? state
}

export function conversationStateTone(state: string): string {
  if (state === 'ACTIVE') return 'active'
  if (state === 'CLOSED') return 'closed'
  if (state === 'OPEN_FAILED') return 'error'
  return 'pending'
}

export function formatOpenedAt(openedAt: string | null): string {
  if (!openedAt) return '—'
  const date = new Date(openedAt)
  return Number.isNaN(date.getTime()) ? openedAt : date.toLocaleString('pt-BR')
}
