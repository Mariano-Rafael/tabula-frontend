import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { clearCsrf, setUnauthorizedHandler } from '../../shared/api/client'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => { cleanup(); clearCsrf(); setUnauthorizedHandler(null); vi.unstubAllGlobals() })

it('cadastra artigo na base de conhecimento e simula busca RAG', async () => {
  const docs: Array<{ id: string; projectId: string; title: string; category: string; content: string; enabled: boolean; updatedAt: string }> = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me')) return json({ id: 'u', name: 'Pessoa', email: 'u@test.com', admin: false, active: true })
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'fixture' })
    if (url.endsWith('/projects/p')) return json({ id: 'p', portfolioId: 'a', name: 'Projeto A', archived: false })
    if (url.endsWith('/portfolios/a')) return json({ id: 'a', name: 'Portfólio A', archived: false })
    if (url.includes('/portfolios/a/members?')) return json({ content: [{ userId: 'u', role: 'EDITOR' }], totalPages: 1 })
    if (url.endsWith('/projects/p/knowledge')) {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        const created = { id: 'd1', projectId: 'p', ...body, updatedAt: '2026-12-20T22:00:00Z' }
        docs.push(created)
        return json(created, 201)
      }
      return json(docs)
    }
    if (url.endsWith('/projects/p/knowledge/search') && init?.method === 'POST') {
      return json({
        snippets: [{
          documentId: 'd1',
          title: 'Política de Parcelamento',
          category: 'Cobrança',
          excerpt: 'Parcelamento em até 12x com entrada de 15%.',
          score: 0.91,
        }],
      })
    }
    throw new Error(`Rota inesperada: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  window.history.pushState({}, '', '/projects/p/knowledge')
  render(<App />)
  const user = userEvent.setup()

  await screen.findByRole('heading', { name: 'Novo documento' })
  await user.type(screen.getByLabelText('Título do documento'), 'Política de Parcelamento')
  await user.type(screen.getByLabelText('Categoria'), 'Cobrança')
  await user.type(screen.getByLabelText('Conteúdo do documento'), 'Parcelamento em até 12x com entrada de 15%.')
  await user.click(screen.getByRole('button', { name: 'Adicionar documento' }))

  expect(await screen.findByText('Documento adicionado à base de conhecimento.')).toBeInTheDocument()
  expect(screen.getByText('Política de Parcelamento')).toBeInTheDocument()

  const tester = screen.getByRole('region', { name: 'Testador da base de conhecimento' })
  await user.type(within(tester).getByLabelText('Simular consulta na base'), 'em quantas vezes posso parcelar?')
  await user.click(within(tester).getByRole('button', { name: 'Testar busca' }))
  expect(await within(tester).findByText('91% relevância')).toBeInTheDocument()
})
