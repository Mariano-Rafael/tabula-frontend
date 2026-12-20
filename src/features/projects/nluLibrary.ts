import { z } from 'zod'
import { request } from '../../shared/api/client'

const name = z.string().regex(/^[A-Za-z0-9_]{1,128}$/)
const example = z.string().min(1).max(1000).refine(value => value.trim().length > 0 && !/[\r\n]/.test(value))
const synonym = z.string().min(1).max(255).refine(value => value.trim().length > 0 && !/[\r\n]/.test(value))
const intent = z.object({ name, examples: z.array(example).max(200) }).strict()
const entity = z.object({ name, values: z.array(z.object({ value: synonym, synonyms: z.array(synonym).max(100) }).strict()).max(200) }).strict()
export const librarySchema = z.object({ intents: z.array(intent).max(500), entities: z.array(entity).max(500) }).strict().superRefine((library, ctx) => {
  for (const [type, items] of [['intenções', library.intents], ['entidades', library.entities]] as const) {
    const names = items.map(item => item.name.toLowerCase())
    if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', message: `Nomes duplicados em ${type}.` })
  }
  for (const item of library.entities) {
    const values = item.values.map(value => value.value.trim().toLowerCase())
    if (new Set(values).size !== values.length) ctx.addIssue({ code: 'custom', message: `Valores duplicados em ${item.name}.` })
  }
})
export type NluLibrary = z.infer<typeof librarySchema>
export type NluIntent = NluLibrary['intents'][number]
export type NluEntity = NluLibrary['entities'][number]
export type LibrarySnapshot = { data: NluLibrary; etag: string }

export function parseLibraryImport(value: unknown): NluLibrary {
  const parsed = z.object({ intents: z.array(intent).max(500).optional(), entities: z.array(entity).max(500).optional() }).strict().safeParse(value)
  if (!parsed.success || (!parsed.data.intents && !parsed.data.entities)) throw new Error('Formato inválido. Use os campos intents e/ou entities conforme o modelo JSON.')
  return validateLibrary({ intents: parsed.data.intents ?? [], entities: parsed.data.entities ?? [] })
}

export function validateLibrary(value: unknown): NluLibrary {
  const parsed = librarySchema.safeParse(value)
  if (!parsed.success) throw new Error(parsed.error.issues.find(issue => issue.code === 'custom')?.message ?? 'Formato inválido. Use nomes com letras, números ou sublinhado e confira o modelo JSON.')
  return parsed.data
}

function snapshot(data: unknown, etag: string | null): LibrarySnapshot {
  if (!etag || !/^"nlu-(0|[1-9][0-9]*)"$/.test(etag)) throw new Error('A API retornou uma revisão inválida. Recarregue antes de editar.')
  return { data: validateLibrary(data), etag }
}

export async function readLibrary(projectId: string, signal?: AbortSignal): Promise<LibrarySnapshot> {
  const result = await request<unknown>(`/projects/${encodeURIComponent(projectId)}/nlu-library`, { signal })
  return snapshot(result.data, result.etag)
}

export async function saveLibrary(projectId: string, etag: string, library: NluLibrary): Promise<LibrarySnapshot> {
  const data = validateLibrary(library)
  if (new TextEncoder().encode(JSON.stringify(data)).length > 512 * 1024) throw new Error('A biblioteca excede o limite de 512 KiB.')
  const result = await request<unknown>(`/projects/${encodeURIComponent(projectId)}/nlu-library`, { method: 'PUT', headers: { 'If-Match': etag }, body: JSON.stringify(data) })
  const updated = snapshot(result.data, result.etag)
  if (BigInt(updated.etag.slice(5, -1)) !== BigInt(etag.slice(5, -1)) + 1n) throw new Error('A API retornou uma revisão inesperada. Recarregue a biblioteca.')
  return updated
}

export function mergeLibrary(current: NluLibrary, incoming: NluLibrary): NluLibrary {
  return validateLibrary({ intents: [...current.intents, ...incoming.intents], entities: [...current.entities, ...incoming.entities] })
}

export interface NluTestCandidate {
  intent: string
  score: number
}

export interface NluTestMatchedEntity {
  entity: string
  value: string
  matchedText: string
}

export interface NluTestResult {
  intent: string | null
  confidence: number | null
  candidates: NluTestCandidate[]
  matchedEntities: NluTestMatchedEntity[]
  provider: string
  hybridLlmUsed: boolean
  libraryRevision: number
}

export async function testNluPhrase(projectId: string, text: string): Promise<NluTestResult> {
  const result = await request<NluTestResult>(`/projects/${encodeURIComponent(projectId)}/nlu-library/test`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  })
  return result.data
}
