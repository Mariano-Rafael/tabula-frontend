import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { clearCsrf, setUnauthorizedHandler } from '../../shared/api/client'

function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }) }
function page<T>(content: T[], page = 0, totalPages = 1) { return { content, page, size: 20, totalPages, totalElements: content.length } }
const conversation = (id: string, flowId: string, state: string) => ({ id, flowId, projectId: 'p', state, openedAt: '2026-01-01T12:00:00Z', closedAt: state === 'CLOSED' ? '2026-01-01T12:15:00Z' : null, canvasDirty: id === 'c3', source: 'BROWSER_SIMULATION' })
const runtimeSession = (id: string, flowId: string, state: 'WAITING' | 'FINISHED' | 'DIAGNOSTIC', sessionStatus: 'OPEN' | 'CLOSED' = 'OPEN') => ({ id, projectId: 'p', flowId, versionId: `version-${id}`, versionRevision: 4, revision: 1, state, sessionStatus, openedAt: '2026-01-01T13:30:59Z', closedAt: sessionStatus === 'CLOSED' ? '2026-01-01T14:00:00Z' : null })
function fixture() {
  return vi.fn(async (url: string) => {
    if (url.endsWith('/auth/me')) return json({ id: 'u', name: 'Pessoa', email: 'u@test.com', admin: false, active: true })
    if (url.includes('/portfolios?')) return json(page([{ id: 'a', name: 'Portfólio A', archived: false }, { id: 'b', name: 'Portfólio B', archived: true }]))
    if (url.includes('/portfolios/a/projects?')) return json(page([{ id: 'p', portfolioId: 'a', name: 'Projeto A', archived: false }]))
    if (url.includes('/portfolios/b/projects?')) return json(page([{ id: 'q', portfolioId: 'b', name: 'Projeto B', archived: true }]))
    if (url.includes('/projects/q/flows?')) return json(page([{ id: 'h', projectId: 'q', name: 'Fluxo C', type: 'LOCAL', archived: true }]))
    if (url.includes('/projects/q/local-test-conversations?')) return json(page([{ ...conversation('c4', 'h', 'CLOSED'), projectId: 'q' }]))
    if (url.includes('/projects/p/flows?')) return json(page([{ id: 'f', projectId: 'p', name: 'Fluxo A', type: 'LOCAL', archived: false }, { id: 'g', projectId: 'p', name: 'Fluxo B', type: 'LOCAL', archived: false }]))
    if (url.includes('/projects/p/runtime-sessions?')) return json({ items: [runtimeSession('r1', 'f', 'WAITING')], page: 0, size: 100, totalElements: 1, totalPages: 1 })
    if (url.includes('/projects/q/runtime-sessions?')) return json({ items: [], page: 0, size: 100, totalElements: 0, totalPages: 0 })
    if (url.includes('/runtime-sessions/r1/events?')) return json({ items: [
      { revision: 1, text: null, state: 'WAITING', sessionStatus: 'OPEN', outputs: [{ nodeId: 'start', text: 'Olá runtime' }], visited: ['start'], diagnostics: [] },
      { revision: 2, text: 'oi', state: 'WAITING', sessionStatus: 'OPEN', outputs: [{ nodeId: 'answer', text: 'Resposta runtime' }], visited: ['answer'], diagnostics: [] },
    ], page: 0, size: 100, totalElements: 2, totalPages: 1 })
    if (url.endsWith('/local-test-conversations/stats')) return json({ total: 3, active: 2, closed: 1 })
    if (url.includes('/projects/p/local-test-conversations?')) {
      if (url.includes('size=100')) return url.includes('page=0') ? json(page([conversation('c1', 'g', 'ACTIVE')], 0, 2)) : json(page([conversation('c2', 'f', 'CLOSED'), conversation('c3', 'f', 'ACTIVE')], 1, 2))
      return json(page([conversation('c1', 'g', 'ACTIVE'), conversation('c2', 'f', 'CLOSED')]))
    }
    if (url.endsWith('/local-test-conversations/c2/messages') || url.endsWith('/local-test-conversations/c3/messages')) return json([{ id: 'm1', sequence: 1, role: 'bot', text: 'Olá', options: [{ id: 'o', label: 'Sim' }] }, { id: 'm2', sequence: 2, role: 'user', text: 'Sim' }])
    throw new Error(`Rota inesperada: ${url}`)
  })
}
async function selectProject(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('option', { name: 'Portfólio A' })
  await user.selectOptions(screen.getByLabelText('Portfólio'), 'a')
  await screen.findByRole('option', { name: 'Projeto A' })
  await user.selectOptions(screen.getByLabelText('Projeto'), 'p')
}
async function selectFlow(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('option', { name: 'Fluxo A' })
  await user.selectOptions(screen.getByLabelText('Fluxo'), 'f')
}
afterEach(() => { cleanup(); clearCsrf(); setUnauthorizedHandler(null); vi.unstubAllGlobals() })

it('filtra todas as páginas pelo fluxo e mostra a transcrição salva', async () => {
  const fetchMock = fixture()
  vi.stubGlobal('fetch', fetchMock)
  window.history.pushState({}, '', '/atendimentos')
  const user = userEvent.setup()
  render(<App />)
  expect(await screen.findByRole('contentinfo')).toHaveTextContent('Todos os direitos reservados.')
  expect(await screen.findByRole('button', { name: /^Atendimento do navegador: Projeto B/ })).toBeInTheDocument()
  expect(screen.getByText('5 atendimentos')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Atendimento do runtime: Projeto A/ })).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Portfólio'), 'b')
  expect(await screen.findByText('1 atendimento')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Atendimento do navegador: Projeto A/ })).not.toBeInTheDocument()
  await selectProject(user)
  expect(await screen.findAllByRole('button', { name: /^Atendimento do navegador: Projeto A/ })).toHaveLength(3)
  expect(screen.queryByRole('button', { name: /^Atendimento do navegador: Projeto B/ })).not.toBeInTheDocument()
  await selectFlow(user)
  expect(screen.getAllByRole('button', { name: /^Atendimento do navegador: Projeto A/ })).toHaveLength(2)
  expect(screen.queryByText('Alterações não salvas')).not.toBeInTheDocument()
  const runtimeCard = screen.getByRole('button', { name: /^Atendimento do runtime: Projeto A/ })
  expect(within(runtimeCard).getByText('Abertura')).toBeInTheDocument()
  expect(within(runtimeCard).queryByText('Em andamento')).not.toBeInTheDocument()
  expect(within(runtimeCard).queryByText('Finalização')).not.toBeInTheDocument()
  expect(runtimeCard.querySelector('.atendimento-card-arrow')).not.toBeInTheDocument()
  expect(within(runtimeCard).queryByText('Aguardando entrada')).not.toBeInTheDocument()
  expect(within(runtimeCard).queryByText('Ativo')).not.toBeInTheDocument()
  expect(within(runtimeCard).queryByText('Encerrado')).not.toBeInTheDocument()
  expect(screen.getByText(new Date('2026-01-01T12:15:00Z').toLocaleString('pt-BR'))).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Atendimento do runtime: Projeto A/ }))
  const runtimeTranscript = await screen.findByRole('dialog', { name: 'Fluxo A' })
  expect(await within(runtimeTranscript).findByText('Olá runtime')).toBeInTheDocument()
  expect(await within(runtimeTranscript).findByText('Resposta runtime')).toBeInTheDocument()
  await user.click(within(runtimeTranscript).getByRole('button', { name: 'Fechar conversa' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  const browserCard = screen.getAllByRole('button', { name: /^Atendimento do navegador: Projeto A/ })[1]
  expect(screen.queryByText('Ver conversa')).not.toBeInTheDocument()
  await user.click(browserCard)
  const transcript = await screen.findByRole('dialog', { name: 'Fluxo A' })
  expect(await within(transcript).findByText('Olá')).toBeInTheDocument()
  expect(within(transcript).getByRole('list', { name: 'Opções apresentadas' })).toHaveTextContent('Sim')
  expect(within(transcript).getByRole('button', { name: 'Fechar conversa' })).toHaveFocus()
  fireEvent(transcript, new Event('cancel', { bubbles: false, cancelable: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(browserCard).toHaveFocus()
  expect(fetchMock.mock.calls.some(([url]) => url.includes('page=1&size=100'))).toBe(true)
})

it('filtra conversas do navegador e runtime pelo mesmo intervalo de data e hora', async () => {
  vi.stubGlobal('fetch', fixture())
  window.history.pushState({}, '', '/atendimentos')
  const user = userEvent.setup()
  render(<App />)
  await selectProject(user)
  const localDateTime = (iso: string) => {
    const date = new Date(iso)
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
    return date.toISOString().slice(0, 16)
  }
  fireEvent.change(screen.getByLabelText('De (data e hora)'), { target: { value: localDateTime('2026-01-01T13:30:00Z') } })
  fireEvent.change(screen.getByLabelText('Até (data e hora)'), { target: { value: localDateTime('2026-01-01T13:30:00Z') } })
  expect(await screen.findByText('1 atendimento')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Atendimento do runtime: Projeto A/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Atendimento do navegador: Projeto A/ })).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Até (data e hora)'), { target: { value: localDateTime('2026-01-01T12:00:00Z') } })
  expect(await screen.findByRole('alert')).toHaveTextContent('posterior à inicial')
})

it('mostra métricas globais do projeto e métricas completas do fluxo selecionado', async () => {
  vi.stubGlobal('fetch', fixture())
  window.history.pushState({}, '', '/dashboard')
  const user = userEvent.setup()
  render(<App />)
  expect(await screen.findByRole('contentinfo')).toHaveTextContent('Todos os direitos reservados.')
  const total = (await screen.findByText('Total de atendimentos')).closest<HTMLElement>('.dashboard-stat')!
  expect(within(total).getByText('5')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: '3 aguardando resposta, 2 encerrados' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: /Atendimentos iniciados por dia:/ })).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Atividade por projeto' })).getByText('Projeto B')).toBeInTheDocument()
  await selectProject(user)
  expect(await within((await screen.findByText('Total de atendimentos')).closest<HTMLElement>('.dashboard-stat')!).findByText('4')).toBeInTheDocument()
  await selectFlow(user)
  expect(await within((await screen.findByText('Total de atendimentos')).closest<HTMLElement>('.dashboard-stat')!).findByText('3')).toBeInTheDocument()
  expect(within(screen.getAllByText('Aguardando resposta')[0].closest<HTMLElement>('.dashboard-stat')!).getByText('2')).toBeInTheDocument()
  expect(within(screen.getAllByText('Encerradas')[0].closest<HTMLElement>('.dashboard-stat')!).getByText('1')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Portfólio'), '')
  expect(await within((await screen.findByText('Total de atendimentos')).closest<HTMLElement>('.dashboard-stat')!).findByText('5')).toBeInTheDocument()
  const localDateTime = (iso: string) => {
    const date = new Date(iso)
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
    return date.toISOString().slice(0, 16)
  }
  fireEvent.change(screen.getByLabelText('De (data e hora)'), { target: { value: localDateTime('2026-01-01T13:30:00Z') } })
  fireEvent.change(screen.getByLabelText('Até (data e hora)'), { target: { value: localDateTime('2026-01-01T13:30:00Z') } })
  expect(await within((await screen.findByText('Total de atendimentos')).closest<HTMLElement>('.dashboard-stat')!).findByText('1')).toBeInTheDocument()
  expect(screen.getByText('Runtime · Fluxo A')).toBeInTheDocument()
})

it('não exibe resultados parciais se um projeto falhar', async () => {
  const fallback = fixture()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/projects/q/local-test-conversations?')) return json({ detail: 'Indisponível' }, 503)
    return fallback(url)
  }))
  window.history.pushState({}, '', '/dashboard')
  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Nenhuma métrica parcial foi exibida')
  expect(screen.queryByText('Total de atendimentos')).not.toBeInTheDocument()
})
