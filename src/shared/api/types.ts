export interface Page<T> {
  content: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

export interface Portfolio {
  id: string
  name: string
  description: string | null
  archived: boolean
}

export interface Project {
  id: string
  portfolioId: string
  name: string
  description: string | null
  archived: boolean
}

export interface Flow {
  id: string
  projectId: string
  name: string
  type: 'DIALOG' | 'ACTION' | 'LOCAL'
  archived: boolean
  editorManaged?: boolean
  targetId?: string | null
}

export type ConversationMode = 'V1' | 'V2'

export interface ConversationView {
  id: string
  projectId: string
  targetId: string
  mode: ConversationMode
  state: string
  createdBy: string
  openedAt: string | null
  closedAt: string | null
  errorCode: string | null
}

export interface TurnView {
  id: string
  sequence: number
  state: string
  text: string
  output: Array<Record<string, unknown>>
  createdAt: string
  errorCode: string | null
}
