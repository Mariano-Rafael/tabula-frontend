import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { clearCsrf } from '../../shared/api/client'
import { RuntimeChat } from './RuntimeChat'

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}
const canvas = { schemaVersion: 1 as const, nodes: [{ id: 'start', type: 'question', position: { x: 0, y: 0 }, data: { label: 'Início', text: 'Olá', isStart: true, waitForUserInput: true } }], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
function session(revision: number, outputs: { nodeId: string; text: string }[], state: 'WAITING' | 'FINISHED' | 'DIAGNOSTIC' = 'WAITING', sessionStatus: 'OPEN' | 'CLOSED' = 'OPEN') {
  return { id: 'session-1', projectId: 'p', flowId: 'f', versionId: 'v', versionRevision: 4, revision, state, sessionStatus, outputs, visited: outputs.map(output => output.nodeId), diagnostics: [] }
}
afterEach(() => { cleanup(); clearCsrf(); vi.unstubAllGlobals() })

it('abre runtime com canvas e versão salva e envia turnos com ETag e idempotência', async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'csrf' })
    if (url.endsWith('/runtime-sessions')) return json(session(1, [{ nodeId: 'start', text: 'Olá' }]), 201, { ETag: '"1"' })
    if (url.endsWith('/turns')) return json(session(2, [{ nodeId: 'next', text: 'Resposta do backend' }]), 200, { ETag: '"2"' })
    if (url.endsWith('/close')) return json(session(3, [] , 'WAITING', 'CLOSED'), 200, { ETag: '"3"' })
    throw new Error(`Rota inesperada: ${url} ${init?.method}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<MemoryRouter><RuntimeChat projectId="p" flowId="f" versionId="v" versionRevision={4} canvas={canvas} ready onPendingChange={vi.fn()} /></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: 'Testar versão salva no runtime' }))
  expect(await screen.findByText('Olá')).toBeInTheDocument()
  expect(screen.getByText(/NLP ainda não conectado/)).toBeInTheDocument()
  const openCall = fetchMock.mock.calls.find(([url]) => url.endsWith('/runtime-sessions'))!
  expect(JSON.parse(String(openCall[1]?.body))).toMatchObject({ flowId: 'f', versionId: 'v', revision: 4, canvas })
  expect(new Headers(openCall[1]?.headers).get('Idempotency-Key')).toBeTruthy()
  await user.type(screen.getByRole('textbox', { name: 'Mensagem para testar o runtime' }), 'Teste de texto')
  await user.click(screen.getByRole('button', { name: 'Enviar' }))
  expect(await screen.findByText('Resposta do backend')).toBeInTheDocument()
  const turnCall = fetchMock.mock.calls.find(([url]) => url.endsWith('/turns'))!
  expect(JSON.parse(String(turnCall[1]?.body))).toEqual({ text: 'Teste de texto' })
  expect(new Headers(turnCall[1]?.headers).get('If-Match')).toBe('"1"')
  expect(new Headers(turnCall[1]?.headers).get('Idempotency-Key')).toBeTruthy()
  expect(fetchMock.mock.calls.some(([url]) => url.includes('/local-test-conversations'))).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Encerrar' }))
  await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/close'))).toBe(true))
})

it('não inicia sem uma versão salva pronta', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><RuntimeChat projectId="p" flowId="f" versionId={null} versionRevision={null} canvas={null} ready={false} onPendingChange={vi.fn()} /></MemoryRouter>)
  expect(screen.getByRole('button', { name: 'Testar versão salva no runtime' })).toBeDisabled()
  expect(fetchMock).not.toHaveBeenCalled()
})
