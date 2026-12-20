import type { Edge, Node } from '@xyflow/react'

export interface DiffCanvasDocument {
  nodes: Node<Record<string, unknown>>[]
  edges: Edge[]
  variables?: Record<string, unknown>
}

export interface NodeDiffItem {
  id: string
  label: string
  type: string
  status: 'added' | 'removed' | 'modified'
  changes?: string[]
}

export interface EdgeDiffItem {
  key: string
  sourceLabel: string
  targetLabel: string
  fallback: boolean
  status: 'added' | 'removed'
}

export interface VariableDiffItem {
  name: string
  status: 'added' | 'removed' | 'modified'
  before?: string
  after?: string
}

export interface CanvasDiffResult {
  nodes: NodeDiffItem[]
  edges: EdgeDiffItem[]
  variables: VariableDiffItem[]
  summary: {
    added: number
    removed: number
    modified: number
    total: number
  }
}

function nodeLabel(node: Node<Record<string, unknown>> | undefined, fallbackId: string): string {
  const label = typeof node?.data?.label === 'string' ? node.data.label.trim() : ''
  return label || fallbackId
}

function stableJson(value: unknown): string {
  return JSON.stringify(value ?? null)
}

function formatVarValue(value: unknown): string {
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

function describeNodeChanges(base: Node<Record<string, unknown>>, target: Node<Record<string, unknown>>): string[] {
  const changes: string[] = []
  const b = base.data ?? {}
  const t = target.data ?? {}
  if (stableJson(b.label ?? '') !== stableJson(t.label ?? '')) changes.push('Título')
  if (stableJson(b.text ?? '') !== stableJson(t.text ?? '')) changes.push('Resposta / Prompt')
  if (stableJson(b.conditionType ?? '') !== stableJson(t.conditionType ?? '') || stableJson(b.conditionValue ?? '') !== stableJson(t.conditionValue ?? '')) changes.push('Condição de entrada')
  if (Boolean(b.generative ?? base.type === 'generative') !== Boolean(t.generative ?? target.type === 'generative')) changes.push('Tipo de resposta')
  if (stableJson(b.generativeMaxTokens ?? 1024) !== stableJson(t.generativeMaxTokens ?? 1024) || stableJson(b.generativeLevel ?? 'balanced') !== stableJson(t.generativeLevel ?? 'balanced')) changes.push('Configuração de IA')
  if (Boolean(b.isStart) !== Boolean(t.isStart)) changes.push('Nó de início')
  if (Boolean(b.isOpen) !== Boolean(t.isOpen)) changes.push('Nó aberto')
  if (stableJson(b.waitForUserInput) !== stableJson(t.waitForUserInput)) changes.push('Aguardar resposta')
  if (stableJson(b.outputs ?? []) !== stableJson(t.outputs ?? [])) changes.push('Opções / Saídas')
  if (stableJson(b.variables ?? []) !== stableJson(t.variables ?? [])) changes.push('Variáveis atribuídas')
  if (stableJson(b.webhook ?? null) !== stableJson(t.webhook ?? null)) changes.push('Chamada de API')
  if (stableJson(b.agent ?? null) !== stableJson(t.agent ?? null)) changes.push('Agente IA')
  if (stableJson(b.note ?? null) !== stableJson(t.note ?? null)) changes.push('Nota adesiva')
  if ((base.parentId ?? null) !== (target.parentId ?? null)) changes.push('Módulo')
  return changes
}

function edgeSignature(edge: Edge): string {
  const fallback = (edge.data as Record<string, unknown> | undefined)?.isFallback === true ? '1' : '0'
  return `${edge.source}->${edge.target}:${edge.sourceHandle ?? ''}:${fallback}`
}

export function diffCanvasDocuments(base: DiffCanvasDocument, target: DiffCanvasDocument): CanvasDiffResult {
  const baseNodes = new Map(base.nodes.map(node => [node.id, node]))
  const targetNodes = new Map(target.nodes.map(node => [node.id, node]))

  const nodes: NodeDiffItem[] = []
  for (const [id, tNode] of targetNodes.entries()) {
    const bNode = baseNodes.get(id)
    if (!bNode) {
      nodes.push({ id, label: nodeLabel(tNode, id), type: tNode.type ?? 'text', status: 'added' })
    } else {
      const changes = describeNodeChanges(bNode, tNode)
      if (changes.length > 0) {
        nodes.push({ id, label: nodeLabel(tNode, id), type: tNode.type ?? 'text', status: 'modified', changes })
      }
    }
  }
  for (const [id, bNode] of baseNodes.entries()) {
    if (!targetNodes.has(id)) {
      nodes.push({ id, label: nodeLabel(bNode, id), type: bNode.type ?? 'text', status: 'removed' })
    }
  }

  const baseEdges = new Map(base.edges.map(edge => [edgeSignature(edge), edge]))
  const targetEdges = new Map(target.edges.map(edge => [edgeSignature(edge), edge]))
  const edges: EdgeDiffItem[] = []
  for (const [sig, tEdge] of targetEdges.entries()) {
    if (!baseEdges.has(sig)) {
      edges.push({
        key: sig,
        sourceLabel: nodeLabel(targetNodes.get(tEdge.source) ?? baseNodes.get(tEdge.source), tEdge.source),
        targetLabel: nodeLabel(targetNodes.get(tEdge.target) ?? baseNodes.get(tEdge.target), tEdge.target),
        fallback: (tEdge.data as Record<string, unknown> | undefined)?.isFallback === true,
        status: 'added',
      })
    }
  }
  for (const [sig, bEdge] of baseEdges.entries()) {
    if (!targetEdges.has(sig)) {
      edges.push({
        key: sig,
        sourceLabel: nodeLabel(baseNodes.get(bEdge.source) ?? targetNodes.get(bEdge.source), bEdge.source),
        targetLabel: nodeLabel(baseNodes.get(bEdge.target) ?? targetNodes.get(bEdge.target), bEdge.target),
        fallback: (bEdge.data as Record<string, unknown> | undefined)?.isFallback === true,
        status: 'removed',
      })
    }
  }

  const baseVars = base.variables ?? {}
  const targetVars = target.variables ?? {}
  const allVarKeys = new Set([...Object.keys(baseVars), ...Object.keys(targetVars)])
  const variables: VariableDiffItem[] = []
  for (const key of allVarKeys) {
    const displayName = key.startsWith('$') ? key : `$${key}`
    const inBase = Object.hasOwn(baseVars, key)
    const inTarget = Object.hasOwn(targetVars, key)
    if (!inBase && inTarget) {
      variables.push({ name: displayName, status: 'added', after: formatVarValue(targetVars[key]) })
    } else if (inBase && !inTarget) {
      variables.push({ name: displayName, status: 'removed', before: formatVarValue(baseVars[key]) })
    } else if (stableJson(baseVars[key]) !== stableJson(targetVars[key])) {
      variables.push({ name: displayName, status: 'modified', before: formatVarValue(baseVars[key]), after: formatVarValue(targetVars[key]) })
    }
  }

  const added = nodes.filter(i => i.status === 'added').length + edges.filter(i => i.status === 'added').length + variables.filter(i => i.status === 'added').length
  const removed = nodes.filter(i => i.status === 'removed').length + edges.filter(i => i.status === 'removed').length + variables.filter(i => i.status === 'removed').length
  const modified = nodes.filter(i => i.status === 'modified').length + variables.filter(i => i.status === 'modified').length

  return {
    nodes,
    edges,
    variables,
    summary: { added, removed, modified, total: added + removed + modified },
  }
}
