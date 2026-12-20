import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { clearCsrf, setUnauthorizedHandler } from '../../shared/api/client'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function start(role = 'EDITOR') {
  let saved = { systemPrompt: '', nluMinConfidence: 0.80, defaultTemperature: 0.40, defaultMaxTokens: 1024 }
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me')) return json({ id: 'u', name: 'Pessoa', email: 'u@test.com', admin: false, active: true })
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'fixture' })
    if (url.endsWith('/projects/p')) return json({ id: 'p', portfolioId: 'a', name: 'Projeto A', archived: false })
    if (url.endsWith('/portfolios/a')) return json({ id: 'a', name: 'Portfólio A', archived: false })
    if (url.includes('/portfolios/a/members?')) return json({ content: [{ userId: 'u', role }], totalPages: 1 })
    if (url.endsWith('/projects/p/ai-settings')) {
      if (init?.method === 'PUT') {
        saved = JSON.parse(String(init.body))
      }
      return json(saved)
    }
    throw new Error(`Rota inesperada: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  window.history.pushState({}, '', '/projects/p/ai-settings')
  render(<App />)
  return { fetchMock }
}

afterEach(() => { cleanup(); clearCsrf(); setUnauthorizedHandler(null); vi.unstubAllGlobals() })

it('carrega, edita e salva configurações globais de IA e NLU do projeto', async () => {
  const { fetchMock } = start('EDITOR')
  const user = userEvent.setup()
  await screen.findByRole('heading', { name: 'System prompt e tom de voz global' })
  await user.click(screen.getByRole('button', { name: 'Cobrança objetiva' }))
  fireEvent.change(screen.getByLabelText('Confiança mínima da NLU'), { target: { value: '0.70' } })
  fireEvent.change(screen.getByLabelText('Temperatura padrão das respostas'), { target: { value: '0.25' } })
  await user.clear(screen.getByLabelText('Limite de tokens padrão'))
  await user.type(screen.getByLabelText('Limite de tokens padrão'), '512')
  await user.click(screen.getByRole('button', { name: 'Salvar configurações' }))
  expect(await screen.findByText('Configurações de IA e NLU salvas com sucesso.')).toBeInTheDocument()
  const putCall = fetchMock.mock.calls.find(call => call[0].endsWith('/projects/p/ai-settings') && call[1]?.method === 'PUT')
  expect(putCall).toBeDefined()
  expect(JSON.parse(String(putCall![1]?.body))).toMatchObject({
    nluMinConfidence: 0.70,
    defaultTemperature: 0.25,
    defaultMaxTokens: 512,
  })
})

it('mantém configurações somente leitura para visualizador', async () => {
  start('VIEWER')
  expect(await screen.findByText(/Visualização somente leitura/)).toBeInTheDocument()
  expect(screen.getByLabelText('Instruções globais do assistente')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Salvar configurações' })).not.toBeInTheDocument()
})
