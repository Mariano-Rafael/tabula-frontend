import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { clearCsrf, setUnauthorizedHandler } from '../../shared/api/client'

function json(body: unknown, status = 200, headers: Record<string, string> = {}) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } }) }
function fixture(role = 'EDITOR') {
  let revision = 0
  let library = { intents: [] as { name: string; examples: string[] }[], entities: [] as { name: string; values: { value: string; synonyms: string[] }[] }[] }
  let conflict = false
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me')) return json({ id: 'u', name: 'Pessoa', email: 'u@test.com', admin: false, active: true })
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'fixture' })
    if (url.endsWith('/projects/p')) return json({ id: 'p', portfolioId: 'a', name: 'Projeto A', archived: false })
    if (url.endsWith('/portfolios/a')) return json({ id: 'a', name: 'Portfólio A', archived: false })
    if (url.includes('/portfolios/a/members?')) return json({ content: [{ userId: 'u', role }], totalPages: 1 })
    if (url.endsWith('/projects/p/nlu-library')) {
      if (init?.method === 'PUT') {
        if (conflict) return json({ code: 'NLU_LIBRARY_CONFLICT' }, 412, { 'Content-Type': 'application/problem+json' })
        expect(new Headers(init.headers).get('If-Match')).toBe(`"nlu-${revision}"`)
        library = JSON.parse(String(init.body)); revision++
      }
      return json(library, 200, { ETag: `"nlu-${revision}"` })
    }
    throw new Error(`Rota inesperada: ${url}`)
  })
  return { fetchMock, setConflict: (value: boolean) => { conflict = value } }
}
function start(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  window.history.pushState({}, '', '/projects/p/nlu')
  render(<App />)
}
afterEach(() => { cleanup(); clearCsrf(); setUnauthorizedHandler(null); vi.unstubAllGlobals() })

it('cadastra intenção e entidade com exemplos usando a revisão salva', async () => {
  const { fetchMock } = fixture()
  const user = userEvent.setup()
  start(fetchMock)
  await screen.findByRole('heading', { name: 'Adicionar intenção' })
  await user.type(screen.getByLabelText('Nome'), 'segunda_via')
  await user.type(screen.getByLabelText('Frases de exemplo'), 'Quero outro boleto{Enter}Preciso da fatura')
  await user.click(screen.getByRole('button', { name: /^Adicionar$/ }))
  expect(await screen.findByText('#segunda_via')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Entidades/ }))
  await user.type(screen.getByLabelText('Nome'), 'cidade')
  await user.type(screen.getByLabelText('Valor 1', { exact: true }), 'São Paulo')
  await user.type(screen.getByLabelText('Sinônimos do valor 1'), 'SP{Enter}Sampa')
  await user.click(screen.getByRole('button', { name: /^Adicionar$/ }))
  expect(await screen.findByText('@cidade')).toBeInTheDocument()
  const writes = fetchMock.mock.calls.filter(call => call[1]?.method === 'PUT')
  expect(writes).toHaveLength(2)
  expect(JSON.parse(String(writes[1][1]?.body))).toEqual({ intents: [{ name: 'segunda_via', examples: ['Quero outro boleto', 'Preciso da fatura'] }], entities: [{ name: 'cidade', values: [{ value: 'São Paulo', synonyms: ['SP', 'Sampa'] }] }] })
})

it('valida o JSON, mostra prévia e só adiciona após confirmação', async () => {
  const { fetchMock } = fixture()
  const user = userEvent.setup()
  start(fetchMock)
  await screen.findByRole('heading', { name: 'Adicionar intenção' })
  const file = new File(['{}'], 'dados.json', { type: 'application/json' })
  Object.defineProperty(file, 'text', { value: async () => JSON.stringify({ intents: [{ name: 'saudacao', examples: ['Olá'] }] }) })
  await user.upload(screen.getByLabelText('Importar JSON'), file)
  const preview = await screen.findByRole('region', { name: 'Prévia da importação' })
  expect(within(preview).getByText(/1 intenções e 0 entidades/)).toBeInTheDocument()
  expect(fetchMock.mock.calls.filter(call => call[1]?.method === 'PUT')).toHaveLength(0)
  await user.click(within(preview).getByRole('button', { name: 'Confirmar importação' }))
  expect(await screen.findByText('#saudacao')).toBeInTheDocument()
  expect(fetchMock.mock.calls.filter(call => call[1]?.method === 'PUT')).toHaveLength(1)
})

it('rejeita importação com nome duplicado sem modificar a biblioteca', async () => {
  const { fetchMock } = fixture()
  const user = userEvent.setup()
  start(fetchMock)
  await screen.findByRole('heading', { name: 'Adicionar intenção' })
  await user.type(screen.getByLabelText('Nome'), 'ajuda')
  await user.click(screen.getByRole('button', { name: /^Adicionar$/ }))
  await screen.findByText('#ajuda')
  const file = new File(['{}'], 'duplicado.json', { type: 'application/json' })
  Object.defineProperty(file, 'text', { value: async () => JSON.stringify({ intents: [{ name: 'AJUDA', examples: ['Me ajude'] }] }) })
  await user.upload(screen.getByLabelText('Importar JSON'), file)
  expect(await screen.findByRole('alert')).toHaveTextContent('Nomes duplicados')
  expect(screen.queryByRole('region', { name: 'Prévia da importação' })).not.toBeInTheDocument()
  expect(fetchMock.mock.calls.filter(call => call[1]?.method === 'PUT')).toHaveLength(1)
})

it('mantém os campos em conflito e não repete com revisão nova', async () => {
  const f = fixture(); f.setConflict(true)
  const user = userEvent.setup()
  start(f.fetchMock)
  await screen.findByRole('heading', { name: 'Adicionar intenção' })
  await user.type(screen.getByLabelText('Nome'), 'ajuda')
  await user.click(screen.getByRole('button', { name: /^Adicionar$/ }))
  expect(await screen.findByRole('alert')).toHaveTextContent('alterada por outra pessoa')
  expect(screen.getByLabelText('Nome')).toHaveValue('ajuda')
  expect(screen.getByRole('button', { name: /^Adicionar$/ })).toBeDisabled()
  expect(f.fetchMock.mock.calls.filter(call => call[1]?.method === 'PUT')).toHaveLength(1)
  f.setConflict(false)
  await user.click(screen.getByRole('button', { name: 'Recarregar biblioteca' }))
  await waitFor(() => expect(screen.getByLabelText('Nome')).toHaveValue('ajuda'))
})

it('exibe biblioteca somente leitura para quem não tem permissão', async () => {
  const { fetchMock } = fixture('VIEWER')
  start(fetchMock)
  expect(await screen.findByText(/Visualização somente leitura/)).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Adicionar intenção' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Importar JSON')).not.toBeInTheDocument()
})

it('testa uma frase na NLU e exibe top intenções, entidades e badge de IA híbrida', async () => {
  const { fetchMock } = fixture()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me')) return json({ id: 'u', name: 'Pessoa', email: 'u@test.com', admin: false, active: true })
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'fixture' })
    if (url.endsWith('/projects/p')) return json({ id: 'p', portfolioId: 'a', name: 'Projeto A', archived: false })
    if (url.endsWith('/portfolios/a')) return json({ id: 'a', name: 'Portfólio A', archived: false })
    if (url.includes('/portfolios/a/members?')) return json({ content: [{ userId: 'u', role: 'EDITOR' }], totalPages: 1 })
    if (url.endsWith('/projects/p/nlu-library')) return json({ intents: [], entities: [] }, 200, { ETag: '"nlu-1"' })
    if (url.endsWith('/projects/p/nlu-library/test') && init?.method === 'POST') {
      expect(JSON.parse(String(init.body))).toEqual({ text: 'quero boleto de SP' })
      return json({
        intent: 'segunda_via',
        confidence: 0.92,
        candidates: [
          { intent: 'segunda_via', score: 0.92 },
          { intent: 'negociar_divida', score: 0.41 },
        ],
        matchedEntities: [{ entity: 'cidade', value: 'São Paulo', matchedText: 'SP' }],
        provider: 'onnx+llm',
        hybridLlmUsed: true,
        libraryRevision: 1,
      })
    }
    throw new Error(`Rota inesperada: ${url}`)
  })
  const user = userEvent.setup()
  start(fetchMock)
  const tester = await screen.findByRole('region', { name: 'Testador rápido de NLU' })
  await user.type(within(tester).getByLabelText('Testar frase'), 'quero boleto de SP')
  await user.click(within(tester).getByRole('button', { name: 'Testar frase' }))
  expect(await within(tester).findByText('#segunda_via · 92%')).toBeInTheDocument()
  expect(within(tester).getByText('✦ IA híbrida')).toBeInTheDocument()
  expect(within(tester).getByText('#negociar_divida')).toBeInTheDocument()
  expect(within(tester).getByText('41%')).toBeInTheDocument()
  expect(within(tester).getByText('São Paulo')).toBeInTheDocument()
})
