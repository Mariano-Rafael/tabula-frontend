import type { Edge, Node } from '@xyflow/react'

export interface FlowValidationIssue {
  id: string
  severity: 'error' | 'warning'
  nodeId?: string
  nodeLabel?: string
  message: string
}

interface ValidationNodeData {
  label?: unknown
  text?: unknown
  isStart?: unknown
  isOpen?: unknown
  conditionType?: unknown
  conditionValue?: unknown
  outputs?: unknown
  variables?: unknown
  [key: string]: unknown
}

const RESERVED_VARS = new Set(['input'])
const VAR_PATTERN = /\$([A-Za-z_][A-Za-z0-9_]*)/g

function extractVarRefs(text: string): string[] {
  const refs: string[] = []
  let match: RegExpExecArray | null
  VAR_PATTERN.lastIndex = 0
  while ((match = VAR_PATTERN.exec(text)) !== null) {
    refs.push(match[1])
  }
  return refs
}

export function validateFlow(params: {
  nodes: Node<ValidationNodeData>[]
  edges: Edge[]
  contextVariables?: Record<string, unknown>
  nluIntents?: string[]
  nluEntities?: string[]
}): FlowValidationIssue[] {
  const { nodes, edges, contextVariables, nluIntents, nluEntities } = params
  const issues: FlowValidationIssue[] = []
  const flowNodes = nodes.filter(node => node.type !== 'group')

  if (flowNodes.length === 0) return issues

  const startNodes = flowNodes.filter(node => node.data?.isStart === true)
  if (startNodes.length === 0) {
    issues.push({
      id: 'missing-start',
      severity: 'warning',
      message: 'Nenhum nó está marcado como "Nó de início".',
    })
  }

  const incomingTargets = new Set(edges.map(edge => edge.target))
  const declaredVars = new Set(
    Object.keys(contextVariables ?? {})
      .map(key => key.trim().replace(/^\$/, '').toLowerCase())
      .filter(Boolean),
  )
  const intentSet = nluIntents ? new Set(nluIntents) : null
  const entitySet = nluEntities ? new Set(nluEntities) : null

  for (const node of flowNodes) {
    const label = typeof node.data?.label === 'string' && node.data.label.trim() ? node.data.label.trim() : 'Nó sem título'
    const isStart = node.data?.isStart === true
    const isOpen = node.data?.isOpen === true

    // 1. Nó órfão (não é início, não é aberto e não recebe nenhuma conexão)
    if (!isStart && !isOpen && !incomingTargets.has(node.id)) {
      issues.push({
        id: `orphan-${node.id}`,
        severity: 'warning',
        nodeId: node.id,
        nodeLabel: label,
        message: 'Nó desconectado: nenhuma conexão leva até ele (e não é nó de início nem aberto).',
      })
    }

    // 2. Intenção / Entidade ausente na biblioteca NLU
    const condType = typeof node.data?.conditionType === 'string' ? node.data.conditionType : ''
    const condVal = typeof node.data?.conditionValue === 'string' ? node.data.conditionValue.trim() : ''
    if (condType === 'intent' && condVal && intentSet && !intentSet.has(condVal)) {
      issues.push({
        id: `missing-intent-${node.id}`,
        severity: 'error',
        nodeId: node.id,
        nodeLabel: label,
        message: `Intenção "#${condVal}" não encontrada na biblioteca NLU do projeto.`,
      })
    }
    if (condType === 'entity' && condVal && entitySet && !entitySet.has(condVal)) {
      issues.push({
        id: `missing-entity-${node.id}`,
        severity: 'error',
        nodeId: node.id,
        nodeLabel: label,
        message: `Entidade "@${condVal}" não encontrada na biblioteca NLU do projeto.`,
      })
    }

    // 3. Variáveis não declaradas em texto, condição de validação e atribuições
    const undeclared = new Set<string>()
    const checkText = (str: unknown) => {
      if (typeof str !== 'string' || !str) return
      for (const name of extractVarRefs(str)) {
        const lower = name.toLowerCase()
        if (!RESERVED_VARS.has(lower) && !declaredVars.has(lower)) undeclared.add(`$${name}`)
      }
    }
    checkText(node.data?.text)
    if (condType === 'validation') checkText(condVal)
    if (Array.isArray(node.data?.variables)) {
      for (const item of node.data.variables as Array<{ name?: unknown; value?: unknown }>) {
        if (typeof item?.name === 'string') {
          const clean = item.name.trim().replace(/^\$/, '')
          if (clean && !RESERVED_VARS.has(clean.toLowerCase()) && !declaredVars.has(clean.toLowerCase())) {
            undeclared.add(`$${clean}`)
          }
        }
        checkText(item?.value)
      }
    }
    if (node.type === 'webhook') {
      const wh = node.data?.webhook && typeof node.data.webhook === 'object' && !Array.isArray(node.data.webhook)
        ? node.data.webhook as { url?: unknown; body?: unknown; statusVar?: unknown; headers?: unknown; responseMappings?: unknown }
        : null
      const url = typeof wh?.url === 'string' ? wh.url.trim() : ''
      if (!url || (!/^https?:\/\//i.test(url) && !url.startsWith('$'))) {
        issues.push({
          id: `webhook-url-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          nodeLabel: label,
          message: 'Chamada de API sem URL HTTP/HTTPS configurada.',
        })
      }
      checkText(wh?.url)
      checkText(wh?.body)
      if (typeof wh?.statusVar === 'string' && wh.statusVar.trim()) {
        const clean = wh.statusVar.trim().replace(/^\$/, '')
        if (clean && !RESERVED_VARS.has(clean.toLowerCase()) && !declaredVars.has(clean.toLowerCase())) {
          undeclared.add(`$${clean}`)
        }
      }
      if (Array.isArray(wh?.headers)) {
        for (const h of wh.headers as Array<{ value?: unknown }>) checkText(h?.value)
      }
      if (Array.isArray(wh?.responseMappings)) {
        for (const m of wh.responseMappings as Array<{ targetVar?: unknown }>) {
          if (typeof m?.targetVar === 'string' && m.targetVar.trim()) {
            const clean = m.targetVar.trim().replace(/^\$/, '')
            if (clean && !RESERVED_VARS.has(clean.toLowerCase()) && !declaredVars.has(clean.toLowerCase())) {
              undeclared.add(`$${clean}`)
            }
          }
        }
      }
    }
    if (node.type === 'agent') {
      const ag = node.data?.agent && typeof node.data.agent === 'object' && !Array.isArray(node.data.agent)
        ? node.data.agent as { objective?: unknown; greeting?: unknown; captureVars?: unknown }
        : null
      const obj = typeof ag?.objective === 'string' ? ag.objective.trim() : ''
      if (!obj) {
        issues.push({
          id: `agent-objective-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          nodeLabel: label,
          message: 'Agente IA sem objetivo/instrução configurado.',
        })
      }
      checkText(ag?.objective)
      checkText(ag?.greeting)
      if (Array.isArray(ag?.captureVars)) {
        for (const v of ag.captureVars) {
          if (typeof v === 'string' && v.trim()) {
            const clean = v.trim().replace(/^\$/, '')
            if (clean && !RESERVED_VARS.has(clean.toLowerCase()) && !declaredVars.has(clean.toLowerCase())) {
              undeclared.add(`$${clean}`)
            }
          }
        }
      }
    }
    if (undeclared.size > 0) {
      issues.push({
        id: `undeclared-vars-${node.id}`,
        severity: 'warning',
        nodeId: node.id,
        nodeLabel: label,
        message: `Variável não criada em Variáveis de contexto: ${[...undeclared].join(', ')}.`,
      })
    }

    // 4. Resposta vazia em nós de conteúdo
    if (node.type !== 'ibmDialog' && node.type !== 'webhook' && node.type !== 'agent') {
      const text = typeof node.data?.text === 'string' ? node.data.text.trim() : ''
      const hasOptionResponses = node.type === 'options' && Array.isArray(node.data?.outputs)
        && (node.data.outputs as Array<{ name?: unknown; response?: unknown }>).some(o => typeof o?.response === 'string' && o.response.trim().length > 0)
      if (!text && !hasOptionResponses) {
        issues.push({
          id: `empty-response-${node.id}`,
          severity: 'warning',
          nodeId: node.id,
          nodeLabel: label,
          message: 'Nó sem texto de resposta configurado.',
        })
      }
    }
  }

  return issues
}
