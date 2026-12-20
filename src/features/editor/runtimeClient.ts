import { z } from 'zod'
import { ApiError, request, type ApiResult } from '../../shared/api/client'

const canvasSchema = z.object({
  schemaVersion: z.literal(1),
  nodes: z.array(z.unknown()),
  edges: z.array(z.unknown()),
  viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number() }).passthrough(),
}).passthrough()
const revisionSchema = z.number().int().safe().positive()
const diagnosticSchema = z.object({ code: z.string(), elementId: z.string().nullable() }).passthrough()
const optionSchema = z.object({ id: z.string(), label: z.string() }).passthrough()
const matchedEntitySchema = z.object({ entity: z.string(), value: z.string(), matchedText: z.string() }).passthrough()
const candidateSchema = z.object({ intent: z.string(), score: z.number() }).passthrough()
const recognitionSchema = z.object({
  intent: z.string().nullable(),
  confidence: z.number().nullable().optional(),
  entities: z.array(z.string()).default([]),
  matchedEntities: z.array(matchedEntitySchema).optional(),
  candidates: z.array(candidateSchema).optional(),
  provider: z.string().optional(),
  libraryRevision: z.number().int().nonnegative().optional(),
}).passthrough()
const outcomeSchema = z.object({
  revision: revisionSchema,
  state: z.enum(['WAITING', 'FINISHED', 'DIAGNOSTIC']),
  sessionStatus: z.enum(['OPEN', 'CLOSED']),
  outputs: z.array(z.object({ nodeId: z.string(), text: z.string() }).passthrough()),
  visited: z.array(z.string()),
  diagnostics: z.array(diagnosticSchema),
  recognition: recognitionSchema.nullable().optional(),
  options: z.array(optionSchema).optional(),
  context: z.record(z.string(), z.unknown()).optional(),
})
const sessionSchema = outcomeSchema.extend({
  id: z.string().min(1),
  projectId: z.string().min(1),
  flowId: z.string().min(1),
  versionId: z.string().min(1),
  versionRevision: revisionSchema,
}).passthrough()
const historyItemSchema = outcomeSchema.extend({ text: z.string().nullable() }).passthrough().superRefine((item, context) => {
  const invalidClose = item.sessionStatus === 'CLOSED' && (item.revision === 1 || item.text !== null || item.outputs.length > 0 || item.visited.length > 0 || item.diagnostics.length > 0)
  const invalidOpen = item.sessionStatus === 'OPEN' && (item.revision === 1 ? item.text !== null : item.text === null || item.text.length === 0)
  if (invalidClose || invalidOpen) context.addIssue({ code: 'custom', message: 'Evento de runtime inconsistente.' })
})
const summarySchema = z.object({
  id: z.string().min(1), projectId: z.string().min(1), flowId: z.string().min(1), versionId: z.string().min(1),
  versionRevision: revisionSchema, revision: revisionSchema,
  state: z.enum(['WAITING', 'FINISHED', 'DIAGNOSTIC']), sessionStatus: z.enum(['OPEN', 'CLOSED']),
  openedAt: z.string().datetime({ offset: true }),
  closedAt: z.string().datetime({ offset: true }).nullable().optional(),
}).passthrough().superRefine((item, context) => {
  if (item.sessionStatus === 'CLOSED' && item.revision === 1) context.addIssue({ code: 'custom', message: 'Resumo de runtime inconsistente.' })
})
const pageFields = {
  page: z.number().int().safe().min(0).max(1_000_000),
  size: z.number().int().safe().min(1).max(100),
  totalElements: z.number().int().safe().nonnegative(),
  totalPages: z.number().int().safe().nonnegative(),
}
const summaryPageSchema = z.object({ ...pageFields, items: z.array(summarySchema) }).passthrough()
const eventPageSchema = z.object({ ...pageFields, items: z.array(historyItemSchema) }).passthrough()
const detailSchema = sessionSchema.extend({
  history: z.array(historyItemSchema).min(1).max(10),
  historyTruncated: z.boolean(),
}).superRefine((detail, context) => {
  const history = detail.history
  const last = history.at(-1)
  const outcome = (item: z.output<typeof outcomeSchema>) => ({
    state: item.state,
    sessionStatus: item.sessionStatus,
    outputs: item.outputs.map(({ nodeId, text }) => ({ nodeId, text })),
    visited: item.visited,
    diagnostics: item.diagnostics.map(({ code, elementId }) => ({ code, elementId })),
  })
  if (!last || last.revision !== detail.revision || history.some((item, index) => index > 0 && (item.revision <= history[index - 1].revision || history[index - 1].sessionStatus === 'CLOSED')) || JSON.stringify(outcome(last)) !== JSON.stringify(outcome(detail))) {
    context.addIssue({ code: 'custom', message: 'Histórico de runtime inconsistente.' })
  }
})

export type RuntimeCanvas = z.input<typeof canvasSchema>
export type RuntimeDiagnostic = z.output<typeof diagnosticSchema>
export type RuntimeOption = z.output<typeof optionSchema>
export type RuntimeRecognition = z.output<typeof recognitionSchema>
export type RuntimeSession = z.output<typeof sessionSchema>
export type RuntimeSessionDetail = z.output<typeof detailSchema>
export type RuntimeHistoryItem = z.output<typeof historyItemSchema>
export type RuntimeSessionSummary = z.output<typeof summarySchema>
export type RuntimeSessionPage = z.output<typeof summaryPageSchema>
export type RuntimeEventPage = z.output<typeof eventPageSchema>
export interface OpenRuntimeSession {
  projectId: string
  flowId: string
  versionId: string
  revision: number
  canvas: RuntimeCanvas
}

// A chamada não é repetida automaticamente. Uma intenção pode ser reenviada
// explicitamente com os mesmos bytes, revisão e chave após resultado incerto.
export type RuntimeIntent = (signal?: AbortSignal) => Promise<ApiResult<RuntimeSession>>

function nonBlank(value: string, field: string): string {
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) throw new Error(`${field} inválido.`)
  return value
}

function validRevision(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${field} inválida.`)
  return value
}

function validIdempotencyKey(value: string): string {
  if (typeof value !== 'string' || value.length > 100 || /^[\u0020\u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]*$/u.test(value) || /[\u0000-\u001f\u007f-\u009f]/.test(value)) {
    throw new Error('Chave de idempotência inválida.')
  }
  // Headers normaliza espaços nas extremidades e pode rejeitar caracteres não transportáveis.
  try {
    if (new Headers({ 'Idempotency-Key': value }).get('Idempotency-Key') !== value) throw new Error()
  } catch {
    throw new Error('Chave de idempotência não pode ser transmitida sem alteração.')
  }
  return value
}

/** Retorna diagnósticos válidos de um 422 sem modificar ou substituir o ApiError. */
export function runtimeErrorDiagnostics(error: unknown): RuntimeDiagnostic[] | null {
  if (!(error instanceof ApiError) || error.status !== 422 || !error.problem) return null
  const diagnostics = (error.problem as { diagnostics?: unknown }).diagnostics
  const parsed = z.array(diagnosticSchema).safeParse(diagnostics)
  return parsed.success ? parsed.data : null
}

function assertJson(value: unknown, ancestors = new Set<object>()): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number' && Number.isFinite(value)) return
  if (typeof value !== 'object' || ancestors.has(value)) throw new Error('Canvas contém dados que não podem ser enviados em JSON.')
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    throw new Error('Canvas contém dados que não podem ser enviados em JSON.')
  }
  ancestors.add(value)
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!(i in value)) throw new Error('Canvas contém dados que não podem ser enviados em JSON.')
      assertJson(value[i], ancestors)
    }
  } else {
    for (const item of Object.values(value)) assertJson(item, ancestors)
  }
  ancestors.delete(value)
}

function parseSession(result: ApiResult<unknown>): ApiResult<RuntimeSession> {
  const parsed = sessionSchema.safeParse(result.data)
  if (!parsed.success || result.etag !== `"${parsed.data.revision}"` || (parsed.data.sessionStatus === 'CLOSED' && (parsed.data.revision === 1 || parsed.data.outputs.length > 0 || parsed.data.visited.length > 0 || parsed.data.diagnostics.length > 0))) throw new Error('Resposta da sessão de runtime inválida; verifique o estado antes de continuar.')
  return { ...result, data: parsed.data }
}

function parseDetail(result: ApiResult<unknown>): ApiResult<RuntimeSessionDetail> {
  const parsed = detailSchema.safeParse(result.data)
  if (!parsed.success || result.etag !== `"${parsed.data.revision}"`) throw new Error('Resposta da sessão de runtime inválida; verifique o estado antes de continuar.')
  return { ...result, data: parsed.data }
}

export function prepareRuntimeSession(input: OpenRuntimeSession, idempotencyKey: string): RuntimeIntent {
  const projectId = nonBlank(input.projectId, 'Projeto')
  const flowId = nonBlank(input.flowId, 'Fluxo')
  const versionId = nonBlank(input.versionId, 'Versão')
  const revision = validRevision(input.revision, 'Revisão da versão')
  const key = validIdempotencyKey(idempotencyKey)
  // Serializar uma única vez impede que edições posteriores alterem um reenvio.
  const canvas = canvasSchema.parse(input.canvas)
  for (const node of canvas.nodes) {
    if (!node || typeof node !== 'object' || !('data' in node)) continue
    const data = node.data
    if (data && typeof data === 'object' && 'waitForUserInput' in data && typeof data.waitForUserInput !== 'boolean') {
      throw new Error('waitForUserInput deve ser booleano quando presente.')
    }
  }
  assertJson(canvas)
  const body = JSON.stringify({ flowId, versionId, revision, canvas })
  // A serialização não deve remover campos obrigatórios do canvas.
  canvasSchema.parse(JSON.parse(body).canvas)
  const path = `/projects/${encodeURIComponent(projectId)}/runtime-sessions`
  return async signal => {
    const result = parseSession(await request<unknown>(path, {
      method: 'POST', headers: { 'Idempotency-Key': key }, body, signal,
    }))
    const data = result.data
    if (data.projectId.toLowerCase() !== projectId.toLowerCase() || data.flowId.toLowerCase() !== flowId.toLowerCase() || data.versionId.toLowerCase() !== versionId.toLowerCase() || data.versionRevision !== revision || data.revision !== 1 || data.sessionStatus !== 'OPEN') {
      throw new Error('Resposta da sessão de runtime incompatível com a abertura; verifique o estado antes de continuar.')
    }
    return result
  }
}

export async function getRuntimeSession(id: string, signal?: AbortSignal): Promise<ApiResult<RuntimeSessionDetail>> {
  const sessionId = nonBlank(id, 'Sessão')
  const path = `/runtime-sessions/${encodeURIComponent(sessionId)}`
  const result = parseDetail(await request<unknown>(path, { signal }))
  if (result.data.id.toLowerCase() !== sessionId.toLowerCase()) throw new Error('Resposta da sessão de runtime incompatível com a consulta.')
  return result
}

function validPage(page: number, size: number): void {
  if (!Number.isSafeInteger(page) || page < 0 || page > 1_000_000 || !Number.isSafeInteger(size) || size < 1 || size > 100) {
    throw new Error('Paginação de runtime inválida.')
  }
}

function checkPage(data: { page: number; size: number; totalElements: number; totalPages: number; items: unknown[] }, page: number, size: number): void {
  const total = BigInt(data.totalElements)
  const expectedPages = Number((total + BigInt(size) - 1n) / BigInt(size))
  if (data.page !== page || data.size !== size || data.totalPages !== expectedPages || data.items.length > size) {
    throw new Error('Página de runtime inválida.')
  }
}

export async function listRuntimeSessions(projectId: string, page = 0, size = 20, signal?: AbortSignal): Promise<ApiResult<RuntimeSessionPage>> {
  const project = nonBlank(projectId, 'Projeto')
  validPage(page, size)
  const result = await request<unknown>(`/projects/${encodeURIComponent(project)}/runtime-sessions?page=${page}&size=${size}`, { signal })
  const parsed = summaryPageSchema.safeParse(result.data)
  if (!parsed.success) throw new Error('Página de runtime inválida.')
  checkPage(parsed.data, page, size)
  if (parsed.data.items.some(item => item.projectId.toLowerCase() !== project.toLowerCase())) throw new Error('Página de runtime incompatível com o projeto.')
  return { ...result, data: parsed.data }
}

export async function listRuntimeEvents(id: string, page = 0, size = 20, signal?: AbortSignal): Promise<ApiResult<RuntimeEventPage>> {
  const sessionId = nonBlank(id, 'Sessão')
  validPage(page, size)
  const result = await request<unknown>(`/runtime-sessions/${encodeURIComponent(sessionId)}/events?page=${page}&size=${size}`, { signal })
  const parsed = eventPageSchema.safeParse(result.data)
  if (!parsed.success) throw new Error('Página de eventos de runtime inválida.')
  const data = parsed.data
  checkPage(data, page, size)
  const offset = page * size
  const expectedItems = Math.min(size, Math.max(0, data.totalElements - offset))
  if (data.totalElements < 1 || data.items.length !== expectedItems || data.items.some((item, index) => item.revision !== offset + index + 1 || (item.sessionStatus === 'CLOSED' && item.revision !== data.totalElements))) {
    throw new Error('Página de eventos de runtime inconsistente.')
  }
  return { ...result, data }
}

export function prepareRuntimeClose(id: string, revision: number, idempotencyKey: string): RuntimeIntent {
  const sessionId = nonBlank(id, 'Sessão')
  const sessionRevision = validRevision(revision, 'Revisão da sessão')
  const key = validIdempotencyKey(idempotencyKey)
  const path = `/runtime-sessions/${encodeURIComponent(sessionId)}/close`
  return async signal => {
    const result = parseSession(await request<unknown>(path, {
      method: 'POST', headers: { 'If-Match': `"${sessionRevision}"`, 'Idempotency-Key': key }, signal,
    }))
    if (result.data.id.toLowerCase() !== sessionId.toLowerCase() || result.data.revision !== sessionRevision + 1 || result.data.sessionStatus !== 'CLOSED') {
      throw new Error('Resposta da sessão de runtime incompatível com o fechamento; verifique o estado antes de continuar.')
    }
    return result
  }
}

export function prepareRuntimeTurn(id: string, revision: number, text: string, idempotencyKey: string): RuntimeIntent {
  const sessionId = nonBlank(id, 'Sessão')
  const sessionRevision = validRevision(revision, 'Revisão da sessão')
  const key = validIdempotencyKey(idempotencyKey)
  if (typeof text !== 'string' || !text.trim() || text.length > 10000) throw new Error('Mensagem inválida.')
  const path = `/runtime-sessions/${encodeURIComponent(sessionId)}/turns`
  const body = JSON.stringify({ text })
  return async signal => {
    const result = parseSession(await request<unknown>(path, {
      method: 'POST', headers: { 'If-Match': `"${sessionRevision}"`, 'Idempotency-Key': key }, body, signal,
    }))
    if (result.data.id.toLowerCase() !== sessionId.toLowerCase() || result.data.revision !== sessionRevision + 1 || result.data.sessionStatus !== 'OPEN') {
      throw new Error('Resposta da sessão de runtime incompatível com o turno; verifique o estado antes de continuar.')
    }
    return result
  }
}
