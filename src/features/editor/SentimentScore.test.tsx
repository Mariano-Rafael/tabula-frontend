import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCsrf, setUnauthorizedHandler } from '../../shared/api/client'
import { SentimentScore } from './SentimentScore'

function json(body: unknown, status = 200, problem = false) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': problem ? 'application/problem+json' : 'application/json' } })
}

afterEach(() => {
  cleanup()
  clearCsrf()
  setUnauthorizedHandler(null)
  vi.unstubAllGlobals()
})

describe('sentimento no canvas (fixtures)', () => {
  it('analisa a frase, envia CSRF e exibe o resultado normalizado', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ headerName: 'X-CSRF-TOKEN', token: 'tok' }))
      .mockResolvedValueOnce(json({ sentiment: 'NEGATIVO', confidence: -0.8944 }))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<SentimentScore text="O atendimento demorou demais." />)
    await user.click(screen.getByRole('button', { name: 'Analisar sentimento' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Negativo · 89%')
    const scoreCall = fetchMock.mock.calls.find(call => call[0].endsWith('/score'))!
    expect(scoreCall[0]).toBe('/api/v1/score')
    expect(JSON.parse(String(scoreCall[1].body))).toEqual({ text: 'O atendimento demorou demais.' })
    expect(new Headers(scoreCall[1].headers).get('X-CSRF-TOKEN')).toBe('tok')
  })

  it('desabilita o botão quando a frase está vazia', () => {
    vi.stubGlobal('fetch', vi.fn())
    render(<SentimentScore text="   " />)
    expect(screen.getByRole('button', { name: 'Analisar sentimento' })).toBeDisabled()
  })

  it('exibe o erro estruturado da API', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ headerName: 'X-CSRF-TOKEN', token: 'tok' }))
      .mockResolvedValueOnce(json({ code: 'NLP_CREDENTIAL_MISSING' }, 503, true))
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<SentimentScore text="Olá" />)
    await user.click(screen.getByRole('button', { name: 'Analisar sentimento' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir a operação')
  })
})
