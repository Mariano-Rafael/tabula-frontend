import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { clearCsrf } from '../../shared/api/client'
import { LocalChat } from './LocalChat'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => { cleanup(); clearCsrf(); vi.unstubAllGlobals() })

it('persists the local simulation and retries the same message after an error', async () => {
  let fail = true
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'test' })
    if (url.endsWith('/flows/f')) return json({ projectId: 'p' })
    if (url.endsWith('/local-test-conversations')) return json({})
    if (url.endsWith('/messages')) {
      if (fail) { fail = false; return json({}, 503) }
      return new Response(null, { status: 204 })
    }
    if (url.endsWith('/close')) return json({})
    throw new Error(`Unexpected request: ${url} ${init?.method}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<MemoryRouter><LocalChat flowId="f" versionId="v" versionRevision={2} canvasDirty ready nodes={[{ id: 'n', type: 'text', data: { text: 'Olá' } }]} edges={[]} onPersistencePending={vi.fn()} /></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: 'Testar fluxo no chat' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
  const initial = fetchMock.mock.calls.filter(call => call[0].endsWith('/messages'))
  expect(initial).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  const sent = fetchMock.mock.calls.filter(call => call[0].endsWith('/messages'))
  expect(sent).toHaveLength(2)
  expect(sent[1][1]?.body).toBe(sent[0][1]?.body)
  const creation = fetchMock.mock.calls.find(call => call[0].endsWith('/local-test-conversations'))!
  expect(JSON.parse(String(creation[1]?.body))).toMatchObject({ flowId: 'f', versionId: 'v', versionRevision: 2, canvasDirty: true })
  await user.click(screen.getByRole('button', { name: 'Encerrar' }))
  await waitFor(() => expect(fetchMock.mock.calls.some(call => call[0].endsWith('/close'))).toBe(true))
})

it('saves user messages and simulated responses in order', async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'test' })
    if (url.endsWith('/flows/f')) return json({ projectId: 'p' })
    if (url.endsWith('/local-test-conversations')) return json({})
    if (url.endsWith('/messages')) return new Response(null, { status: 204 })
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const user = userEvent.setup()
  render(<MemoryRouter><LocalChat flowId="f" versionId={null} versionRevision={null} canvasDirty={false} ready nodes={[{ id: 'n', type: 'text', data: { text: 'Olá' } }]} edges={[]} onPersistencePending={vi.fn()} /></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: 'Testar fluxo no chat' }))
  await waitFor(() => expect(fetchMock.mock.calls.filter(call => call[0].endsWith('/messages'))).toHaveLength(1))
  const input = screen.getByRole('textbox', { name: 'Mensagem para testar o fluxo' })
  await user.type(input, 'Teste')
  await user.click(screen.getByRole('button', { name: 'Enviar' }))
  await waitFor(() => expect(fetchMock.mock.calls.filter(call => call[0].endsWith('/messages'))).toHaveLength(3))
  const calls = fetchMock.mock.calls.filter(call => call[0].endsWith('/messages')) as unknown as [string, RequestInit][]
  const bodies = calls.map(call => JSON.parse(String(call[1].body)))
  expect(bodies.map(body => [body.sequence, body.role, body.text])).toEqual([[1, 'bot', 'Olá'], [2, 'user', 'Teste'], [3, 'bot', 'Não encontrei uma resposta para isso.']])
})
