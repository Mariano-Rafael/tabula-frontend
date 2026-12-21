import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { clearCsrf, setUnauthorizedHandler } from '../../shared/api/client'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => { cleanup(); clearCsrf(); setUnauthorizedHandler(null); vi.unstubAllGlobals() })

it('publica um canal, exibe token + snippet do widget e lista o canal ativo', async () => {
  const channels: Array<Record<string, unknown>> = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/auth/me')) return json({ id: 'u', name: 'Pessoa', email: 'u@test.com', admin: false, active: true })
    if (url.endsWith('/auth/csrf')) return json({ headerName: 'X-CSRF-TOKEN', token: 'fixture' })
    if (url.endsWith('/projects/p')) return json({ id: 'p', portfolioId: 'a', name: 'Projeto A', archived: false })
    if (url.endsWith('/portfolios/a')) return json({ id: 'a', name: 'Portfólio A', archived: false })
    if (url.includes('/portfolios/a/members?')) return json({ content: [{ userId: 'u', role: 'EDITOR' }], totalPages: 1 })
    if (url.includes('/projects/p/flows')) return json({ content: [{ id: 'f1', projectId: 'p', name: 'Atendimento Web', type: 'LOCAL', archived: false, origin: 'LOCAL', currentVersionId: 'v1' }], totalPages: 1 })
    if (url.includes('/flows/f1/editor-versions')) return json({ content: [{ id: 'v1', name: 'v1 Produção', versionNumber: 1 }], totalPages: 1 })
    if (url.endsWith('/projects/p/channels')) {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        const ch = {
          id: 'ch1', projectId: 'p', flowId: body.flowId, versionId: body.versionId, name: body.name,
          tokenPrefix: 'tbl_live_abc1234...', allowedOrigins: body.allowedOrigins,
          widgetTitle: body.widgetTitle, widgetColor: body.widgetColor, active: true, createdAt: '2026-12-20T23:55:00Z', revokedAt: null,
        }
        channels.push(ch)
        return json({ channel: ch, token: 'tbl_live_abc1234567890secreto' }, 201)
      }
      return json(channels)
    }
    throw new Error(`Rota inesperada: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  window.history.pushState({}, '', '/projects/p/channels')
  render(<App />)
  const user = userEvent.setup()

  await screen.findByRole('heading', { name: 'Publicar canal' })
  await user.type(screen.getByLabelText('Nome do canal'), 'Site Institucional')
  await user.click(screen.getByRole('button', { name: 'Publicar canal' }))

  expect(await screen.findByText('tbl_live_abc1234567890secreto')).toBeInTheDocument()
  expect(screen.getByText(/widget\.js/)).toBeInTheDocument()
  expect(screen.getByText('Site Institucional')).toBeInTheDocument()
})
