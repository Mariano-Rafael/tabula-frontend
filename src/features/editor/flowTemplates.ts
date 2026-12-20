import type { Edge, Node } from '@xyflow/react'

export interface FlowTemplate {
  id: string
  name: string
  description: string
  createdAt: string
  nodes: Node<Record<string, unknown>>[]
  edges: Edge[]
}

const STORAGE_KEY = 'tabula:templates:v1'

export function loadTemplates(): FlowTemplate[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is FlowTemplate =>
      !!item && typeof item === 'object'
      && typeof (item as FlowTemplate).id === 'string'
      && typeof (item as FlowTemplate).name === 'string'
      && Array.isArray((item as FlowTemplate).nodes)
      && Array.isArray((item as FlowTemplate).edges),
    )
  } catch {
    return []
  }
}

export function saveTemplates(templates: FlowTemplate[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(templates))
  } catch {
    // Ignora falha de quota ou ambiente sem localStorage
  }
}

export function createTemplate(params: {
  name: string
  description?: string
  nodes: Node<Record<string, unknown>>[]
  edges: Edge[]
}): FlowTemplate {
  return {
    id: crypto.randomUUID(),
    name: params.name.trim(),
    description: (params.description ?? '').trim(),
    createdAt: new Date().toISOString(),
    nodes: structuredClone(params.nodes),
    edges: structuredClone(params.edges),
  }
}
