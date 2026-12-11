import { dialogValues } from './DialogNodeEditor'

export type RuntimeRole = 'user' | 'bot'

export interface ChatOption {
  id: string
  label: string
}

export interface ChatMessage {
  id: string
  role: RuntimeRole
  text: string
  options?: ChatOption[]
  nodeId?: string
}

export interface RuntimeOutput {
  id: string
  name: string
  response?: unknown
}

export interface RuntimeNodeData {
  label?: unknown
  text?: unknown
  outputs?: RuntimeOutput[]
  conditionType?: unknown
  conditionValue?: unknown
  isOpen?: unknown
  isStart?: unknown
  waitForUserInput?: unknown
  variables?: unknown
  original?: unknown
  [key: string]: unknown
}

export interface RuntimeNode {
  id: string
  type?: string
  data: RuntimeNodeData
}

export interface RuntimeEdge {
  id?: string
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

export interface Session {
  currentNodeId: string | null
  context: Record<string, unknown>
  messages: ChatMessage[]
}

interface Graph {
  nodes: RuntimeNode[]
  nodeById: Map<string, RuntimeNode>
  outgoing: Map<string, RuntimeEdge[]>
  incoming: Map<string, RuntimeEdge[]>
  start: RuntimeNode | null
}

const defaultOutputId = '__tabula_default_output__'

function textValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

function isOptionsNode(node: RuntimeNode): boolean {
  return node.type === 'options'
}

export function nodeWaitsForInput(node: Pick<RuntimeNode, 'type' | 'data'>): boolean {
  if (node.type === 'options') return true
  return typeof node.data.waitForUserInput === 'boolean' ? node.data.waitForUserInput : node.type === 'question'
}

function isGatedNode(node: RuntimeNode): boolean {
  return hasCondition(node) && node.data.isOpen !== true
}

export function conditionTypeOf(data: RuntimeNodeData): 'intent' | 'entity' | 'validation' | 'boolean' {
  return data.conditionType === 'entity' || data.conditionType === 'validation' || data.conditionType === 'boolean' ? data.conditionType : 'intent'
}

function hasCondition(node: RuntimeNode): boolean {
  return textValue(node.data.conditionValue).length > 0
}

export function nodeResponseText(node: RuntimeNode): string {
  if (node.type === 'ibmDialog') {
    return dialogValues(node.data.original).texts.map(item => item.text).filter(Boolean).join('\n')
  }
  return textValue(node.data.text)
}

export function nodeOptions(node: RuntimeNode): ChatOption[] {
  if (!isOptionsNode(node)) return []
  const outputs = node.data.outputs?.length ? node.data.outputs : [{ id: defaultOutputId, name: 'Continuar' }]
  return outputs.map(output => ({ id: output.id, label: output.name || 'Opção sem nome' }))
}

function evaluateValidation(expression: string, context: Record<string, unknown>): boolean {
  const source = expression.trim()
  const comparison = source.match(/^\$([A-Za-z0-9_]+)\s*(==|!=)\s*"([^"]*)"$/)
  if (comparison) {
    const [, name, operator, expected] = comparison
    const actual = String(context[name] ?? '')
    return operator === '==' ? actual === expected : actual !== expected
  }
  const reference = source.match(/^\$([A-Za-z0-9_]+)$/)
  if (reference) {
    const value = context[reference[1]]
    return value === true || value === 'true' || (typeof value === 'string' && value.length > 0)
  }
  return false
}

function conditionMatches(node: RuntimeNode, text: string, context: Record<string, unknown>): boolean {
  const value = textValue(node.data.conditionValue)
  if (!value) return false
  const type = conditionTypeOf(node.data)
  if (type === 'validation') return evaluateValidation(value, context)
  if (type === 'boolean') return value === 'true'
  return normalize(text).includes(normalize(value))
}

/** A node is a candidate when free-text can select it: gated by a condition, or explicitly open. */
function isGlobalCandidate(node: RuntimeNode): boolean {
  return hasCondition(node) || node.data.isOpen === true
}

function matches(node: RuntimeNode, text: string, context: Record<string, unknown>): boolean {
  if (hasCondition(node) && node.data.isOpen !== true) return conditionMatches(node, text, context)
  return true
}

function applyContextVariables(node: RuntimeNode, context: Record<string, unknown>): void {
  const variables = node.data.variables
  if (!Array.isArray(variables)) return
  for (const variable of variables) {
    if (!variable || typeof variable !== 'object') continue
    const record = variable as Record<string, unknown>
    if (record.scope === 'context' && typeof record.name === 'string') {
      context[record.name] = record.value
    }
  }
}

function buildGraph(nodes: RuntimeNode[], edges: RuntimeEdge[]): Graph {
  const active = nodes.filter(node => node.type !== 'group')
  const nodeById = new Map(active.map(node => [node.id, node]))
  const outgoing = new Map<string, RuntimeEdge[]>()
  const incoming = new Map<string, RuntimeEdge[]>()
  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue
    const source = outgoing.get(edge.source) ?? []
    source.push(edge)
    outgoing.set(edge.source, source)
    const target = incoming.get(edge.target) ?? []
    target.push(edge)
    incoming.set(edge.target, target)
  }
  const start = active.find(node => node.data.isStart === true) ?? active.find(node => !(incoming.get(node.id)?.length))
  return { nodes: active, nodeById, outgoing, incoming, start: start ?? null }
}

function appendBot(session: Session, node: RuntimeNode, options?: ChatOption[]): Session {
  const text = nodeResponseText(node)
  if (!text && !(options?.length)) return session
  return {
    ...session,
    messages: [...session.messages, { id: crypto.randomUUID(), role: 'bot', text, ...(options?.length ? { options } : {}), nodeId: node.id }],
  }
}

function advance(session: Session, graph: Graph, nodeId: string, visited: Set<string>): Session {
  if (visited.has(nodeId)) return session
  const node = graph.nodeById.get(nodeId)
  if (!node) return session
  const nextVisited = new Set(visited).add(nodeId)
  applyContextVariables(node, session.context)
  let next: Session = { ...session, currentNodeId: nodeId, context: session.context }
  if (isOptionsNode(node)) {
    return appendBot(next, node, nodeOptions(node))
  }
  next = appendBot(next, node)
  if (nodeWaitsForInput(node)) return next
  const outs = graph.outgoing.get(nodeId) ?? []
  if (outs.length === 1) {
    const target = graph.nodeById.get(outs[0].target)
    if (!target || isGatedNode(target)) return next
    return advance(next, graph, target.id, nextVisited)
  }
  return next
}

export function createSession(nodes: RuntimeNode[], edges: RuntimeEdge[], initialContext: Record<string, unknown> = {}): Session {
  const graph = buildGraph(nodes, edges)
  const session: Session = { currentNodeId: null, context: { ...initialContext }, messages: [] }
  if (!graph.start) return session
  return advance(session, graph, graph.start.id, new Set())
}

export function sendMessage(session: Session, nodes: RuntimeNode[], edges: RuntimeEdge[], text: string): Session {
  const graph = buildGraph(nodes, edges)
  const input = text.trim()
  if (!input) return session
  const next: Session = { ...session, messages: [...session.messages, { id: crypto.randomUUID(), role: 'user', text: input }] }

  // 1. If we are at an options node, a typed label selects that option.
  if (next.currentNodeId) {
    const current = graph.nodeById.get(next.currentNodeId)
    if (current && isOptionsNode(current)) {
      const options = nodeOptions(current)
      const picked = options.find(option => normalize(input) === normalize(option.label) || normalize(input).includes(normalize(option.label)))
      if (picked) return chooseOptionFromGraph(next, graph, picked.id)
    }
  }

  // 2. Prefer a matching child reached from the current node.
  const outs = next.currentNodeId ? (graph.outgoing.get(next.currentNodeId) ?? []) : []
  for (const edge of outs) {
    const target = graph.nodeById.get(edge.target)
    if (target && matches(target, input, next.context)) return advance(next, graph, target.id, new Set())
  }

  // 3. Fall back to a global candidate anywhere in the flow.
  for (const node of graph.nodes) {
    if (isGlobalCandidate(node) && matches(node, input, next.context)) return advance(next, graph, node.id, new Set())
  }

  // 4. Nothing matched.
  return {
    ...next,
    messages: [...next.messages, { id: crypto.randomUUID(), role: 'bot', text: 'Não encontrei uma resposta para isso.' }],
  }
}

export function chooseOption(session: Session, nodes: RuntimeNode[], edges: RuntimeEdge[], optionId: string): Session {
  const graph = buildGraph(nodes, edges)
  return chooseOptionFromGraph(session, graph, optionId)
}

function chooseOptionFromGraph(session: Session, graph: Graph, optionId: string): Session {
  if (!session.currentNodeId) return session
  const current = graph.nodeById.get(session.currentNodeId)
  if (!current || !isOptionsNode(current)) return session
  const outputs = current.data.outputs?.length ? current.data.outputs : [{ id: defaultOutputId, name: 'Continuar' }]
  const output = outputs.find(item => item.id === optionId)
  let next: Session = session
  if (output && typeof output.response === 'string' && output.response.trim()) {
    next = { ...next, messages: [...next.messages, { id: crypto.randomUUID(), role: 'bot', text: output.response.trim(), nodeId: current.id }] }
  }
  const edge = (graph.outgoing.get(current.id) ?? []).find(item => (item.sourceHandle ?? defaultOutputId) === optionId)
  if (!edge) return next
  return advance(next, graph, edge.target, new Set([current.id]))
}
