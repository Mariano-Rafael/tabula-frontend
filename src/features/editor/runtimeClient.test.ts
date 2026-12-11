import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, clearCsrf } from '../../shared/api/client'
import { getRuntimeSession, listRuntimeEvents, listRuntimeSessions, prepareRuntimeClose, prepareRuntimeSession, prepareRuntimeTurn, runtimeErrorDiagnostics } from './runtimeClient'

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}
const csrf = () => json({ headerName: 'X-CSRF-TOKEN', token: 'token' })
const projectId = 'c0a80101-0000-4000-8000-000000000001'
const flowId = 'c0a80101-0000-4000-8000-000000000002'
const versionId = 'c0a80101-0000-4000-8000-000000000003'
const sessionId = 'c0a80101-0000-4000-8000-000000000004'
const canvas = () => ({ schemaVersion: 1 as const, nodes: [{ id: 'n1', type: 'text', position: { x: 0, y: 0 }, data: { text: 'Olá', isStart: true, waitForUserInput: true, conditionType: 'boolean', conditionValue: 'true' } }, { id: 'n2', type: 'text', position: { x: 1, y: 0 }, data: { text: 'Continuar', waitForUserInput: false, conditionType: 'boolean', conditionValue: 'true' } }], edges: [{ id: 'e1', source: 'n1', target: 'n2' }], viewport: { x: 0, y: 0, zoom: 1 } })
const openInput = () => ({ projectId, flowId, versionId, revision: 3, canvas: canvas() })
const session = (overrides: Record<string, unknown> = {}) => ({
  id: sessionId, projectId, flowId, versionId, versionRevision: 3,
  revision: 1, state: 'WAITING', sessionStatus: 'OPEN', outputs: [{ nodeId: 'n1', text: 'Olá' }], visited: ['n1'], diagnostics: [], ...overrides,
})
const detail = (overrides: Record<string, unknown> = {}) => ({
  ...session(), history: [{ revision: 1, text: null, state: 'WAITING', sessionStatus: 'OPEN', outputs: [{ nodeId: 'n1', text: 'Olá' }], visited: ['n1'], diagnostics: [] }], historyTruncated: false, ...overrides,
})
const runtimeResponse = (body: { revision: unknown }, status = 200) => json(body, status, { ETag: `"${body.revision}"`, 'Cache-Control': 'no-store' })

afterEach(() => { clearCsrf(); vi.unstubAllGlobals() })

describe('cliente de runtime (fixtures HTTP)', () => {
  it('abre a versão e transmite documento, revisão, CSRF e chave sem alterar o canvas', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockResolvedValueOnce(runtimeResponse(session(), 201))
    vi.stubGlobal('fetch', fetchMock)
    const input = openInput()
    const result = await prepareRuntimeSession(input, 'open-key')()
    expect(result).toMatchObject({ status: 201, etag: '"1"', data: session() })
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual(['/api/v1/auth/csrf', `/api/v1/projects/${projectId}/runtime-sessions`])
    const init = fetchMock.mock.calls[1][1]
    expect(init.credentials).toBe('include')
    expect(init.method).toBe('POST')
    expect(init.headers.get('Idempotency-Key')).toBe('open-key')
    expect(init.headers.get('X-CSRF-TOKEN')).toBe('token')
    expect(init.headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(init.body)).toEqual({ flowId, versionId, revision: 3, canvas: input.canvas })
  })

  it('rejeita dados inválidos antes de qualquer requisição', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(() => prepareRuntimeSession({ ...openInput(), versionId: '' }, 'k')).toThrow()
    expect(() => prepareRuntimeSession({ ...openInput(), revision: -1 }, 'k')).toThrow()
    expect(() => prepareRuntimeSession({ ...openInput(), revision: 0 }, 'k')).toThrow('Revisão da versão inválida')
    expect(() => prepareRuntimeSession({ ...openInput(), revision: Number.MAX_SAFE_INTEGER + 1 }, 'k')).toThrow()
    expect(() => prepareRuntimeSession({ ...openInput(), canvas: { ...canvas(), schemaVersion: 2 } } as never, 'k')).toThrow()
    expect(() => prepareRuntimeSession({ ...openInput(), canvas: { ...canvas(), nodes: [undefined] } }, 'k')).toThrow()
    expect(() => prepareRuntimeSession({ ...openInput(), canvas: { ...canvas(), nodes: [{ id: 'n1', data: { waitForUserInput: 'true' } }] } }, 'k')).toThrow('waitForUserInput')
    expect(() => prepareRuntimeSession({ ...openInput(), canvas: { ...canvas(), nodes: [{ id: 'n1', data: { waitForUserInput: null } }] } }, 'k')).toThrow('waitForUserInput')
    expect(() => prepareRuntimeSession(openInput(), '')).toThrow()
    expect(() => prepareRuntimeSession(openInput(), 'a'.repeat(101))).toThrow()
    expect(() => prepareRuntimeSession(openInput(), 'a\u007fb')).toThrow()
    expect(() => prepareRuntimeSession(openInput(), ' key ')).toThrow()
    expect(() => prepareRuntimeTurn('s', NaN, 'oi', 'k')).toThrow()
    expect(() => prepareRuntimeTurn('s', 1, 'a'.repeat(10001), 'k')).toThrow()
    expect(() => prepareRuntimeTurn('s', 1, '  ', 'k')).toThrow()
    expect(() => prepareRuntimeTurn('s', 1, 'oi', 'k\ninjetada')).toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reenvia abertura incerta somente quando solicitado com chave e corpo originais', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockRejectedValueOnce(new TypeError('rede')).mockResolvedValueOnce(runtimeResponse(session(), 201))
    vi.stubGlobal('fetch', fetchMock)
    const input = openInput()
    const intent = prepareRuntimeSession(input, 'open-key')
    await expect(intent()).rejects.toThrow('rede')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    input.canvas.nodes[0].data.text = 'Alterado depois'
    await intent()
    const first = fetchMock.mock.calls[1][1]
    const second = fetchMock.mock.calls[2][1]
    expect(second.body).toBe(first.body)
    expect(JSON.parse(second.body).canvas.nodes[0].data.text).toBe('Olá')
    expect(second.headers.get('Idempotency-Key')).toBe(first.headers.get('Idempotency-Key'))
  })

  it('envia turno com revisão de sessão entre aspas e preserva a intenção em reenvio explícito', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockRejectedValueOnce(new TypeError('rede')).mockResolvedValueOnce(runtimeResponse(session({ revision: 2, state: 'FINISHED', outputs: [{ nodeId: 'n2', text: 'Continuar' }], visited: ['n2'] })))
    vi.stubGlobal('fetch', fetchMock)
    const intent = prepareRuntimeTurn(sessionId, 1, '  oi  ', 'turn-key')
    await expect(intent()).rejects.toThrow('rede')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const result = await intent()
    expect(result.data).toMatchObject({ revision: 2, state: 'FINISHED' })
    for (const call of fetchMock.mock.calls.slice(1)) {
      expect(call[0]).toBe(`/api/v1/runtime-sessions/${sessionId}/turns`)
      expect(call[1].headers.get('If-Match')).toBe('"1"')
      expect(call[1].headers.get('Idempotency-Key')).toBe('turn-key')
      expect(call[1].headers.get('X-CSRF-TOKEN')).toBe('token')
      expect(JSON.parse(call[1].body)).toEqual({ text: '  oi  ' })
    }
  })

  it('rejeita revisão de sessão zero antes da requisição', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(() => prepareRuntimeTurn(sessionId, 0, 'oi', 'key')).toThrow('Revisão da sessão inválida')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([409, 412])('propaga conflito %i sem repetir nem atualizar revisão', async status => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockResolvedValueOnce(json({ code: 'CONFLICT' }, status, { 'Content-Type': 'application/problem+json', ETag: '"2"' }))
    vi.stubGlobal('fetch', fetchMock)
    const promise = prepareRuntimeTurn('s', 1, 'oi', 'turn-key')()
    await expect(promise).rejects.toBeInstanceOf(ApiError)
    await expect(promise).rejects.toMatchObject({ status, etag: '"2"', problem: { code: 'CONFLICT' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][1].headers.get('If-Match')).toBe('"1"')
  })

  it('consulta histórico tipado e estado corrente sem CSRF', async () => {
    const outcome = { revision: 2, state: 'DIAGNOSTIC', sessionStatus: 'OPEN', outputs: [], visited: ['n2'], diagnostics: [{ code: 'UNSUPPORTED', elementId: null }] }
    const body = detail({ ...outcome, history: [...detail().history, { ...outcome, text: 'oi' }], historyTruncated: false })
    const fetchMock = vi.fn().mockResolvedValueOnce(runtimeResponse(body))
    vi.stubGlobal('fetch', fetchMock)
    const result = await getRuntimeSession(sessionId)
    expect(result.data).toEqual(body)
    expect(result.etag).toBe('"2"')
    expect(result.data.history[0].text).toBeNull()
    expect(result.data.history[1].diagnostics[0].elementId).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/runtime-sessions/${sessionId}`)
    expect(fetchMock.mock.calls[0][1].headers.get('X-CSRF-TOKEN')).toBeNull()
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include')
  })

  it('preserva indicação de histórico truncado com os dez eventos mais recentes', async () => {
    const history = Array.from({ length: 10 }, (_, index) => ({ revision: index + 2, text: `turno ${index + 1}`, state: 'WAITING', sessionStatus: 'OPEN', outputs: [], visited: [], diagnostics: [] }))
    const body = detail({ revision: 11, outputs: [], visited: [], history, historyTruncated: true })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(runtimeResponse(body)))
    const result = await getRuntimeSession(sessionId)
    expect(result.data.history.map(item => item.revision)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(result.data.historyTruncated).toBe(true)
  })

  it('lista sessões com status independente do estado do motor e metadados paginados', async () => {
    const items = [
      { id: sessionId, projectId, flowId, versionId, versionRevision: 3, revision: 3, state: 'WAITING', sessionStatus: 'CLOSED', openedAt: '2026-01-01T10:00:00Z' },
      { id: 'c0a80101-0000-4000-8000-000000000005', projectId, flowId, versionId, versionRevision: 3, revision: 2, state: 'FINISHED', sessionStatus: 'OPEN', openedAt: '2026-01-02T10:00:00Z' },
    ]
    const body = { items, page: 0, size: 2, totalElements: 2, totalPages: 1 }
    const fetchMock = vi.fn().mockResolvedValueOnce(json(body, 200, { 'Cache-Control': 'no-store' }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await listRuntimeSessions(projectId, 0, 2)
    expect(result.data).toEqual(body)
    expect(result.etag).toBeNull()
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/projects/${projectId}/runtime-sessions?page=0&size=2`)
    expect(fetchMock.mock.calls[0][1].headers.get('X-CSRF-TOKEN')).toBeNull()
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include')
  })

  it('consulta eventos paginados incluindo fechamento e página além do final', async () => {
    const close = { revision: 3, text: null, state: 'WAITING', sessionStatus: 'CLOSED', outputs: [], visited: [], diagnostics: [] }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ items: [close], page: 1, size: 2, totalElements: 3, totalPages: 2 }))
      .mockResolvedValueOnce(json({ items: [], page: 2, size: 2, totalElements: 3, totalPages: 2 }))
      .mockResolvedValueOnce(json({ items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await listRuntimeEvents(sessionId, 1, 2)
    expect(result.data.items).toEqual([close])
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/runtime-sessions/${sessionId}/events?page=1&size=2`)
    expect((await listRuntimeEvents(sessionId, 2, 2)).data.items).toEqual([])
    expect((await listRuntimeSessions(projectId)).data.totalPages).toBe(0)
  })

  it('mantém chave e revisão no replay explícito de fechamento sem corpo', async () => {
    const closed = session({ revision: 4, state: 'WAITING', sessionStatus: 'CLOSED', outputs: [], visited: [], diagnostics: [] })
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockRejectedValueOnce(new TypeError('rede')).mockResolvedValueOnce(runtimeResponse(closed))
    vi.stubGlobal('fetch', fetchMock)
    const intent = prepareRuntimeClose(sessionId, 3, 'close-key')
    await expect(intent()).rejects.toThrow('rede')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const result = await intent()
    expect(result).toMatchObject({ status: 200, etag: '"4"', data: closed })
    for (const [url, init] of fetchMock.mock.calls.slice(1)) {
      expect(url).toBe(`/api/v1/runtime-sessions/${sessionId}/close`)
      expect(init.method).toBe('POST')
      expect(init.body).toBeUndefined()
      expect(init.headers.get('Content-Type')).toBeNull()
      expect(init.headers.get('X-CSRF-TOKEN')).toBe('token')
      expect(init.headers.get('If-Match')).toBe('"3"')
      expect(init.headers.get('Idempotency-Key')).toBe('close-key')
      expect(init.credentials).toBe('include')
    }
  })

  it('aceita replay original OPEN após fechamento sem confundir estados', async () => {
    const closedEvent = { revision: 3, text: null, state: 'WAITING', sessionStatus: 'CLOSED', outputs: [], visited: [], diagnostics: [] }
    const turnEvent = { revision: 2, text: 'oi', state: 'WAITING', sessionStatus: 'OPEN', outputs: [], visited: [], diagnostics: [] }
    const body = detail({ ...closedEvent, history: [...detail().history, turnEvent, closedEvent] })
    const fetchMock = vi.fn().mockResolvedValueOnce(runtimeResponse(body)).mockResolvedValueOnce(csrf()).mockResolvedValueOnce(runtimeResponse(session({ revision: 2, state: 'WAITING', sessionStatus: 'OPEN', outputs: [], visited: [], diagnostics: [] })))
    vi.stubGlobal('fetch', fetchMock)
    const current = await getRuntimeSession(sessionId)
    expect(current.data).toMatchObject({ revision: 3, state: 'WAITING', sessionStatus: 'CLOSED' })
    const replay = await prepareRuntimeTurn(sessionId, 1, 'oi', 'turn-key')()
    expect(replay.data).toMatchObject({ revision: 2, state: 'WAITING', sessionStatus: 'OPEN' })
  })

  it.each([[409, 'IDEMPOTENCY_CONFLICT'], [412, 'RUNTIME_REVISION_MISMATCH'], [409, 'RUNTIME_SESSION_CLOSED']] as const)('propaga erro %i %s do fechamento sem retry automático', async (status, code) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockResolvedValueOnce(json({ code }, status, { 'Content-Type': 'application/problem+json', ETag: '"4"' }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(prepareRuntimeClose(sessionId, 3, 'shared-key')()).rejects.toMatchObject({ status, etag: '"4"', problem: { code } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][1].headers.get('If-Match')).toBe('"3"')
  })

  it('propaga conflito de chave de fechamento reutilizada em turno', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockResolvedValueOnce(json({ code: 'IDEMPOTENCY_CONFLICT' }, 409, { 'Content-Type': 'application/problem+json' }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(prepareRuntimeTurn(sessionId, 3, 'oi', 'shared-key')()).rejects.toMatchObject({ status: 409, problem: { code: 'IDEMPOTENCY_CONFLICT' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rejeita parâmetros e respostas incoerentes de paginação e fechamento', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ items: [], page: 1, size: 20, totalElements: 0, totalPages: 0 }))
      .mockResolvedValueOnce(json({ items: [], page: 0, size: 20, totalElements: 1, totalPages: 0 }))
      .mockResolvedValueOnce(json({ items: [{ ...detail().history[0], revision: 2 }], page: 0, size: 1, totalElements: 1, totalPages: 1 }))
      .mockResolvedValueOnce(json({ items: [{ ...detail().history[0], sessionStatus: 'CLOSED' }], page: 0, size: 1, totalElements: 1, totalPages: 1 }))
      .mockResolvedValueOnce(csrf())
      .mockResolvedValueOnce(runtimeResponse(session({ revision: 2, sessionStatus: 'CLOSED', outputs: [{ nodeId: 'n1', text: 'duplicado' }], visited: [], diagnostics: [] })))
      .mockResolvedValueOnce(runtimeResponse(session({ revision: 2, sessionStatus: 'OPEN', outputs: [], visited: [], diagnostics: [] })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(listRuntimeSessions(projectId, -1)).rejects.toThrow('Paginação')
    await expect(listRuntimeEvents(sessionId, 0, 101)).rejects.toThrow('Paginação')
    expect(() => prepareRuntimeClose(sessionId, 0, 'key')).toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(listRuntimeSessions(projectId)).rejects.toThrow('Página')
    await expect(listRuntimeSessions(projectId)).rejects.toThrow('Página')
    await expect(listRuntimeEvents(sessionId, 0, 1)).rejects.toThrow('Página')
    await expect(listRuntimeEvents(sessionId, 0, 1)).rejects.toThrow('Página')
    await expect(prepareRuntimeClose(sessionId, 1, 'key')()).rejects.toThrow('inválida')
    await expect(prepareRuntimeClose(sessionId, 1, 'key')()).rejects.toThrow('incompatível com o fechamento')
  })

  it('aceita chave de 100 unidades e texto de 10000 unidades sem alterar maiúsculas', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf()).mockResolvedValueOnce(runtimeResponse(session({ revision: 2 })))
    vi.stubGlobal('fetch', fetchMock)
    const key = 'Ab'.repeat(50)
    await prepareRuntimeTurn(sessionId, 1, '😀'.repeat(5000), key)()
    expect(fetchMock.mock.calls[1][1].headers.get('Idempotency-Key')).toBe(key)
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).text.length).toBe(10000)
  })

  it('recusa histórico, diagnósticos ou ETag incompatíveis', async () => {
    const invalidHistory = detail({ history: [{ ...detail().history[0], revision: 2 }, detail().history[0]] })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(runtimeResponse(invalidHistory))
      .mockResolvedValueOnce(runtimeResponse(detail({ diagnostics: [{ code: 'X' }] })))
      .mockResolvedValueOnce(runtimeResponse(detail({ visited: [123] })))
      .mockResolvedValueOnce(json(detail(), 200, { ETag: '"2"' }))
      .mockResolvedValueOnce(json(detail()))
    vi.stubGlobal('fetch', fetchMock)
    for (let i = 0; i < 5; i++) await expect(getRuntimeSession(sessionId)).rejects.toThrow('Resposta da sessão de runtime inválida')
  })

  it('recusa status ausente ou incompatível com o último evento', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(runtimeResponse(detail({ sessionStatus: 'CLOSED' })))
      .mockResolvedValueOnce(runtimeResponse(detail({ history: [{ ...detail().history[0], sessionStatus: 'CLOSED' }] })))
      .mockResolvedValueOnce(json({ items: [{ id: sessionId, projectId, flowId, versionId, versionRevision: 3, revision: 1, state: 'WAITING', sessionStatus: 'CLOSED', openedAt: '2026-01-01T10:00:00Z' }], page: 0, size: 20, totalElements: 1, totalPages: 1 }))
      .mockResolvedValueOnce(json({ items: [{ id: sessionId, projectId, flowId, versionId, versionRevision: 3, revision: 1, state: 'WAITING' }], page: 0, size: 20, totalElements: 1, totalPages: 1 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(getRuntimeSession(sessionId)).rejects.toThrow('inválida')
    await expect(getRuntimeSession(sessionId)).rejects.toThrow('inválida')
    await expect(listRuntimeSessions(projectId)).rejects.toThrow('inválida')
    await expect(listRuntimeSessions(projectId)).rejects.toThrow('inválida')
  })

  it('recusa resposta que não corresponde à intenção ou à sessão consultada', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf())
      .mockResolvedValueOnce(runtimeResponse(session({ versionRevision: 4 }), 201))
      .mockResolvedValueOnce(runtimeResponse(session({ revision: 3 })))
      .mockResolvedValueOnce(runtimeResponse(detail({ id: flowId })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(prepareRuntimeSession(openInput(), 'key')()).rejects.toThrow('incompatível com a abertura')
    await expect(prepareRuntimeTurn(sessionId, 1, 'oi', 'key')()).rejects.toThrow('incompatível com o turno')
    await expect(getRuntimeSession(sessionId)).rejects.toThrow('incompatível com a consulta')
  })

  it('expõe apenas diagnósticos 422 válidos sem substituir o ApiError', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(csrf())
      .mockResolvedValueOnce(json({ type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'Canvas inválido', code: 'RUNTIME_CANVAS_INVALID', diagnostics: [{ code: 'INVALID_START', elementId: null }, { code: 'INVALID_NODE', elementId: 'n1' }] }, 422, { 'Content-Type': 'application/problem+json', ETag: '"3"' }))
    vi.stubGlobal('fetch', fetchMock)
    let caught: unknown
    try { await prepareRuntimeSession(openInput(), 'key')() } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 422, etag: '"3"', problem: { code: 'RUNTIME_CANVAS_INVALID' } })
    expect(runtimeErrorDiagnostics(caught)).toEqual([{ code: 'INVALID_START', elementId: null }, { code: 'INVALID_NODE', elementId: 'n1' }])
    expect(runtimeErrorDiagnostics(new ApiError(422, { code: 'NO_DIAGNOSTICS' }))).toBeNull()
    expect(runtimeErrorDiagnostics(new ApiError(422, { diagnostics: [{ code: 4, elementId: null }] } as never))).toBeNull()
    expect(runtimeErrorDiagnostics(new ApiError(409, { diagnostics: [{ code: 'X', elementId: null }] } as never))).toBeNull()
  })

  it('não aceita respostas incompatíveis nem ProblemDetail em sucesso aparente', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(session({ revision: '1' })))
      .mockResolvedValueOnce(json({ code: 'PENDING' }, 202, { 'Content-Type': 'application/problem+json' }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(getRuntimeSession('s')).rejects.toThrow('Resposta da sessão de runtime inválida')
    await expect(getRuntimeSession('s')).rejects.toMatchObject({ status: 202, problem: { code: 'PENDING' } })
  })
})
