import { useQuery, useQueryClient } from '@tanstack/react-query'
import { addEdge, applyEdgeChanges, applyNodeChanges, Background, Controls, getViewportForBounds, Handle, MiniMap, Position, ReactFlow, useUpdateNodeInternals, type Connection, type Edge, type EdgeChange, type Node, type NodeChange, type NodeProps, type ReactFlowInstance, type Viewport } from '@xyflow/react'
import { toPng } from 'html-to-image'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useBeforeUnload } from 'react-router'
import { z } from 'zod'
import { ApiError, errorMessage, request } from '../../shared/api/client'
import { Button } from '../../shared/ui/button'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import { CanvasMenu, visualLabels } from './CanvasMenu'
import { CanvasResources, type ResourcePanelKind } from './CanvasResources'
import { createTemplate, loadTemplates, saveTemplates, type FlowTemplate } from './flowTemplates'
import { canvasEdgeTypes } from './CanvasEdge'
import { copySelection, pasteSelection } from './canvasClipboard'
import { alignNodes } from './alignment'
import { computeAutoLayout } from './autoLayout'
import { validateFlow } from './flowValidator'
import { AlignmentLines } from './AlignmentLines'
import { dialogValues } from './DialogNodeEditor'
import type { VisualNodeType } from './contracts'
import { useOutsideInspector } from './useOutsideInspector'
import { useDeleteNode } from './useDeleteNode'
import { useCanvasTheme } from './useCanvasTheme'
import { LocalChat } from './LocalChat'
import { RuntimeChat, type RuntimeTrace } from './RuntimeChat'
import { nodeWaitsForInput } from './localRuntime'
import type { RuntimeCanvas } from './runtimeClient'

const outputSchema = z.object({ id: z.string().min(1), name: z.string() }).passthrough()
const variableSchema = z.object({ id: z.string().min(1), name: z.string(), value: z.string(), scope: z.enum(['node', 'context']) }).passthrough()
const webhookHeaderSchema = z.object({ id: z.string().optional(), key: z.string(), value: z.string() }).passthrough()
const webhookMappingSchema = z.object({ id: z.string().optional(), jsonPath: z.string(), targetVar: z.string() }).passthrough()
const webhookSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
  url: z.string().optional(),
  headers: z.array(webhookHeaderSchema).optional(),
  body: z.string().optional(),
  statusVar: z.string().optional(),
  responseMappings: z.array(webhookMappingSchema).optional(),
}).passthrough()
const agentSchema = z.object({
  objective: z.string().optional(),
  greeting: z.string().optional(),
  maxTurns: z.number().optional(),
  useKnowledge: z.boolean().optional(),
  captureVars: z.array(z.string()).optional(),
  level: z.enum(['precise', 'balanced', 'creative']).optional(),
  maxTokens: z.number().optional(),
}).passthrough()
const stickyNoteSchema = z.object({ text: z.string(), color: z.enum(['yellow', 'pink', 'blue', 'green']).optional(), collapsed: z.boolean().optional() }).passthrough()
const dataSchema = z.object({ label: z.string().optional(), text: z.string().optional(), generative: z.boolean().optional(), generativeMaxTokens: z.number().optional(), generativeLevel: z.enum(['precise', 'balanced', 'creative']).optional(), reaskMessage: z.string().optional(), reaskMaxRetries: z.number().optional(), outputs: z.array(outputSchema).optional(), variables: z.union([z.array(variableSchema), z.record(z.string(), z.unknown())]).optional(), webhook: webhookSchema.optional(), agent: agentSchema.optional(), note: stickyNoteSchema.nullish() }).passthrough()
const nodeSchema = z.object({ id: z.string().min(1), type: z.string().optional(), position: z.object({ x: z.number(), y: z.number() }).passthrough(), data: dataSchema }).passthrough()
const edgeSchema = z.object({ id: z.string().min(1), source: z.string(), target: z.string(), sourceHandle: z.string().nullish(), targetHandle: z.string().nullish() }).passthrough()
const documentSchema = z.object({ schemaVersion: z.literal(1), nodes: z.array(nodeSchema), edges: z.array(edgeSchema), viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number() }).passthrough(), variables: z.record(z.string(), z.unknown()).optional(), ibm: z.record(z.string(), z.unknown()).optional() }).strict()
type LocalData = z.infer<typeof dataSchema>
type LocalNode = Node<LocalData>
type LocalEdge = Edge
type HistoryEntry = { nodes: LocalNode[]; edges: LocalEdge[]; contextVariables: Record<string, unknown> | undefined }
function cloneSnapshot(nodes: LocalNode[], edges: LocalEdge[], contextVariables: Record<string, unknown> | undefined): HistoryEntry {
  return structuredClone({ nodes, edges, contextVariables })
}
const defaultOutputId = '__tabula_default_output__'
const conditionColors = { intent: '#4d7cff', entity: '#00c896', validation: '#a855f7', boolean: '#ffb020' }
const conditionSymbols = { intent: '#', entity: '@', validation: '$', boolean: '' }
type StickyColor = 'yellow' | 'pink' | 'blue' | 'green'
type StickyNote = { text: string; color?: StickyColor; collapsed?: boolean }
const stickyColors: { id: StickyColor; label: string }[] = [
  { id: 'yellow', label: 'Amarelo' },
  { id: 'pink', label: 'Rosa' },
  { id: 'blue', label: 'Azul' },
  { id: 'green', label: 'Verde' },
]
export const NodeActions = createContext<{ editing: boolean; remove: (id: string) => void; renameOutput: (id: string, outputId: string, name: string) => void; addOutput: (id: string) => void; setWait: (id: string, wait: boolean) => void; setNote?: (id: string, note: StickyNote | null) => void; optionTargetIds?: Set<string>; fallbackTargetIds?: Set<string> } | null>(null)
function conditionType(data: LocalData): 'intent' | 'entity' | 'validation' | 'boolean' {
  return data.conditionType === 'entity' || data.conditionType === 'validation' || data.conditionType === 'boolean' ? data.conditionType : 'intent'
}
function entryConditionText(data: LocalData, fromOptions = false, isFallbackNode = false) {
  if (isFallbackNode) return 'Fallback'
  const value = textValue(data.conditionValue).trim()
  if (value) {
    const kind = conditionType(data)
    if (kind === 'boolean') return value
    if (kind === 'validation') return /[#@$()&|!]/.test(value) ? value : `$${value}`
    return `${conditionSymbols[kind]} ${value}`
  }
  const original = data.original && typeof data.original === 'object' && !Array.isArray(data.original) ? data.original as Record<string, unknown> : null
  const raw = textValue(data.conditions ?? data.condition ?? original?.conditions).trim()
  if (raw && raw !== 'true') return raw
  if (data.isOpen === true) return 'Qualquer mensagem'
  return fromOptions ? '' : 'Sem condição específica'
}
function nodeColor(data: LocalData, type?: string) {
  if (type === 'agent') return '#334155'
  if (data.generative === true || type === 'generative') return '#00c896'
  if (type === 'webhook') return '#f59e0b'
  if (data.isOpen === true) return '#ff495c'
  if (type === 'options') return '#00c2e0'
  return '#4d7cff'
}
function textValue(value: unknown) { return typeof value === 'string' ? value : '' }
function normalizeVarToken(name: string) {
  const trimmed = name.trim()
  return trimmed.startsWith('$') ? trimmed : `$${trimmed}`
}

function renderHighlightedVars(text: string) {
  const parts = text.split(/(\$[A-Za-z_][A-Za-z0-9_]*)/g)
  if (parts.length === 1) return text
  return parts.map((part, index) => (index % 2 === 1
    ? <mark className="node-var-token" key={index}>{part}</mark>
    : part))
}

export function LocalNodeView({ id, data, type }: NodeProps<LocalNode>) {
  const update = useUpdateNodeInternals()
  const actions = useContext(NodeActions)
  useEffect(() => { update(id) }, [id, data.outputs, update])
  if (!actions) throw new Error('NodeActions ausente no canvas.')
  const label = type === 'ibmDialog' ? 'Dialog' : type === 'group' ? 'Grupo' : type === 'question' ? 'Pergunta' : type === 'text' || type === 'generative' || type === 'options' || type === 'webhook' || type === 'agent' ? visualLabels[type === 'generative' ? 'text' : type] : 'Nó desconhecido'
  const generative = data.generative ?? type === 'generative'
  const response = data.text ?? (type === 'ibmDialog' ? dialogValues(data.original).texts.map(item => item.text).join('\n') : '')
  const entryCondition = entryConditionText(data, actions.optionTargetIds?.has(id) === true, actions.fallbackTargetIds?.has(id) === true)
  const waits = nodeWaitsForInput({ type, data })
  const canSetWait = type === 'text' || type === 'generative' || type === 'question'
  const knownWaitValue = data.waitForUserInput === undefined || typeof data.waitForUserInput === 'boolean'
  const note = data.note ?? null
  const noteHasContent = Boolean(note?.text?.trim())
  const noteVisible = Boolean(note && !note.collapsed)
  return <div className={`diagram-node local-node diagram-node-${type === 'agent' ? 'agent' : generative ? 'generative' : type === 'webhook' ? 'webhook' : type === 'options' ? 'options' : 'text'}${waits ? ' diagram-node-question' : ''}`} style={{ '--node-accent': nodeColor(data, type) } as CSSProperties}>
    {noteVisible && note && <div className={`local-node-sticky sticky-${note.color ?? 'yellow'} nodrag nopan`} onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>
      <div className="local-node-sticky-bar">
        <span className="local-node-sticky-title">Nota</span>
        <div className="local-node-sticky-actions">
          {actions.editing && stickyColors.map(item => <button key={item.id} type="button" className={`sticky-dot sticky-dot-${item.id}${(note.color ?? 'yellow') === item.id ? ' is-active' : ''}`} aria-label={`Cor ${item.label} da nota`} title={item.label} onClick={() => actions.setNote?.(id, { ...note, color: item.id })} />)}
          <button type="button" className="local-node-sticky-close" aria-label={`Fechar nota de ${data.label || label}`} title="Fechar nota (mantém o conteúdo)" onClick={() => actions.setNote?.(id, { ...note, collapsed: true })}>×</button>
        </div>
      </div>
      <textarea aria-label={`Nota de ${data.label || label}`} placeholder="Escreva uma anotação..." value={note.text} disabled={!actions.editing} rows={2} onChange={event => actions.setNote?.(id, { ...note, text: event.target.value })} />
    </div>}
    <div className="local-node-header"><div className="local-node-badges">
      {(canSetWait || type === 'options') && <button type="button" className="local-node-wait-toggle nodrag nopan" aria-label={`Aguardar resposta em ${data.label || label}`} aria-pressed={waits} disabled={!actions.editing || !canSetWait || !knownWaitValue} title={type === 'options' ? 'Nós de opções aguardam a escolha do usuário.' : !knownWaitValue ? 'Comportamento não reconhecido; valor preservado.' : waits ? 'Aguardando resposta do usuário' : 'Ativar espera por resposta'} onClick={event => { event.stopPropagation(); actions.setWait(id, !waits) }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg></button>}
      {(type === 'text' || type === 'question') && !generative && <span className="local-node-text-icon" role="img" aria-label="Padrão" title="Padrão"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" /><path d="M8 9h8M8 13h5" /></svg></span>}{data.isOpen === true && <span title="Nó aberto: acessível de qualquer ponto do fluxo quando sua condição corresponder">Aberto</span>}{generative && <b className="local-node-generative" title="Resposta Generativa">✦</b>}{type === 'options' && <b title="Opções">⊞</b>}{type === 'webhook' && <b className="local-node-webhook-icon" title="Chamadas de API"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></svg></b>}{type === 'agent' && <b className="local-node-agent-icon" title="Agente IA"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 4v4M9 13h.01M15 13h.01M9 16h6" /></svg></b>}</div><strong className="diagram-node-title">{data.label || label}</strong>
      {note ? <button className={`local-node-note-badge sticky-${note.color ?? 'yellow'}${noteHasContent ? ' has-content' : ''} nodrag nopan`} type="button" aria-label={note.collapsed ? `Mostrar nota de ${data.label || label}` : `Esconder nota de ${data.label || label}`} aria-pressed={!note.collapsed} title={noteHasContent ? `Nota: ${note.text.trim().slice(0, 80)} (clique para ${note.collapsed ? 'mostrar' : 'esconder'})` : `Nota vazia (clique para ${note.collapsed ? 'mostrar' : 'esconder'})`} onClick={event => { event.stopPropagation(); actions.setNote?.(id, { ...note, collapsed: !note.collapsed }) }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 4h14v11l-5 5H5V4Z" /><path d="M14 20v-5h5" /></svg></button>
        : actions.editing && <button className="local-node-note-btn nodrag" type="button" aria-label={`Adicionar nota em ${data.label || label}`} title="Adicionar nota adesiva" onClick={event => { event.stopPropagation(); actions.setNote?.(id, { text: '', color: 'yellow', collapsed: false }) }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M5 4h14v11l-5 5H5V4Z" /><path d="M14 20v-5h5" /></svg></button>}
      {actions.editing && <button className="local-node-delete nodrag" type="button" aria-label={`Excluir ${data.label || label}`} onClick={event => { event.stopPropagation(); actions.remove(id) }}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M9 6V4h6v2m-9 0 1 14h10l1-14M10 10v6m4-6v6" /></svg></button>}</div>
    <div className="local-node-condition" aria-label={entryCondition ? `Condição de entrada: ${entryCondition}` : 'Sem condição de entrada'}>{entryCondition ? <strong>{renderHighlightedVars(entryCondition)}</strong> : null}</div>
    <div className="local-node-ports">
      <div className="local-node-input"><Handle type="target" position={Position.Left} style={{ background: nodeColor(data, type) }} /><span>Entrada</span></div>
      {type !== 'options' && type !== 'agent' && <div className="local-node-outputs">{(data.outputs?.length ? data.outputs : [{ id: defaultOutputId, name: 'Saída' }]).map(output => <div className="local-output" key={output.id}><span>Saída</span><Handle type="source" position={Position.Right} id={output.id} style={{ background: nodeColor(data, type) }} /></div>)}</div>}
    </div>
    {type === 'webhook' ? <div className="local-node-webhook">
      <span>Chamada de API</span>
      <div className="local-node-webhook-line">
        <strong className="webhook-method-badge">{data.webhook?.method || 'GET'}</strong>
        <code>{data.webhook?.url?.trim() ? renderHighlightedVars(data.webhook.url.trim()) : 'URL não configurada'}</code>
      </div>
      {(data.webhook?.responseMappings?.length ?? 0) > 0 && <small>{data.webhook!.responseMappings!.length} mapeamento(s) de resposta</small>}
    </div> : type === 'agent' ? <div className="local-node-agent">
      <span>Objetivo do Agente</span>
      <p>{data.agent?.objective?.trim() ? renderHighlightedVars(data.agent.objective.trim()) : 'Objetivo não configurado'}</p>
      <div className="local-node-agent-meta">
        <span>máx. {data.agent?.maxTurns ?? 5} turnos</span>
        {data.agent?.useKnowledge !== false && <span>RAG ativo</span>}
        {(data.agent?.captureVars?.length ?? 0) > 0 && <span>{data.agent!.captureVars!.length} var(s)</span>}
      </div>
    </div> : <div className="local-node-response"><span>Resposta</span><p>{response ? renderHighlightedVars(response) : 'Sem resposta'}</p></div>}
    {type === 'agent' && <div className="local-node-options nodrag nopan"><span>Saídas do agente</span>{(data.outputs?.length ? data.outputs : [{ id: defaultOutputId, name: 'Concluído' }]).map((output, index) => <div className="local-node-option" key={output.id}><input aria-label={`Saída ${index + 1} de ${data.label || label}`} value={output.name} disabled={!actions.editing} onClick={event => event.stopPropagation()} onChange={event => actions.renameOutput(id, output.id, event.target.value)} /><Handle type="source" position={Position.Right} id={output.id} style={{ background: nodeColor(data, type) }} /></div>)}{actions.editing && <button className="local-node-add-option" type="button" onClick={event => { event.stopPropagation(); actions.addOutput(id) }}>+ Adicionar saída</button>}</div>}
    {type === 'options' && <div className="local-node-options nodrag nopan"><span>Botões de resposta</span>{(data.outputs?.length ? data.outputs : [{ id: defaultOutputId, name: 'Opção 1' }]).map((output, index) => <div className="local-node-option" key={output.id}><input aria-label={`Opção ${index + 1} de ${data.label || label}`} value={output.name} disabled={!actions.editing} onClick={event => event.stopPropagation()} onChange={event => actions.renameOutput(id, output.id, event.target.value)} /><Handle type="source" position={Position.Right} id={output.id} style={{ background: nodeColor(data, type) }} /></div>)}{actions.editing && <button className="local-node-add-option" type="button" onClick={event => { event.stopPropagation(); actions.addOutput(id) }}>+ Adicionar opção</button>}</div>}
    {data.reaskMessage?.trim() && <div className="local-node-reask-badge" title={`Repergunta (${data.reaskMaxRetries ?? 2}×): ${data.reaskMessage.trim()}`}><span>↺ Re-ask · até {data.reaskMaxRetries ?? 2}×</span></div>}
  </div>
}
function ModuleView({ id, data }: NodeProps<LocalNode>) {
  const actions = useContext(NodeActions)
  if (!actions) throw new Error('NodeActions ausente no canvas.')
  return <div className="local-module"><strong>{data.label || 'Módulo'}</strong>{actions.editing && <button className="local-module-delete nodrag" type="button" aria-label={`Excluir ${data.label || 'Módulo'}`} onClick={event => { event.stopPropagation(); actions.remove(id) }}>×</button>}</div>
}
const localTypes = { text: LocalNodeView, generative: LocalNodeView, question: LocalNodeView, options: LocalNodeView, webhook: LocalNodeView, agent: LocalNodeView, ibmDialog: LocalNodeView, group: ModuleView }

function revision(etag: string | null): number {
  if (!etag || !/^"[1-9]\d*"$/.test(etag)) throw new Error('A API retornou uma revisão de canvas inválida.')
  const value = Number(etag.slice(1, -1))
  if (!Number.isSafeInteger(value)) throw new Error('A API retornou uma revisão de canvas inválida.')
  return value
}

export function LocalCanvas({ flowId, projectId, source, canEdit, onDirtyChange, onSavingChange, managed = false, projectName, flowName }: {
  flowId: string; projectId?: string; source: string | null; canEdit: boolean; onDirtyChange: (dirty: boolean) => void; onSavingChange: (saving: boolean) => void; managed?: boolean; projectName?: string; flowName?: string
}) {
  const client = useQueryClient()
  const confirm = useConfirm()
  const { theme, toggle } = useCanvasTheme()
  const queryKey = ['local-canvas', flowId, source, managed]
  const query = useQuery({ queryKey, staleTime: Infinity, queryFn: async ({ signal }) => {
    if (source) {
      const version = await request<{ flowId: string; state: string }>(`/versions/${encodeURIComponent(source)}`, { signal })
      if (version.data.flowId !== flowId || (!managed && version.data.state !== 'READY')) throw new Error('A versão não pertence a este fluxo ou não está pronta.')
    }
    if (managed && !source) throw new Error('Selecione uma versão para editar.')
    const result = await request<unknown>(managed ? `/versions/${encodeURIComponent(source!)}/canvas` : source ? `/versions/${encodeURIComponent(source)}/export` : `/flows/${encodeURIComponent(flowId)}/draft`, { signal })
    const parsed = documentSchema.safeParse(result.data)
    if (!parsed.success) throw new Error('Documento do canvas incompatível. Nenhum dado foi alterado.')
    if (parsed.data.ibm !== undefined) throw new Error('Este documento não está disponível nesta interface.')
    return { document: parsed.data, revision: source && !managed ? null : revision(result.etag) }
  } })
  const nluQuery = useQuery({
    queryKey: ['project-nlu-names', projectId],
    enabled: !!projectId,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const result = await request<{ intents?: { name: string }[]; entities?: { name: string }[] }>(`/projects/${encodeURIComponent(projectId!)}/nlu-library`, { signal })
      return {
        intents: (result.data?.intents ?? []).map(item => item.name).filter(Boolean),
        entities: (result.data?.entities ?? []).map(item => item.name).filter(Boolean),
      }
    },
  })
  const [nodes, setNodes] = useState<LocalNode[]>([])
  const [edges, setEdges] = useState<LocalEdge[]>([])
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 })
  const [contextVariables, setContextVariables] = useState<Record<string, unknown> | undefined>()
  const [templates, setTemplates] = useState<FlowTemplate[]>(() => loadTemplates())
  const [resourcePanel, setResourcePanel] = useState<ResourcePanelKind | null>(null)
  const lastResourcePanelRef = useRef<ResourcePanelKind>('variables')
  const [selected, setSelected] = useState<string | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null)
  const lastInspectorRef = useRef<{ node?: LocalNode; edgeId?: string; edgeObj?: LocalEdge | null } | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<Set<string>>(new Set())
  const [lines, setLines] = useState<{ horizontal?: number; vertical?: number }>({})
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [chatBusy, setChatBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchIndex, setSearchIndex] = useState(0)
  const [validatorOpen, setValidatorOpen] = useState(false)
  const [runtimeTrace, setRuntimeTrace] = useState<RuntimeTrace | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const exportCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  const initialized = useRef<typeof query.data>(undefined)
  const removingNode = useRef(false)
  const canvasRef = useRef<HTMLDivElement>(null)
  const exportingRef = useRef(false)
  const pastRef = useRef<HistoryEntry[]>([])
  const futureRef = useRef<HistoryEntry[]>([])
  const lastHistoryRef = useRef<{ kind: 'discrete' | 'edit'; at: number }>({ kind: 'discrete', at: 0 })
  const draggingRef = useRef(false)
  useEffect(() => () => { if (exportCloseTimer.current) clearTimeout(exportCloseTimer.current) }, [])
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<LocalNode, LocalEdge> | null>(null)
  const mousePosition = useRef<{ x: number; y: number } | null>(null)
  const clipboard = useRef<ReturnType<typeof copySelection<LocalNode, LocalEdge>> | null>(null)
  const pasteCount = useRef(0)
  const inspectorRef = useOutsideInspector(selected !== null || selectedEdge !== null, false, () => { setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setSelectedEdgeIds(new Set()) })
  const editing = canEdit && (managed || !source) && !busy && !conflict && !chatBusy
  const current = useRef({ editing, selected, selectedIds, selectedEdge, selectedEdgeIds, nodes, flowId, source })
  current.current = { editing, selected, selectedIds, selectedEdge, selectedEdgeIds, nodes, flowId, source }
  useDeleteNode(editing && (selectedIds.size > 0 || selected !== null || selectedEdge !== null || selectedEdgeIds.size > 0), () => { void removeSelected() }, true)
  function resetHistory() { pastRef.current = []; futureRef.current = []; draggingRef.current = false }
  function recordHistory(kind: 'discrete' | 'edit' = 'discrete') {
    const now = Date.now()
    if (kind === 'edit' && lastHistoryRef.current.kind === 'edit' && now - lastHistoryRef.current.at < 600) {
      lastHistoryRef.current.at = now
      return
    }
    lastHistoryRef.current = { kind, at: now }
    pastRef.current = [...pastRef.current.slice(-49), cloneSnapshot(nodes, edges, contextVariables)]
    futureRef.current = []
  }
  function undo() {
    if (!editing || pastRef.current.length === 0) return
    const previous = pastRef.current[pastRef.current.length - 1]
    pastRef.current = pastRef.current.slice(0, -1)
    futureRef.current = [...futureRef.current.slice(-49), cloneSnapshot(nodes, edges, contextVariables)]
    lastHistoryRef.current = { kind: 'discrete', at: 0 }
    setNodes(previous.nodes)
    setEdges(previous.edges)
    setContextVariables(previous.contextVariables)
    setSelected(prev => prev && previous.nodes.some(node => node.id === prev) ? prev : null)
    setSelectedEdge(prev => prev && previous.edges.some(edge => edge.id === prev) ? prev : null)
    setSelectedIds(new Set()); setSelectedEdgeIds(new Set())
    setDirty(true); setError(null)
  }
  function redo() {
    if (!editing || futureRef.current.length === 0) return
    const next = futureRef.current[futureRef.current.length - 1]
    futureRef.current = futureRef.current.slice(0, -1)
    pastRef.current = [...pastRef.current.slice(-49), cloneSnapshot(nodes, edges, contextVariables)]
    lastHistoryRef.current = { kind: 'discrete', at: 0 }
    setNodes(next.nodes)
    setEdges(next.edges)
    setContextVariables(next.contextVariables)
    setSelected(prev => prev && next.nodes.some(node => node.id === prev) ? prev : null)
    setSelectedEdge(prev => prev && next.edges.some(edge => edge.id === prev) ? prev : null)
    setSelectedIds(new Set()); setSelectedEdgeIds(new Set())
    setDirty(true); setError(null)
  }
  useEffect(() => {
    if (query.data && query.data !== initialized.current) {
      initialized.current = query.data
      setNodes(query.data.document.nodes)
      setEdges(query.data.document.edges)
      setViewport(query.data.document.viewport)
      setContextVariables(query.data.document.variables)
      setResourcePanel(null)
      setDirty(false); setConflict(false); setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setSelectedEdgeIds(new Set()); clipboard.current = null
      resetHistory()
    }
  }, [query.data])
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => onSavingChange(busy || chatBusy), [busy, chatBusy, onSavingChange])
  useEffect(() => {
    if (!expanded) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.confirm-dialog[open]')) setExpanded(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown) }
  }, [expanded])
  useBeforeUnload(useCallback(event => { if (dirty) { event.preventDefault(); event.returnValue = '' } }, [dirty]))
  useEffect(() => {
    if (searchOpen) {
      setSearchIndex(0)
      searchInputRef.current?.focus({ preventScroll: true })
    }
  }, [searchOpen])
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!query.data || event.altKey || event.defaultPrevented || document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'k') {
        event.preventDefault()
        setValidatorOpen(false)
        setSearchOpen(prev => { if (!prev) setSearchQuery(''); return !prev })
        return
      }
      if (!editing || !(event.ctrlKey || event.metaKey)) return
      const target = event.target
      if (target instanceof Element && target.closest('input:not([type="file"]):not([type="checkbox"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault()
        undo()
        return
      }
      if ((key === 'z' && event.shiftKey) || (key === 'y' && !event.shiftKey)) {
        event.preventDefault()
        redo()
        return
      }
      if (event.shiftKey) return
      if (!(target instanceof Element) || !canvasRef.current?.contains(target)) return
      if (key === 'a') {
        event.preventDefault()
        setSelectedIds(new Set(nodes.map(node => node.id))); setSelectedEdgeIds(new Set(edges.map(edge => edge.id))); setSelected(null); setSelectedEdge(null)
      } else if (key === 'c') {
        const ids = selectedIds.size ? selectedIds : new Set(selected ? [selected] : [])
        if (!ids.size) return
        event.preventDefault()
        clipboard.current = copySelection(nodes, edges, ids); pasteCount.current = 0
      } else if (key === 'v' && clipboard.current?.nodes.length) {
        event.preventDefault()
        recordHistory('discrete')
        const copy = pasteSelection(clipboard.current, 40 * ++pasteCount.current)
        const roots = copy.nodes.filter(node => !node.parentId)
        if (flowInstance && mousePosition.current && roots.length) {
          const point = flowInstance.screenToFlowPosition(mousePosition.current)
          const centerX = (Math.min(...roots.map(node => node.position.x)) + Math.max(...roots.map(node => node.position.x))) / 2
          const centerY = (Math.min(...roots.map(node => node.position.y)) + Math.max(...roots.map(node => node.position.y))) / 2
          const offset = (pasteCount.current - 1) * 40
          for (const node of roots) node.position = { ...node.position, x: point.x + node.position.x - centerX + offset, y: point.y + node.position.y - centerY + offset }
        }
        setNodes(previous => [...previous, ...copy.nodes])
        setEdges(previous => [...previous, ...copy.edges])
        setSelectedIds(new Set(copy.nodes.map(node => node.id))); setSelectedEdgeIds(new Set(copy.edges.map(edge => edge.id))); setSelected(null); setSelectedEdge(null); setDirty(true)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [editing, query.data, nodes, edges, contextVariables, selectedIds, selected, flowInstance])
  function changeNodes(changes: NodeChange<LocalNode>[]) {
    const selection = changes.filter(item => item.type === 'select')
    if (selection.some(item => item.type === 'select' && item.selected && item.id !== selected)) setSelected(null)
    if (selection.length) setSelectedIds(previous => { const next = new Set(previous); selection.forEach(item => { if (item.type === 'select') { if (item.selected) next.add(item.id); else next.delete(item.id) } }); return next })
    if (!editing) return
    if (changes.some(item => item.type === 'position' && item.dragging === true)) {
      if (!draggingRef.current) { recordHistory('discrete'); draggingRef.current = true }
    } else if (changes.some(item => item.type === 'position' && item.dragging === false)) {
      draggingRef.current = false
    }
    const aligned = alignNodes(changes, nodes)
    setLines({ horizontal: aligned.horizontal, vertical: aligned.vertical })
    setNodes(previous => applyNodeChanges(aligned.changes.filter(item => item.type !== 'remove' && item.type !== 'select'), previous))
    if (changes.some(item => item.type === 'position' && item.position)) setDirty(true)
  }
  function changeEdges(changes: EdgeChange<LocalEdge>[]) {
    const selection = changes.filter(item => item.type === 'select')
    if (selection.length) setSelectedEdgeIds(previous => { const next = new Set(previous); selection.forEach(item => { if (item.type === 'select') { if (item.selected) next.add(item.id); else next.delete(item.id) } }); return next })
    if (!editing) return
    setEdges(previous => applyEdgeChanges(changes.filter(item => item.type !== 'select' && item.type !== 'remove'), previous))
    if (changes.some(item => item.type === 'remove')) setDirty(true)
  }
  function connect(connection: Connection) {
    if (!editing || !connection.sourceHandle) return
    recordHistory('discrete')
    if (connection.sourceHandle === defaultOutputId) {
      setNodes(previous => previous.map(node => node.id === connection.source && !node.data.outputs?.length
        ? { ...node, data: { ...node.data, outputs: [{ id: defaultOutputId, name: 'Saída' }] } } : node))
    }
    const source = nodes.find(node => node.id === connection.source)
    const color = source ? nodeColor(source.data, source.type) : '#4d7cff'
    setEdges(previous => addEdge({ ...connection, id: crypto.randomUUID(), data: { color } }, previous))
    setDirty(true)
  }
  function updateData(patch: Partial<LocalData>) {
    if (!editing || !selected) return
    recordHistory('edit')
    setNodes(previous => previous.map(node => node.id === selected ? { ...node, data: { ...node.data, ...patch } } : node))
    setDirty(true)
  }
  async function removeNode(id: string) {
    if (!editing || removingNode.current) return
    if (nodes.some(node => node.parentId === id)) { setError('Este nó contém outros nós. Remova os nós filhos antes de removê-lo.'); return }
    removingNode.current = true
    try {
      if (!await confirm('Remover este nó e suas conexões?')) return
      const state = current.current
      if (!state.editing || state.selected !== id || state.flowId !== flowId || state.source !== source || !state.nodes.some(node => node.id === id)) return
      if (state.nodes.some(node => node.parentId === id)) { setError('Este nó contém outros nós. Remova os nós filhos antes de removê-lo.'); return }
      recordHistory('discrete')
      setNodes(previous => previous.filter(node => node.id !== id))
      setEdges(previous => previous.filter(edge => edge.source !== id && edge.target !== id))
      setSelected(null); setSelectedIds(new Set()); setDirty(true); setError(null)
    } finally { removingNode.current = false }
  }
  async function removeSelected() {
    if (!editing || removingNode.current) return
    const ids = new Set(selectedIds.size ? selectedIds : selected ? [selected] : [])
    if (ids.size === 1 && selected && ids.has(selected) && !selectedEdgeIds.size) { await removeNode(selected); return }
    if ([...nodes].some(node => node.parentId && ids.has(node.parentId) && !ids.has(node.id))) { setError('Este módulo contém nós não selecionados. Selecione-os antes de removê-lo.'); return }
    const edgeId = selectedEdge
    const edgeIds = new Set(selectedEdgeIds)
    if (edgeId) edgeIds.add(edgeId)
    if (!ids.size && !edgeIds.size) return
    removingNode.current = true
    try {
      if (!await confirm('Remover os itens selecionados e suas conexões?')) return
      const state = current.current
      if (!state.editing || state.flowId !== flowId || state.source !== source || state.selectedEdge !== edgeId || state.selectedIds.size !== selectedIds.size || [...selectedIds].some(id => !state.selectedIds.has(id)) || state.selectedEdgeIds.size !== selectedEdgeIds.size || [...selectedEdgeIds].some(id => !state.selectedEdgeIds.has(id))) return
      if (state.nodes.some(node => node.parentId && ids.has(node.parentId) && !ids.has(node.id))) { setError('Este módulo contém nós não selecionados. Selecione-os antes de removê-lo.'); return }
      recordHistory('discrete')
      setNodes(previous => previous.filter(node => !ids.has(node.id)))
      setEdges(previous => previous.filter(edge => !edgeIds.has(edge.id) && !ids.has(edge.source) && !ids.has(edge.target)))
      setSelected(null); setSelectedIds(new Set()); setSelectedEdge(null); setSelectedEdgeIds(new Set()); setDirty(true); setError(null)
    } finally { removingNode.current = false }
  }
  async function save() {
    if (!editing || !dirty || !initialized.current?.revision) return
    setBusy(true); setError(null)
    try {
      const cleanNodes = nodes.map(({ selected: _selected, dragging: _dragging, measured: _measured, ...node }) => node)
      const cleanEdges = edges.map(({ selected: _selected, ...edge }) => edge)
      const path = managed && source ? `/versions/${encodeURIComponent(source)}/canvas` : `/flows/${encodeURIComponent(flowId)}/draft`
      const result = await request<unknown>(path, { method: 'PUT', headers: { 'If-Match': `"${initialized.current.revision}"` }, body: JSON.stringify({ ...initialized.current.document, nodes: cleanNodes, edges: cleanEdges, viewport, ...(contextVariables !== undefined ? { variables: contextVariables } : {}) }) })
      const parsed = documentSchema.safeParse(result.data)
      if (!parsed.success) throw new Error('Resposta do canvas inválida; recarregue para verificar o salvamento.')
      const next = { document: parsed.data, revision: revision(result.etag) }
      initialized.current = next
      client.setQueryData(queryKey, next)
      setNodes(next.document.nodes); setEdges(next.document.edges); setViewport(next.document.viewport); setContextVariables(next.document.variables); setDirty(false)
    } catch (cause) {
      setConflict(true)
      setError(cause instanceof Error && !(cause instanceof ApiError) && !(cause instanceof TypeError) ? cause.message : `${errorMessage(cause)} Confira o canvas antes de tentar novamente.`)
    } finally { setBusy(false) }
  }
  function exportCanvas() {
    if (!initialized.current) return
    try {
      const cleanNodes = nodes.map(({ selected: _selected, dragging: _dragging, measured: _measured, ...node }) => node)
      const cleanEdges = edges.map(({ selected: _selected, ...edge }) => edge)
      const document = { ...initialized.current.document, nodes: cleanNodes, edges: cleanEdges, viewport, ...(contextVariables !== undefined ? { variables: contextVariables } : {}) }
      const url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }))
      const link = window.document.createElement('a')
      link.href = url
      link.download = `canvas-${flowId}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setError('Não foi possível exportar o canvas. Tente novamente.')
    }
  }
  async function importCanvasFile(file: File) {
    if (!editing) return
    try {
      const text = await file.text()
      const raw: unknown = JSON.parse(text)
      const parsed = documentSchema.safeParse(raw)
      if (!parsed.success || parsed.data.ibm !== undefined) {
        setError('Arquivo JSON inválido ou incompatível com o formato do canvas.')
        return
      }
      if ((nodes.length > 0 || edges.length > 0) && !await confirm('Substituir o canvas atual pelo fluxo importado? Você poderá desfazer com Ctrl+Z ou descartar sem salvar.')) return
      recordHistory('discrete')
      setNodes(parsed.data.nodes)
      setEdges(parsed.data.edges)
      setViewport(parsed.data.viewport)
      setContextVariables(parsed.data.variables)
      setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setSelectedEdgeIds(new Set()); setResourcePanel(null)
      setDirty(true); setError(null)
      if (flowInstance) void flowInstance.setViewport(parsed.data.viewport, { duration: 0 })
    } catch {
      setError('Não foi possível ler o arquivo JSON. Verifique se o conteúdo está válido.')
    }
  }
  async function exportPng() {
    if (!flowInstance || !canvasRef.current || exportingRef.current) return
    exportingRef.current = true
    const original = flowInstance.getViewport()
    try {
      const bounds = flowInstance.getNodesBounds(nodes)
      if (!bounds.width || !bounds.height) { setError('O fluxo ainda não possui nós para exportar como imagem.'); return }
      const imageWidth = 2048
      const imageHeight = Math.max(1, Math.round(imageWidth * (bounds.height / bounds.width)))
      const fit = getViewportForBounds(bounds, imageWidth, imageHeight, 0.1, 2, 0.05)
      await flowInstance.setViewport(fit, { duration: 0 })
      await new Promise(resolve => setTimeout(resolve, 120))
      const element = canvasRef.current.querySelector('.react-flow__viewport') as HTMLElement | null
      if (!element) throw new Error('Canvas indisponível para captura.')
      const dataUrl = await toPng(element, { backgroundColor: '#ffffff', width: imageWidth, height: imageHeight, pixelRatio: 2, style: { width: `${imageWidth}px`, height: `${imageHeight}px` } })
      const link = window.document.createElement('a')
      link.href = dataUrl
      link.download = `fluxo-${flowId}.png`
      link.click()
    } catch {
      setError('Não foi possível exportar a imagem do fluxo. Tente novamente.')
    } finally {
      await flowInstance.setViewport(original, { duration: 0 })
      exportingRef.current = false
    }
  }
  function openExportMenu() {
    if (exportCloseTimer.current) { clearTimeout(exportCloseTimer.current); exportCloseTimer.current = null }
    setExportOpen(true)
  }
  function scheduleExportClose() {
    if (exportCloseTimer.current) clearTimeout(exportCloseTimer.current)
    exportCloseTimer.current = setTimeout(() => setExportOpen(false), 200)
  }
  function closeExportMenu() {
    if (exportCloseTimer.current) { clearTimeout(exportCloseTimer.current); exportCloseTimer.current = null }
    setExportOpen(false)
  }
  async function reload() {
    if (!await confirm('Descartar alterações locais e recarregar o canvas?')) return
    setBusy(true)
    try {
      const result = await query.refetch({ throwOnError: true })
      if (!result.data) throw new Error('O canvas não foi retornado pela API.')
      initialized.current = result.data
      setNodes(result.data.document.nodes); setEdges(result.data.document.edges); setViewport(result.data.document.viewport); setContextVariables(result.data.document.variables)
      setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setSelectedEdgeIds(new Set()); setResourcePanel(null); setDirty(false); setConflict(false); setError(null); clipboard.current = null
      resetHistory()
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof ApiError) && !(cause instanceof TypeError) ? cause.message : errorMessage(cause))
    } finally { setBusy(false) }
  }
  const selectedNode = nodes.find(node => node.id === selected)
  const selectedEdgeObj = selectedEdge ? edges.find(edge => edge.id === selectedEdge) ?? null : null
  const inspectorOpen = Boolean(selectedNode || selectedEdge)
  if (inspectorOpen) {
    lastInspectorRef.current = { node: selectedNode, edgeId: selectedEdge ?? undefined, edgeObj: selectedEdgeObj }
  }
  const inspectorNode = selectedNode ?? lastInspectorRef.current?.node
  const inspectorEdge = selectedEdge ?? (inspectorOpen ? null : lastInspectorRef.current?.edgeId ?? null)
  const inspectorEdgeObj = selectedEdge ? selectedEdgeObj : (inspectorOpen ? null : lastInspectorRef.current?.edgeObj ?? null)
  const outputs = inspectorNode?.data.outputs ?? []
  const variables = Array.isArray(inspectorNode?.data.variables) ? inspectorNode.data.variables : []
  const ibmTexts = inspectorNode?.type === 'ibmDialog' ? dialogValues(inspectorNode.data.original).texts : []
  const modules = nodes.filter(node => node.type === 'group' && node.data.module === true && !node.parentId)
  if (resourcePanel) {
    lastResourcePanelRef.current = resourcePanel
  }
  const activeResourcePanel = resourcePanel ?? lastResourcePanelRef.current
  function showResources(panel: ResourcePanelKind) {
    setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setResourcePanel(prev => prev === panel ? null : panel)
  }
  function handleCreateTemplate(name: string, description: string, scope: 'selected' | 'all') {
    const ids = scope === 'selected' && selectedIds.size > 0 ? selectedIds : new Set(nodes.map(node => node.id))
    const picked = copySelection(nodes, edges, ids)
    if (picked.nodes.length === 0) return
    const next = [createTemplate({ name, description, nodes: picked.nodes, edges: picked.edges }), ...templates]
    setTemplates(next)
    saveTemplates(next)
    setResourcePanel('templates')
  }
  function handleInsertTemplate(template: FlowTemplate) {
    if (!editing || template.nodes.length === 0) return
    recordHistory('discrete')
    const hasStart = nodes.some(node => node.data.isStart === true)
    const pasted = pasteSelection({ nodes: template.nodes as LocalNode[], edges: template.edges as LocalEdge[] }, 60)
    const insertedNodes = hasStart
      ? pasted.nodes.map(node => node.data.isStart === true ? { ...node, data: { ...node.data, isStart: false } } : node)
      : pasted.nodes
    setNodes(previous => [...previous, ...insertedNodes])
    setEdges(previous => [...previous, ...pasted.edges])
    setSelectedIds(new Set(insertedNodes.map(node => node.id)))
    setSelectedEdgeIds(new Set(pasted.edges.map(edge => edge.id)))
    setSelected(null); setSelectedEdge(null); setResourcePanel(null)
    setDirty(true)
  }
  function handleDeleteTemplate(id: string) {
    const next = templates.filter(item => item.id !== id)
    setTemplates(next)
    saveTemplates(next)
  }
  function changeModule(nodeId: string, moduleId: string) {
    if (!editing) return
    const node = nodes.find(item => item.id === nodeId)
    const oldModule = modules.find(item => item.id === node?.parentId)
    const nextModule = modules.find(item => item.id === moduleId)
    if (!node || node.type === 'group' || (node.parentId && !oldModule) || (moduleId && !nextModule)) return
    recordHistory('discrete')
    const position = oldModule ? { x: node.position.x + oldModule.position.x, y: node.position.y + oldModule.position.y } : node.position
    const count = nodes.filter(item => item.parentId === moduleId && item.id !== nodeId).length
    setNodes(previous => previous.map(item => {
      if (item.id === nodeId) {
        const { parentId: _parentId, extent: _extent, ...rest } = item
        return nextModule ? { ...rest, parentId: nextModule.id, position: { x: 24 + (count % 2) * 260, y: 56 + Math.floor(count / 2) * 200 } } : { ...rest, position }
      }
      if (nextModule && item.id === nextModule.id) return { ...item, style: { ...item.style, width: 540, height: Math.max(Number(item.style?.height) || 300, 240 + Math.floor(count / 2) * 200) } }
      return item
    }))
    setDirty(true)
  }
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const globalVarTokens = Object.keys(contextVariables ?? {})
    .map(key => key.trim().replace(/^\$/, ''))
    .filter(Boolean)
    .map(key => `$${key}`)
  const optionTargetIds = new Set(edges.filter(edge => edge.data?.isFallback !== true && (nodeById.get(edge.source)?.type === 'options' || nodeById.get(edge.source)?.type === 'agent')).map(edge => edge.target))
  const nonFallbackTargetIds = new Set(edges.filter(edge => edge.data?.isFallback !== true).map(edge => edge.target))
  const fallbackTargetIds = new Set(edges.filter(edge => edge.data?.isFallback === true && !nonFallbackTargetIds.has(edge.target)).map(edge => edge.target))
  const selectedIsFallbackNode = inspectorNode ? fallbackTargetIds.has(inspectorNode.id) : false
  function toggleEdgeFallback(edgeId: string, enabled: boolean) {
    const target = edges.find(edge => edge.id === edgeId)
    if (!editing || !target) return
    recordHistory('discrete')
    setEdges(previous => previous.map(edge => {
      if (edge.id === edgeId) {
        const nextData = { ...(edge.data ?? {}) }
        if (enabled) nextData.isFallback = true
        else delete nextData.isFallback
        return { ...edge, ...(Object.keys(nextData).length ? { data: nextData } : { data: undefined }) }
      }
      if (enabled && edge.source === target.source && edge.data?.isFallback === true) {
        const nextData = { ...edge.data }
        delete nextData.isFallback
        return { ...edge, ...(Object.keys(nextData).length ? { data: nextData } : { data: undefined }) }
      }
      return edge
    }))
    setDirty(true)
  }
  const savedRevision = initialized.current?.revision
  const runtimeReady = !!(managed && projectId && source && initialized.current && typeof savedRevision === 'number' && Number.isSafeInteger(savedRevision) && savedRevision > 0 && !dirty && !busy && !chatBusy && !conflict && !query.isPending && !query.isError)
  const validationIssues = useMemo(() => validateFlow({
    nodes,
    edges,
    contextVariables,
    nluIntents: nluQuery.data?.intents,
    nluEntities: nluQuery.data?.entities,
  }), [nodes, edges, contextVariables, nluQuery.data])
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('pt-BR')
    const searchable = nodes.filter(node => node.type !== 'group')
    if (!q) return searchable.slice(0, 12)
    return searchable.filter(node => {
      const varsText = Array.isArray(node.data.variables)
        ? node.data.variables.map(v => `${v.name} ${v.value}`).join(' ')
        : ''
      const outputsText = (node.data.outputs ?? []).map(o => `${o.name} ${textValue(o.response)}`).join(' ')
      const haystack = [
        node.data.label ?? '',
        node.data.text ?? '',
        node.data.webhook?.url ?? '',
        node.data.agent?.objective ?? '',
        node.data.note?.text ?? '',
        entryConditionText(node.data),
        varsText,
        outputsText,
      ].join(' ').toLocaleLowerCase('pt-BR')
      return haystack.includes(q)
    }).slice(0, 20)
  }, [nodes, searchQuery])
  function focusNode(nodeId: string) {
    const target = nodeById.get(nodeId)
    if (!target) return
    const parent = target.parentId ? nodeById.get(target.parentId) : undefined
    const absX = target.position.x + (parent ? parent.position.x : 0)
    const absY = target.position.y + (parent ? parent.position.y : 0)
    if (flowInstance) {
      void flowInstance.setCenter(absX + 136, absY + 90, { zoom: Math.max(viewport.zoom, 0.9), duration: 280 })
    }
    setResourcePanel(null)
    setSelectedEdge(null)
    setSelectedEdgeIds(new Set())
    setSelected(nodeId)
    setSelectedIds(new Set([nodeId]))
    setSearchOpen(false)
  }
  function autoOrganize() {
    if (!editing || nodes.length === 0) return
    recordHistory('discrete')
    const organized = computeAutoLayout(nodes, edges)
    setNodes(organized)
    setDirty(true)
    if (flowInstance) {
      window.setTimeout(() => { void flowInstance.fitView({ padding: 0.18, duration: 300 }) }, 30)
    }
  }
  const visitedNodeSet = useMemo(() => new Set(runtimeTrace?.visitedNodeIds ?? []), [runtimeTrace])
  const traversedEdgePairs = useMemo(() => {
    const pairs = new Set<string>()
    const path = runtimeTrace?.visitedNodeIds ?? []
    for (let i = 1; i < path.length; i++) {
      pairs.add(`${path[i - 1]}->${path[i]}`)
    }
    return pairs
  }, [runtimeTrace])
  const renderedEdges = edges.map(edge => {
    const source = nodeById.get(edge.source)
    const traversed = traversedEdgePairs.has(`${edge.source}->${edge.target}`)
    const color = traversed ? '#00c896' : source ? nodeColor(source.data, source.type) : edge.data?.color ?? '#4d7cff'
    return { ...edge, animated: traversed, data: { ...edge.data, color }, selected: selectedEdgeIds.has(edge.id) || edge.id === selectedEdge, ...(!edge.type || edge.type === 'default' ? { type: 'canvas' } : {}) }
  })
  return <>
    {!canEdit && <p className="notice" role="status">Edição indisponível: o fluxo ou projeto pode estar arquivado, ou sua conta não possui permissão de edição.</p>}
    {canEdit && source && !managed && <p className="notice" role="status">Esta versão legada é somente leitura. A edição ocorre no rascunho do fluxo.</p>}
    <div className={`canvas-workspace canvas-workspace-local${expanded ? ' canvas-workspace-expanded' : ''}`} data-theme={theme}><div className="canvas-toolbar"><div className="canvas-heading"><div><h2>{[projectName, flowName].filter(Boolean).join(' · ')}</h2></div></div><div className="canvas-actions">{dirty && <span className="canvas-dirty" role="status"><span aria-hidden="true" /> Não salvo</span>}<Button disabled={!editing || !dirty} onClick={() => void save()}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 4h12l3 3v13H4V4h1Zm3 0v5h8V4M8 20v-7h8v7" /></svg><span className="btn-label">{busy ? 'Salvando...' : 'Salvar'}</span></Button><input ref={importInputRef} type="file" accept="application/json,.json" hidden aria-label="Importar arquivo JSON do fluxo" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importCanvasFile(file) }} /><Button variant="outline" disabled={!editing || !query.data} title="Importar fluxo JSON" onClick={() => importInputRef.current?.click()}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 15V3m-4 4 4-4 4 4M4 17v3h16v-3" /></svg><span className="btn-label">Importar</span></Button><div className="export-menu" onMouseEnter={openExportMenu} onMouseLeave={scheduleExportClose}><Button variant="outline" disabled={!query.data || busy} aria-haspopup="menu" aria-expanded={exportOpen} onClick={openExportMenu}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3" /></svg><span className="btn-label">Exportar</span></Button>{exportOpen && <div className="export-dropdown" role="menu"><button type="button" role="menuitem" onClick={() => { closeExportMenu(); exportCanvas() }}>JSON</button><button type="button" role="menuitem" disabled={!query.data || busy} onClick={() => { closeExportMenu(); void exportPng() }}>PNG</button></div>}</div><Button variant="outline" aria-pressed={theme === 'dark'} onClick={toggle} title={theme === 'light' ? 'Ativar tema escuro' : 'Ativar tema claro'}>{theme === 'light' ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></svg> : <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>}<span className="btn-label">{theme === 'light' ? 'Escuro' : 'Claro'}</span></Button><Button variant="outline" aria-pressed={expanded} onClick={() => setExpanded(current => !current)}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={expanded ? 'M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5' : 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5'} /></svg><span className="btn-label">{expanded ? 'Reduzir' : 'Ampliar'}</span></Button></div></div>
      {query.isPending ? <div className="canvas-stage canvas-loading-stage" role="status"><div className="canvas-loading-card"><span className="canvas-loading-spinner" aria-hidden="true" /><span>Carregando canvas...</span></div></div> : query.isError && !query.data ? <div className="panel canvas-error"><p role="alert">{!source && query.error instanceof ApiError && query.error.status === 404 && query.error.problem?.code === 'DRAFT_NOT_FOUND' ? `Este fluxo ainda não possui rascunho. Selecione uma versão pronta acima para visualizá-la${canEdit ? ' e iniciar o rascunho' : ''}.` : query.error instanceof ApiError ? errorMessage(query.error) : query.error.message}</p><Button onClick={() => void query.refetch()}>Tentar novamente</Button></div> : query.data && <>
        {error && <p className="error-box" role="alert">{error}</p>}
        {conflict && <Button variant="outline" disabled={busy} onClick={() => void reload()}>Descartar alterações e recarregar</Button>}
        <NodeActions.Provider value={{
          editing,
          optionTargetIds,
          fallbackTargetIds,
          setWait: (id, wait) => {
            const node = nodes.find(item => item.id === id)
            if (!editing || !node || (node.type !== 'text' && node.type !== 'generative' && node.type !== 'question') || (node.data.waitForUserInput !== undefined && typeof node.data.waitForUserInput !== 'boolean')) return
            recordHistory('discrete')
            setNodes(previous => previous.map(item => item.id === id ? { ...item, data: { ...item.data, waitForUserInput: wait } } : item))
            setDirty(true)
          },
          remove: id => { setSelected(id); setSelectedIds(new Set([id])); setSelectedEdge(null); setSelectedEdgeIds(new Set()); void removeNode(id) },
          renameOutput: (id, outputId, name) => {
            if (!editing) return
            recordHistory('edit')
            setNodes(previous => previous.map(node => {
              if (node.id !== id || (node.type !== 'options' && node.type !== 'agent')) return node
              const outputs = node.data.outputs?.length ? node.data.outputs : [{ id: defaultOutputId, name: 'Continuar' }]
              return { ...node, data: { ...node.data, outputs: outputs.map(output => output.id === outputId ? { ...output, name } : output) } }
            }))
            setDirty(true)
          },
          addOutput: id => {
            if (!editing) return
            recordHistory('discrete')
            setNodes(previous => previous.map(node => {
              if (node.id !== id || (node.type !== 'options' && node.type !== 'agent')) return node
              const outputs = node.data.outputs?.length ? node.data.outputs : [{ id: defaultOutputId, name: 'Continuar' }]
              return { ...node, data: { ...node.data, outputs: [...outputs, { id: crypto.randomUUID(), name: node.type === 'agent' ? `Saída ${outputs.length + 1}` : `Opção ${outputs.length + 1}` }] } }
            }))
            setDirty(true)
          },
          setNote: (id, nextNote) => {
            const currentNode = nodes.find(node => node.id === id)
            const onlyToggleCollapse = Boolean(
              nextNote && currentNode?.data.note
              && nextNote.text === currentNode.data.note.text
              && (nextNote.color ?? 'yellow') === (currentNode.data.note.color ?? 'yellow')
              && nextNote.collapsed !== currentNode.data.note.collapsed,
            )
            if (!editing && !onlyToggleCollapse) return
            if (editing && !onlyToggleCollapse) recordHistory(nextNote ? 'edit' : 'discrete')
            setNodes(previous => previous.map(node => {
              if (node.id !== id) return node
              const nextData = { ...node.data }
              if (nextNote) nextData.note = nextNote
              else delete nextData.note
              return { ...node, data: nextData }
            }))
            if (editing) setDirty(true)
          },
        }}><div className="canvas-stage"><CanvasMenu local canCreate={editing} onCreateModule={() => {
          if (!editing) return
          recordHistory('discrete')
          const id = crypto.randomUUID()
          setNodes(previous => [{ id, type: 'group', position: { x: 80 + modules.length * 40, y: 80 + modules.length * 40 }, style: { width: 540, height: 300 }, data: { label: 'Novo módulo', module: true } }, ...previous])
          setResourcePanel(null); setSelected(id); setSelectedIds(new Set([id])); setSelectedEdge(null); setDirty(true)
        }} onShowModules={() => showResources('modules')} onShowVariables={() => showResources('variables')} onAddVariable={() => showResources('addVariable')} onCreateTemplate={() => showResources('createTemplate')} onShowTemplates={() => showResources('templates')} onCreate={type => {
          if (!editing) return
          recordHistory('discrete')
          const index = nodes.length
          const label = type === 'text' ? 'Padrão' : type === 'options' ? 'Opções' : visualLabels[type]
          const outputItems = type === 'options'
            ? ['Opção 1', 'Opção 2', 'Opção 3'].map(name => ({ id: crypto.randomUUID(), name }))
            : type === 'agent'
              ? [
                  { id: crypto.randomUUID(), name: 'Concluído', description: 'Quando o objetivo do agente for atingido.' },
                  { id: crypto.randomUUID(), name: 'Transferir humano', description: 'Quando o cliente pedir atendente ou não for possível ajudar.' },
                ]
              : [{ id: crypto.randomUUID(), name: 'Saída' }]
          const webhookData = type === 'webhook' ? { webhook: { method: 'GET' as const, url: '', headers: [], body: '', statusVar: '', responseMappings: [] } } : {}
          const agentData = type === 'agent' ? { agent: { objective: '', greeting: '', maxTurns: 5, useKnowledge: true, captureVars: [], level: 'balanced' as const, maxTokens: 1024 } } : {}
          setNodes(previous => [...previous, { id: crypto.randomUUID(), type, position: { x: 100 + (index % 5) * 260, y: 100 + Math.floor(index / 5) * 180 }, data: { label, text: '', outputs: outputItems, variables: [], ...webhookData, ...agentData } }]); setResourcePanel(null); setDirty(true)
        }} />
          <div ref={canvasRef} className="flow-canvas" aria-label="Canvas do diagrama" tabIndex={0} onPointerDown={event => { if (event.target instanceof Element && event.target.classList.contains('react-flow__pane')) canvasRef.current?.focus({ preventScroll: true }) }} onMouseMove={event => { mousePosition.current = { x: event.clientX, y: event.clientY } }}><div className="canvas-floating-tools" role="toolbar" aria-label="Ferramentas do canvas">
            <button type="button" className="canvas-tool-btn" title="Buscar nó (Ctrl+K)" onClick={() => { setValidatorOpen(false); setSearchQuery(''); setSearchOpen(prev => !prev) }}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <span>Buscar</span>
              <kbd>Ctrl+K</kbd>
            </button>
            <button type="button" className="canvas-tool-btn" disabled={!editing || nodes.length === 0} title="Auto-organizar layout do fluxo" onClick={autoOrganize}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="3" y="4" width="6" height="6" rx="1.5" /><rect x="15" y="4" width="6" height="6" rx="1.5" /><rect x="15" y="14" width="6" height="6" rx="1.5" /><path d="M9 7h6M12 7v10h3" /></svg>
              <span>Organizar</span>
            </button>
            <button type="button" className={`canvas-tool-btn${validatorOpen ? ' is-active' : ''}`} aria-expanded={validatorOpen} title="Validar fluxo" onClick={() => { setSearchOpen(false); setValidatorOpen(prev => !prev) }}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 12.75 11.25 15 15 9.75" /><circle cx="12" cy="12" r="9" /></svg>
              <span>Validar</span>
              <span className={`canvas-tool-badge ${validationIssues.length === 0 ? 'is-ok' : validationIssues.some(i => i.severity === 'error') ? 'is-error' : 'is-warn'}`}>{validationIssues.length}</span>
            </button>
          </div>
          {searchOpen && <div className="canvas-quick-search" role="dialog" aria-label="Busca rápida de nós">
            <div className="quick-search-input-row">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input ref={searchInputRef} type="search" placeholder="Buscar nó por título, resposta, #intenção ou $variável..." value={searchQuery} onChange={event => { setSearchQuery(event.target.value); setSearchIndex(0) }} onKeyDown={event => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSearchOpen(false) }
                else if (event.key === 'ArrowDown') { event.preventDefault(); setSearchIndex(prev => searchResults.length ? (prev + 1) % searchResults.length : 0) }
                else if (event.key === 'ArrowUp') { event.preventDefault(); setSearchIndex(prev => searchResults.length ? (prev - 1 + searchResults.length) % searchResults.length : 0) }
                else if (event.key === 'Enter' && searchResults[searchIndex]) { event.preventDefault(); focusNode(searchResults[searchIndex].id) }
              }} />
              <button type="button" className="inspector-close" aria-label="Fechar busca rápida" onClick={() => setSearchOpen(false)}>×</button>
            </div>
            <ul className="quick-search-list" role="listbox" aria-label="Resultados da busca">
              {searchResults.length === 0 ? <li className="quick-search-empty">Nenhum nó encontrado para &ldquo;{searchQuery}&rdquo;.</li> : searchResults.map((node, index) => <li key={node.id}>
                <button type="button" role="option" aria-selected={index === searchIndex} className={index === searchIndex ? 'is-selected' : undefined} onMouseEnter={() => setSearchIndex(index)} onClick={() => focusNode(node.id)}>
                  <strong>{node.data.label || 'Nó sem título'}</strong>
                  <span>{entryConditionText(node.data)}{node.data.text ? ` · ${node.data.text.slice(0, 60)}` : ''}</span>
                </button>
              </li>)}
            </ul>
          </div>}
          {validatorOpen && <div className="canvas-validator-panel" role="region" aria-label="Validação do fluxo">
            <div className="canvas-validator-head">
              <strong>Validação do fluxo ({validationIssues.length})</strong>
              <button type="button" className="inspector-close" aria-label="Fechar validação" onClick={() => setValidatorOpen(false)}>×</button>
            </div>
            {validationIssues.length === 0 ? <p className="canvas-validator-ok">Tudo certo! Nenhum alerta encontrado neste fluxo.</p> : <ul className="canvas-validator-list">{validationIssues.map(issue => <li key={issue.id}>
              {issue.nodeId ? <button type="button" className="canvas-validator-item" onClick={() => { focusNode(issue.nodeId!); setValidatorOpen(false) }}>
                <span className={`validator-dot is-${issue.severity}`} aria-hidden="true" />
                <div><strong>{issue.nodeLabel}</strong><p>{issue.message}</p></div>
              </button> : <div className="canvas-validator-item is-static">
                <span className={`validator-dot is-${issue.severity}`} aria-hidden="true" />
                <div><strong>Fluxo</strong><p>{issue.message}</p></div>
              </div>}
            </li>)}</ul>}
          </div>}
          <ReactFlow colorMode={theme} onInit={setFlowInstance} nodes={nodes.map(node => {
            const traceClass = runtimeTrace?.currentNodeId === node.id ? 'runtime-node-active' : visitedNodeSet.has(node.id) ? 'runtime-node-visited' : ''
            return { ...node, className: [node.className, traceClass].filter(Boolean).join(' ') || undefined, selected: selectedIds.has(node.id) || node.id === selected }
          })} edges={renderedEdges} nodeTypes={localTypes} edgeTypes={canvasEdgeTypes} onNodesChange={changeNodes} onEdgesChange={changeEdges} onConnect={connect} onNodeClick={(event, node) => { setResourcePanel(null); setSearchOpen(false); if (!event.shiftKey && !event.ctrlKey && !event.metaKey) { setSelected(currentSelected => currentSelected === node.id ? null : node.id); setSelectedIds(new Set([node.id])); setSelectedEdge(null); setSelectedEdgeIds(new Set()) } else { setSelected(null); setSelectedEdge(null) } if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({ preventScroll: true }) }} onEdgeClick={(_, edge) => { setResourcePanel(null); setSearchOpen(false); setSelected(null); setSelectedIds(new Set()); setSelectedEdge(edge.id); setSelectedEdgeIds(new Set([edge.id])) }} onPaneClick={() => { setResourcePanel(null); setSearchOpen(false); setValidatorOpen(false); setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setSelectedEdgeIds(new Set()); canvasRef.current?.focus({ preventScroll: true }) }} selectionOnDrag panOnDrag={[1, 2]} nodesDraggable={editing} nodesConnectable={editing} elementsSelectable deleteKeyCode={null} defaultViewport={query.data.document.viewport} minZoom={0.01} maxZoom={100} onMoveEnd={(_, next) => { if (!exportingRef.current && (next.x !== viewport.x || next.y !== viewport.y || next.zoom !== viewport.zoom)) setViewport(next) }}><Background color={theme === 'dark' ? '#29292e' : '#c7ccd6'} gap={16} size={1} /><Controls /><MiniMap pannable zoomable ariaLabel="Minimapa do diagrama" nodeColor={node => node.type === 'group' ? '#7c4dff' : nodeColor(node.data, node.type)} maskColor={theme === 'dark' ? 'rgba(9, 9, 11, 0.65)' : 'rgba(22, 40, 77, 0.08)'} /><AlignmentLines horizontal={lines.horizontal} vertical={lines.vertical} /></ReactFlow>{managed
            ? <RuntimeChat projectId={projectId ?? null} flowId={flowId} versionId={source} versionRevision={initialized.current?.revision ?? null} canvas={(initialized.current?.document ?? null) as RuntimeCanvas | null} ready={runtimeReady} showButton={!selectedNode && !selectedEdge && !resourcePanel} onPendingChange={setChatBusy} onTraceChange={setRuntimeTrace} />
            : <LocalChat nodes={nodes} edges={edges} initialContext={contextVariables} flowId={flowId} versionId={source} versionRevision={null} canvasDirty={dirty} ready={!!query.data} showButton={!selectedNode && !selectedEdge && !resourcePanel} onPersistencePending={setChatBusy} />}</div>
          <CanvasResources open={resourcePanel !== null} panel={activeResourcePanel} variables={contextVariables ?? {}} modules={modules.map(module => ({ id: module.id, label: module.data.label || 'Módulo' }))} templates={templates} selectedCount={selectedIds.size} totalNodesCount={nodes.length} editing={editing} onClose={() => setResourcePanel(null)} onVariablesChange={next => { if (!editing) return; recordHistory('edit'); setContextVariables(next); setDirty(true) }} onSelectModule={id => { setResourcePanel(null); setSelected(id); setSelectedIds(new Set([id])) }} onCreateTemplate={handleCreateTemplate} onInsertTemplate={handleInsertTemplate} onDeleteTemplate={handleDeleteTemplate} />
          <aside ref={inspectorOpen ? inspectorRef : undefined} className={`canvas-inspector node-inspector${inspectorOpen ? ' is-open' : ''}`} aria-label="Detalhes do nó" aria-hidden={!inspectorOpen || undefined} onKeyDown={event => { if (inspectorOpen && event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setSelectedEdgeIds(new Set()) } }}><div className="inspector-heading"><h3>{inspectorEdge ? 'Conexão selecionada' : 'Editar nó'}</h3><button type="button" className="inspector-close" aria-label="Fechar detalhes do nó" tabIndex={inspectorOpen ? 0 : -1} onClick={() => { setSelected(null); setSelectedEdge(null); setSelectedIds(new Set()); setSelectedEdgeIds(new Set()) }}>×</button></div>{inspectorEdge ? <>{inspectorEdgeObj && <><label className="canvas-checkbox"><input type="checkbox" disabled={!editing} checked={inspectorEdgeObj.data?.isFallback === true} onChange={event => toggleEdgeFallback(inspectorEdgeObj.id, event.target.checked)} /> Conexão de fallback</label><p className="inspector-note">Usada quando nenhuma outra saída do nó de origem corresponder (máximo 1 por nó).</p></>}<Button disabled={!editing} variant="outline" onClick={async () => { const id = inspectorEdge; if (!await confirm('Remover esta conexão?')) return; const state = current.current; if (!state.editing || state.selectedEdge !== id || state.flowId !== flowId || state.source !== source) return; recordHistory('discrete'); setEdges(previous => previous.filter(edge => edge.id !== id)); setSelectedEdge(null); setSelectedEdgeIds(new Set()); setDirty(true) }}>Remover conexão</Button></> : inspectorNode && <>
            {inspectorNode.type !== 'group' && (selectedIsFallbackNode
              ? <><label>Condição de entrada<input value="Fallback" disabled readOnly /></label><p className="inspector-note">Condição fixa para nós ligados exclusivamente por uma conexão de fallback.</p></>
              : <><label>Condição de entrada<select disabled={!editing} value={conditionType(inspectorNode.data)} onChange={event => {
              const value = event.target.value
              if (value === 'boolean') updateData({ conditionType: value, conditionValue: textValue(inspectorNode.data.conditionValue) === 'false' ? 'false' : 'true' })
              else if (value === 'intent' || value === 'entity' || value === 'validation') updateData({ conditionType: value })
            }}><option value="intent"># Intenção</option><option value="entity">@ Entidade</option><option value="validation">$ Validação</option><option value="boolean">Booleano</option></select></label>
            {conditionType(inspectorNode.data) === 'boolean'
              ? <label>Valor booleano<select disabled={!editing} value={textValue(inspectorNode.data.conditionValue)} onChange={event => updateData({ conditionValue: event.target.value })}><option value="">Selecione</option><option value="true">true</option><option value="false">false</option></select></label>
              : <><label>{conditionType(inspectorNode.data) === 'entity' ? 'Nome da entidade' : conditionType(inspectorNode.data) === 'validation' ? 'Expressão ($variável / composta)' : 'Nome da intenção'}<input disabled={!editing} list={conditionType(inspectorNode.data) === 'intent' && (nluQuery.data?.intents.length ?? 0) > 0 ? 'tabula-nlu-intents' : conditionType(inspectorNode.data) === 'entity' && (nluQuery.data?.entities.length ?? 0) > 0 ? 'tabula-nlu-entities' : undefined} placeholder={conditionType(inspectorNode.data) === 'validation' ? 'Ex.: $cliente == "ativo" ou #segunda_via && $tentativas < 3' : undefined} value={textValue(inspectorNode.data.conditionValue)} onChange={event => updateData({ conditionType: conditionType(inspectorNode.data), conditionValue: event.target.value })} /></label>
                {nluQuery.data && nluQuery.data.intents.length > 0 && <datalist id="tabula-nlu-intents">{nluQuery.data.intents.map(name => <option key={name} value={name} />)}</datalist>}
                {nluQuery.data && nluQuery.data.entities.length > 0 && <datalist id="tabula-nlu-entities">{nluQuery.data.entities.map(name => <option key={name} value={name} />)}</datalist>}
                {nluQuery.data && conditionType(inspectorNode.data) === 'intent' && textValue(inspectorNode.data.conditionValue).trim() && !nluQuery.data.intents.includes(textValue(inspectorNode.data.conditionValue).trim()) && <p className="inspector-note" role="alert">Intenção &ldquo;{textValue(inspectorNode.data.conditionValue).trim()}&rdquo; não encontrada na biblioteca NLU do projeto.</p>}
                {nluQuery.data && conditionType(inspectorNode.data) === 'entity' && textValue(inspectorNode.data.conditionValue).trim() && !nluQuery.data.entities.includes(textValue(inspectorNode.data.conditionValue).trim()) && <p className="inspector-note" role="alert">Entidade &ldquo;{textValue(inspectorNode.data.conditionValue).trim()}&rdquo; não encontrada na biblioteca NLU do projeto.</p>}</>}</>)}
            {inspectorNode.type !== 'group' && <>
            <label className="canvas-checkbox"><input type="checkbox" disabled={!editing} checked={inspectorNode.data.isOpen === true} onChange={event => updateData({ isOpen: event.target.checked })} /> Nó aberto</label>
            {inspectorNode.data.isOpen === true && <p className="inspector-note">Acessível de qualquer ponto do fluxo quando sua condição corresponder, sem precisar estar conectado como filho.</p>}
            <label className="canvas-checkbox"><input type="checkbox" disabled={!editing || (nodes.some(node => node.data.isStart === true && node.id !== inspectorNode.id))} checked={inspectorNode.data.isStart === true} onChange={event => updateData({ isStart: event.target.checked })} /> Nó de início</label>
            {nodes.some(node => node.data.isStart === true && node.id !== inspectorNode.id) && <p className="inspector-note">Já existe um nó de início neste fluxo. Desmarque-o primeiro para trocar.</p>}
            </>}
            <label>Título<input disabled={!editing} value={inspectorNode.data.label ?? ''} onChange={event => updateData({ label: event.target.value, ...(inspectorNode.type === 'ibmDialog' ? { title: event.target.value } : {}) })} /></label>
            {inspectorNode.type !== 'group' && modules.length > 0 && (!inspectorNode.parentId || modules.some(module => module.id === inspectorNode.parentId)) && <label>Módulo<select disabled={!editing} value={inspectorNode.parentId ?? ''} onChange={event => changeModule(inspectorNode.id, event.target.value)}><option value="">Nenhum</option>{modules.map(module => <option key={module.id} value={module.id}>{module.data.label || 'Módulo'}</option>)}</select></label>}
            {inspectorNode.type === 'webhook' && (() => {
              const wh = inspectorNode.data.webhook ?? { method: 'GET' as const, url: '', headers: [], body: '', statusVar: '', responseMappings: [] }
              const method = wh.method ?? 'GET'
              const headers = wh.headers ?? []
              const mappings = wh.responseMappings ?? []
              const updateWebhook = (patch: Partial<NonNullable<LocalData['webhook']>>) => updateData({ webhook: { ...wh, ...patch } })
              return <div className="inspector-webhook">
                <h4>Chamada de API</h4>
                <label>Método HTTP<select disabled={!editing} value={method} onChange={event => updateWebhook({ method: event.target.value as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' })}><option value="GET">GET</option><option value="POST">POST</option><option value="PUT">PUT</option><option value="PATCH">PATCH</option><option value="DELETE">DELETE</option></select></label>
                <label>URL da API<input type="url" disabled={!editing} placeholder="https://api.exemplo.com/v1/clientes/$cpf" value={wh.url ?? ''} onChange={event => updateWebhook({ url: event.target.value })} /></label>
                <p className="inspector-note">Use variáveis <code>$nome</code> na URL, headers ou corpo. Endereços locais/privados são bloqueados por segurança.</p>
                {(method === 'POST' || method === 'PUT' || method === 'PATCH') && <label>Corpo JSON<textarea disabled={!editing} placeholder='{"cpf": "$cpf"}' value={wh.body ?? ''} onChange={event => updateWebhook({ body: event.target.value })} /></label>}
                <label>Salvar status HTTP em<select disabled={!editing} value={wh.statusVar ? normalizeVarToken(wh.statusVar) : ''} onChange={event => updateWebhook({ statusVar: event.target.value })}><option value="">Não salvar</option>{wh.statusVar && !globalVarTokens.includes(normalizeVarToken(wh.statusVar)) && <option value={normalizeVarToken(wh.statusVar)}>{normalizeVarToken(wh.statusVar)}</option>}{globalVarTokens.map(token => <option key={token} value={token}>{token}</option>)}</select></label>
                <details open={headers.length > 0}><summary>Headers{headers.length > 0 ? ` (${headers.length})` : ''}</summary>
                  {headers.map((h, idx) => <div className="node-var-row" key={h.id ?? idx}>
                    <div className="node-var-head">
                      <label>Chave<input disabled={!editing} placeholder="Authorization" value={h.key} onChange={event => updateWebhook({ headers: headers.map((item, i) => i === idx ? { ...item, key: event.target.value } : item) })} /></label>
                      <button type="button" className="node-var-remove" disabled={!editing} aria-label={`Remover header ${h.key || idx + 1}`} onClick={() => updateWebhook({ headers: headers.filter((_, i) => i !== idx) })}>×</button>
                    </div>
                    <label>Valor<input disabled={!editing} placeholder="Bearer $token" value={h.value} onChange={event => updateWebhook({ headers: headers.map((item, i) => i === idx ? { ...item, value: event.target.value } : item) })} /></label>
                  </div>)}
                  <Button disabled={!editing} variant="outline" onClick={() => updateWebhook({ headers: [...headers, { id: crypto.randomUUID(), key: '', value: '' }] })}>+ Adicionar header</Button>
                </details>
                <details open={mappings.length > 0}><summary>Mapear resposta JSON{mappings.length > 0 ? ` (${mappings.length})` : ''}</summary>
                  <p className="inspector-note">Extraia campos da resposta JSON usando caminho com ponto (ex.: <code>cliente.nome</code> ou <code>faturas.0.valor</code>).</p>
                  {mappings.map((m, idx) => {
                    const token = m.targetVar ? normalizeVarToken(m.targetVar) : ''
                    return <div className="node-var-row" key={m.id ?? idx}>
                      <div className="node-var-head">
                        <label>Caminho JSON<input disabled={!editing} placeholder="cliente.nome" value={m.jsonPath} onChange={event => updateWebhook({ responseMappings: mappings.map((item, i) => i === idx ? { ...item, jsonPath: event.target.value } : item) })} /></label>
                        <button type="button" className="node-var-remove" disabled={!editing} aria-label={`Remover mapeamento ${m.jsonPath || idx + 1}`} onClick={() => updateWebhook({ responseMappings: mappings.filter((_, i) => i !== idx) })}>×</button>
                      </div>
                      <label>Salvar na variável<select disabled={!editing} value={token} onChange={event => updateWebhook({ responseMappings: mappings.map((item, i) => i === idx ? { ...item, targetVar: event.target.value } : item) })}><option value="">Selecione...</option>{token && !globalVarTokens.includes(token) && <option value={token}>{token}</option>}{globalVarTokens.map(opt => <option key={opt} value={opt}>{opt}</option>)}</select></label>
                    </div>
                  })}
                  <Button disabled={!editing} variant="outline" onClick={() => updateWebhook({ responseMappings: [...mappings, { id: crypto.randomUUID(), jsonPath: '', targetVar: '' }] })}>+ Adicionar mapeamento</Button>
                </details>
              </div>
            })()}
            {inspectorNode.type === 'agent' && (() => {
              const ag = inspectorNode.data.agent ?? { objective: '', greeting: '', maxTurns: 5, useKnowledge: true, captureVars: [], level: 'balanced' as const, maxTokens: 1024 }
              const captureVars = ag.captureVars ?? []
              const availableCapture = globalVarTokens.filter(t => !captureVars.includes(t))
              const updateAgent = (patch: Partial<NonNullable<LocalData['agent']>>) => updateData({ agent: { ...ag, ...patch } })
              return <div className="inspector-agent">
                <h4>Agente IA (com trilhos)</h4>
                <label>Objetivo e instruções do agente<textarea disabled={!editing} rows={4} placeholder="Ex.: Esclareça dúvidas sobre a fatura usando a base de conhecimento e descubra se o cliente prefere Pix ou parcelamento." value={ag.objective ?? ''} onChange={event => updateAgent({ objective: event.target.value })} /></label>
                <label>Saudação inicial (opcional)<textarea disabled={!editing} rows={2} placeholder="Ex.: Olá! Sou o assistente virtual. Como posso te ajudar hoje?" value={ag.greeting ?? ''} onChange={event => updateAgent({ greeting: event.target.value })} /></label>
                <div className="inspector-generative-row">
                  <label>Limite de turnos<input type="number" min={1} max={15} disabled={!editing} value={ag.maxTurns ?? 5} onChange={event => {
                    const parsed = Number(event.target.value)
                    if (Number.isFinite(parsed)) updateAgent({ maxTurns: Math.max(1, Math.min(15, Math.round(parsed))) })
                  }} /></label>
                  <label>Nível<select disabled={!editing} value={ag.level ?? 'balanced'} onChange={event => updateAgent({ level: event.target.value as 'precise' | 'balanced' | 'creative' })}>
                    <option value="precise">Preciso (0.15)</option>
                    <option value="balanced">Equilibrado (0.4)</option>
                    <option value="creative">Criativo (0.8)</option>
                  </select></label>
                </div>
                <label>Limite de tokens<input type="number" min={64} max={4096} step={64} placeholder="1024" disabled={!editing} value={ag.maxTokens ?? ''} onChange={event => {
                  const raw = event.target.value
                  if (!raw) { updateAgent({ maxTokens: undefined }); return }
                  const parsed = Number(raw)
                  if (Number.isFinite(parsed)) updateAgent({ maxTokens: Math.round(parsed) })
                }} onBlur={() => {
                  if (ag.maxTokens === undefined) return
                  const clamped = Math.min(4096, Math.max(64, Math.round(ag.maxTokens)))
                  if (clamped !== ag.maxTokens) updateAgent({ maxTokens: clamped })
                }} /></label>
                <label className="canvas-checkbox"><input type="checkbox" disabled={!editing} checked={ag.useKnowledge !== false} onChange={event => updateAgent({ useKnowledge: event.target.checked })} /> Consultar Base de Conhecimento (RAG)</label>
                <details open={captureVars.length > 0}><summary>Variáveis autorizadas para coleta{captureVars.length > 0 ? ` (${captureVars.length})` : ''}</summary>
                  <p className="inspector-note">O agente só pode preencher variáveis autorizadas aqui (proteção contra sobrescrita indevida).</p>
                  {captureVars.length > 0 && <div className="agent-var-chips">{captureVars.map(v => <span className="agent-var-chip" key={v}>{v}{editing && <button type="button" aria-label={`Remover ${v}`} onClick={() => updateAgent({ captureVars: captureVars.filter(item => item !== v) })}>×</button>}</span>)}</div>}
                  {availableCapture.length > 0 && <label>Autorizar variável<select disabled={!editing} value="" onChange={event => {
                    const nextVar = event.target.value
                    if (!nextVar) return
                    updateAgent({ captureVars: [...captureVars, nextVar] })
                  }}><option value="">Selecione...</option>{availableCapture.map(v => <option key={v} value={v}>{v}</option>)}</select></label>}
                </details>
                <h4>Saídas estruturadas</h4>
                {outputs.map((output, index) => <div className="node-var-row" key={output.id}>
                  <div className="node-var-head">
                    <label>Saída {index + 1}<input disabled={!editing} value={output.name} onChange={event => updateData({ outputs: outputs.map(item => item.id === output.id ? { ...item, name: event.target.value } : item) })} /></label>
                    <button type="button" className="node-var-remove" disabled={!editing || outputs.length <= 1} aria-label={`Remover saída ${index + 1}`} onClick={async () => {
                      if (edges.some(edge => edge.source === inspectorNode.id && edge.sourceHandle === output.id) && !await confirm('Remover esta saída e suas conexões?')) return
                      setEdges(previous => previous.filter(edge => edge.source !== inspectorNode.id || edge.sourceHandle !== output.id))
                      updateData({ outputs: outputs.filter(item => item.id !== output.id) })
                    }}>×</button>
                  </div>
                  <label>Critério para sair por {output.name || `Saída ${index + 1}`}<textarea disabled={!editing} rows={2} placeholder="Ex.: Quando o cliente confirmar que quer emitir o boleto." value={textValue(output.description)} onChange={event => updateData({ outputs: outputs.map(item => item.id === output.id ? { ...item, description: event.target.value } : item) })} /></label>
                </div>)}
                <Button disabled={!editing} variant="outline" onClick={() => updateData({ outputs: [...outputs, { id: crypto.randomUUID(), name: `Saída ${outputs.length + 1}`, description: '' }] })}>+ Adicionar saída</Button>
              </div>
            })()}
            {(inspectorNode.type === 'text' || inspectorNode.type === 'options' || inspectorNode.type === 'generative') && (() => {
              const isGen = Boolean(inspectorNode.data.generative ?? inspectorNode.type === 'generative')
              const maxTokens = typeof inspectorNode.data.generativeMaxTokens === 'number' ? inspectorNode.data.generativeMaxTokens : undefined
              const level = inspectorNode.data.generativeLevel ?? 'balanced'
              return <div className="inspector-response-mode">
                <span className="inspector-field-label">Tipo de resposta</span>
                <div className="response-mode-toggle" role="group" aria-label="Tipo de resposta">
                  <button type="button" className={!isGen ? 'is-active' : undefined} aria-pressed={!isGen} disabled={!editing} onClick={() => updateData({ generative: false })}>Padrão</button>
                  <button type="button" className={isGen ? 'is-active is-generative' : undefined} aria-pressed={isGen} disabled={!editing} onClick={() => updateData({ generative: true })}>✦ Generativa</button>
                </div>
                {isGen && <div className="inspector-generative-config">
                  <div className="inspector-generative-row">
                    <label>Limite de tokens<input type="number" min={64} max={4096} step={64} placeholder="1024" disabled={!editing} value={maxTokens ?? ''} onChange={event => {
                      const raw = event.target.value
                      if (!raw) { updateData({ generativeMaxTokens: undefined }); return }
                      const parsed = Number(raw)
                      if (Number.isFinite(parsed)) updateData({ generativeMaxTokens: Math.round(parsed) })
                    }} onBlur={() => {
                      if (maxTokens === undefined) return
                      const clamped = Math.min(4096, Math.max(64, Math.round(maxTokens)))
                      if (clamped !== maxTokens) updateData({ generativeMaxTokens: clamped })
                    }} /></label>
                    <label>Nível<select disabled={!editing} value={level} onChange={event => updateData({ generativeLevel: event.target.value as 'precise' | 'balanced' | 'creative' })}>
                      <option value="precise">Preciso (0.15)</option>
                      <option value="balanced">Equilibrado (0.4)</option>
                      <option value="creative">Criativo (0.8)</option>
                    </select></label>
                  </div>
                  <p className="inspector-note">✦ Modo IA: o texto abaixo funciona como instrução (prompt) para a IA gerar a resposta ao usuário usando as variáveis <code>$</code> e a mensagem recebida.</p>
                </div>}
              </div>
            })()}
            {inspectorNode.type !== 'group' && inspectorNode.type !== 'agent' && (inspectorNode.type !== 'ibmDialog' || ibmTexts.length === 1 || inspectorNode.data.text !== undefined) && <><label>{inspectorNode.type === 'webhook' ? 'Mensagem opcional ao usuário' : (inspectorNode.data.generative ?? inspectorNode.type === 'generative') ? 'Instrução para a IA (Prompt)' : 'Resposta'}<textarea disabled={!editing} placeholder={inspectorNode.type === 'webhook' ? 'Deixe vazio para seguir automaticamente ao próximo nó' : (inspectorNode.data.generative ?? inspectorNode.type === 'generative') ? 'Ex.: Responda com empatia ao cliente $cliente explicando que vamos gerar a segunda via do boleto.' : 'Ex.: Olá $cliente'} value={inspectorNode.data.text ?? ibmTexts[0]?.text ?? ''} onChange={event => updateData({ text: event.target.value })} /></label>{globalVarTokens.length > 0 && <p className="inspector-note">Variáveis disponíveis: {globalVarTokens.join(', ')}</p>}</>}
            {inspectorNode.type === 'ibmDialog' && ibmTexts.length !== 1 && inspectorNode.data.text === undefined && <p className="inspector-note">Este formato de resposta IBM não pode ser editado neste painel; o conteúdo existente será preservado.</p>}
            {inspectorNode.type === 'options' && <><h4>Opções</h4>{outputs.map((output, index) => <div key={output.id}><label>Opção {index + 1}<input disabled={!editing} value={output.name} onChange={event => updateData({ outputs: outputs.map(item => item.id === output.id ? { ...item, name: event.target.value } : item) })} /></label><label>Resposta da opção {index + 1}<textarea disabled={!editing} value={textValue(output.response)} onChange={event => updateData({ outputs: outputs.map(item => item.id === output.id ? { ...item, response: event.target.value } : item) })} /></label><Button disabled={!editing} variant="outline" onClick={async () => { if (edges.some(edge => edge.source === inspectorNode.id && edge.sourceHandle === output.id) && !await confirm('Remover esta opção e suas conexões?')) return; setEdges(previous => previous.filter(edge => edge.source !== inspectorNode.id || edge.sourceHandle !== output.id)); updateData({ outputs: outputs.filter(item => item.id !== output.id) }) }}>Remover opção</Button></div>)}<Button disabled={!editing} variant="outline" onClick={() => updateData({ outputs: [...outputs, { id: crypto.randomUUID(), name: `Opção ${outputs.length + 1}` }] })}>Adicionar opção</Button></>}
            {inspectorNode.type !== 'group' && inspectorNode.type !== 'agent' && inspectorNode.type !== 'webhook' && nodeWaitsForInput(inspectorNode) && (
              <details className="inspector-reask" open={Boolean(inspectorNode.data.reaskMessage?.trim())}>
                <summary>Repergunta (Re-ask){inspectorNode.data.reaskMessage?.trim() ? ` · ${inspectorNode.data.reaskMaxRetries ?? 2}×` : ''}</summary>
                <p className="inspector-note">Se o usuário não responder algo válido, o bot repete esta mensagem mantendo o mesmo nó (e os botões de opção). Ao atingir o limite, segue pela conexão de Fallback.</p>
                <label>Mensagem de re-ask
                  <textarea
                    disabled={!editing}
                    placeholder="Ex.: Não entendi. Gostaria de falar com $nomeCompleto, é você?"
                    value={inspectorNode.data.reaskMessage ?? ''}
                    onChange={event => updateData({ reaskMessage: event.target.value || undefined })}
                  />
                </label>
                <label>Máximo de tentativas
                  <select
                    disabled={!editing}
                    value={inspectorNode.data.reaskMaxRetries ?? 2}
                    onChange={event => updateData({ reaskMaxRetries: Number(event.target.value) })}
                  >
                    <option value={1}>1 tentativa</option>
                    <option value={2}>2 tentativas</option>
                    <option value={3}>3 tentativas</option>
                    <option value={4}>4 tentativas</option>
                    <option value={5}>5 tentativas</option>
                  </select>
                </label>
              </details>
            )}
            {inspectorNode.type !== 'group' && (inspectorNode.data.variables === undefined || Array.isArray(inspectorNode.data.variables)) && (() => {
              const assignedTokens = new Set(variables.map(v => normalizeVarToken(v.name)))
              const unassignedTokens = globalVarTokens.filter(token => !assignedTokens.has(token))
              return <details open={variables.length > 0}><summary>Atribuir variáveis{variables.length > 0 ? ` (${variables.length})` : ''}</summary>{globalVarTokens.length === 0 && variables.length === 0 ? <p className="inspector-note">Nenhuma variável global criada. Crie variáveis em <strong>Variáveis de contexto</strong> no menu esquerdo para atribuir valores aqui.</p> : <><p className="inspector-note">Escolha uma variável global e defina um valor ou expressão JavaScript (ex.: <code>$input</code>, <code>$tentativas + 1</code>, <code>$nome.toUpperCase()</code>).</p>{variables.map(item => {
                const token = normalizeVarToken(item.name)
                return <div className="node-var-row" key={item.id}>
                  <div className="node-var-head">
                    <label>Variável<select disabled={!editing} value={token} onChange={event => {
                      const nextToken = event.target.value
                      updateData({ variables: variables.map(v => v.id === item.id ? { ...v, name: nextToken, scope: 'context' as const } : v) })
                    }}>{!globalVarTokens.includes(token) && <option value={token}>{token}</option>}{globalVarTokens.map(opt => <option key={opt} value={opt} disabled={opt !== token && assignedTokens.has(opt)}>{opt}</option>)}</select></label>
                    <button type="button" className="node-var-remove" disabled={!editing} aria-label={`Remover atribuição de ${token}`} title="Remover atribuição deste nó" onClick={() => updateData({ variables: variables.filter(v => v.id !== item.id) })}>×</button>
                  </div>
                  <label>Valor de {token}<input disabled={!editing} placeholder="Ex.: José, $input ou $tentativas + 1" value={item.value} onChange={event => updateData({ variables: variables.map(v => v.id === item.id ? { ...v, name: token, value: event.target.value, scope: 'context' as const } : v) })} /></label>
                </div>
              })}{unassignedTokens.length > 0 && <label>Atribuir variável<select disabled={!editing} value="" onChange={event => {
                const nextToken = event.target.value
                if (!nextToken) return
                updateData({ variables: [...variables, { id: crypto.randomUUID(), name: nextToken, value: '', scope: 'context' as const }] })
              }}><option value="">Selecione uma variável...</option>{unassignedTokens.map(token => <option key={token} value={token}>{token}</option>)}</select></label>}</>}</details>
            })()}
            {inspectorNode.type !== 'group' && <details open={Boolean(inspectorNode.data.note)}><summary>Nota adesiva{inspectorNode.data.note ? ' (ativa)' : ''}</summary>{inspectorNode.data.note ? <>
              <div className="inspector-sticky-colors">
                <span>Cor</span>
                <div>{stickyColors.map(item => <button key={item.id} type="button" disabled={!editing} className={`sticky-dot sticky-dot-${item.id}${(inspectorNode.data.note?.color ?? 'yellow') === item.id ? ' is-active' : ''}`} aria-label={`Cor ${item.label}`} title={item.label} onClick={() => updateData({ note: { ...inspectorNode.data.note!, color: item.id } })} />)}</div>
              </div>
              <label>Texto da nota adesiva<textarea disabled={!editing} placeholder="Anotação para documentação ou revisão..." value={inspectorNode.data.note.text} onChange={event => updateData({ note: { ...inspectorNode.data.note!, text: event.target.value } })} /></label>
              <Button disabled={!editing} variant="outline" onClick={() => updateData({ note: undefined })}>Remover nota</Button>
            </> : <>
              <p className="inspector-note">Adicione um post-it vinculado a este nó para documentar regras ou revisões. Ele acompanha o nó ao movê-lo.</p>
              <Button disabled={!editing} variant="outline" onClick={() => updateData({ note: { text: '', color: 'yellow' } })}>Adicionar nota adesiva</Button>
            </>}</details>}
          </>}</aside>
        </div></NodeActions.Provider>
      </>}
    </div>

  </>
}
