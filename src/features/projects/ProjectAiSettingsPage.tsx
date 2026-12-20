import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { errorMessage, request } from '../../shared/api/client'
import type { Page, Portfolio, Project } from '../../shared/api/types'
import { AppShell } from '../../shared/ui/AppShell'
import { Button } from '../../shared/ui/button'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { useCanEditPortfolio } from '../portfolios/permissions'
import { PortfolioTabs } from './PortfolioTabs'
import { ProjectTabs } from './ProjectTabs'

export interface ProjectAiSettings {
  systemPrompt: string
  nluMinConfidence: number
  defaultTemperature: number
  defaultMaxTokens: number
}

const DEFAULTS: ProjectAiSettings = {
  systemPrompt: '',
  nluMinConfidence: 0.80,
  defaultTemperature: 0.40,
  defaultMaxTokens: 1024,
}

const TONE_PRESETS = [
  {
    label: 'Atendimento empático',
    prompt: 'Adote um tom acolhedor, claro e empático em português brasileiro. Valide a preocupação do cliente antes de orientar os próximos passos e evite jargões técnicos.',
  },
  {
    label: 'Cobrança objetiva',
    prompt: 'Comunique-se de forma respeitosa, firme e transparente. Apresente valores, prazos e opções de regularização com clareza, sem pressionar ou usar linguagem agressiva.',
  },
  {
    label: 'Suporte técnico',
    prompt: 'Seja direto, organizado e paciente. Explique soluções em passos curtos e objetivos, confirmando se o cliente conseguiu resolver o problema.',
  },
]

function temperatureLabel(value: number): string {
  if (value <= 0.25) return 'Preciso'
  if (value >= 0.65) return 'Criativo'
  return 'Equilibrado'
}

export function ProjectAiSettingsPage() {
  const { projectId: routeProjectId = '', portfolioId: routePortfolioId = '' } = useParams()
  const isPortfolioScope = !!routePortfolioId && !routeProjectId
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const portfolioProjects = useQuery({
    queryKey: ['portfolio-projects-picker', routePortfolioId],
    enabled: isPortfolioScope,
    queryFn: async ({ signal }) => (await request<Page<Project>>(`/portfolios/${encodeURIComponent(routePortfolioId)}/projects?page=0&size=100&includeArchived=false`, { signal })).data.content,
  })
  useEffect(() => {
    if (!isPortfolioScope || !portfolioProjects.data) return
    if (!portfolioProjects.data.some(item => item.id === selectedProjectId)) {
      setSelectedProjectId(portfolioProjects.data[0]?.id ?? '')
    }
  }, [isPortfolioScope, portfolioProjects.data, selectedProjectId])
  const projectId = isPortfolioScope ? selectedProjectId : routeProjectId
  const id = encodeURIComponent(projectId)
  const queryClient = useQueryClient()
  const project = useQuery({ queryKey: ['project', projectId], enabled: !!projectId, queryFn: async ({ signal }) => (await request<Project>(`/projects/${id}`, { signal })).data })
  const effectivePortfolioId = isPortfolioScope ? routePortfolioId : project.data?.portfolioId
  const portfolio = useQuery({ queryKey: ['portfolio', effectivePortfolioId], enabled: !!effectivePortfolioId, queryFn: async ({ signal }) => (await request<Portfolio>(`/portfolios/${encodeURIComponent(effectivePortfolioId!)}`, { signal })).data })
  const permission = useCanEditPortfolio(effectivePortfolioId)
  const settingsKey = ['project-ai-settings', projectId]
  const settingsQuery = useQuery({
    queryKey: settingsKey,
    enabled: !!projectId,
    queryFn: async ({ signal }) => (await request<ProjectAiSettings>(`/projects/${id}/ai-settings`, { signal })).data,
  })

  const [systemPrompt, setSystemPrompt] = useState(DEFAULTS.systemPrompt)
  const [nluMinConfidence, setNluMinConfidence] = useState(DEFAULTS.nluMinConfidence)
  const [defaultTemperature, setDefaultTemperature] = useState(DEFAULTS.defaultTemperature)
  const [defaultMaxTokens, setDefaultMaxTokens] = useState(DEFAULTS.defaultMaxTokens)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!settingsQuery.data) return
    setSystemPrompt(settingsQuery.data.systemPrompt ?? '')
    setNluMinConfidence(settingsQuery.data.nluMinConfidence ?? DEFAULTS.nluMinConfidence)
    setDefaultTemperature(settingsQuery.data.defaultTemperature ?? DEFAULTS.defaultTemperature)
    setDefaultMaxTokens(settingsQuery.data.defaultMaxTokens ?? DEFAULTS.defaultMaxTokens)
  }, [settingsQuery.data])

  const canEdit = permission.data === true && project.data?.archived === false && portfolio.data?.archived === false && !busy

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canEdit) return
    setBusy(true); setError(null); setNotice(null)
    const payload: ProjectAiSettings = {
      systemPrompt: systemPrompt.trim(),
      nluMinConfidence: Number(Math.max(0.30, Math.min(0.98, nluMinConfidence)).toFixed(2)),
      defaultTemperature: Number(Math.max(0, Math.min(1, defaultTemperature)).toFixed(2)),
      defaultMaxTokens: Math.max(64, Math.min(4096, Math.round(defaultMaxTokens || DEFAULTS.defaultMaxTokens))),
    }
    try {
      const updated = (await request<ProjectAiSettings>(`/projects/${id}/ai-settings`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })).data
      queryClient.setQueryData(settingsKey, updated)
      setNotice('Configurações de IA e NLU salvas com sucesso.')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function restoreDefaults() {
    if (!canEdit) return
    setSystemPrompt(DEFAULTS.systemPrompt)
    setNluMinConfidence(DEFAULTS.nluMinConfidence)
    setDefaultTemperature(DEFAULTS.defaultTemperature)
    setDefaultMaxTokens(DEFAULTS.defaultMaxTokens)
    setNotice(null); setError(null)
  }

  const headingReady = isPortfolioScope ? !!portfolio.data : !!project.data
  const headingPending = isPortfolioScope ? portfolio.isPending : project.isPending
  const headingError = isPortfolioScope ? portfolio.isError : project.isError
  const headingErrorCause = isPortfolioScope ? portfolio.error : project.error
  const refetchHeading = () => { if (isPortfolioScope) void portfolio.refetch(); else void project.refetch() }

  return <AppShell workspaceClassName={`portfolios-workspace ${isPortfolioScope ? 'accent-project' : 'accent-flow'}`} footer={<CatalogFooter />}>
    {isPortfolioScope
      ? <Link className="back-link" to="/portfolios">← Portfólios</Link>
      : project.data && <Link className="back-link" to={`/portfolios/${encodeURIComponent(project.data.portfolioId)}`}>← Projetos</Link>}
    {headingPending ? <p role="status">Carregando projeto...</p> : headingError || !headingReady ? <div className="panel"><p role="alert">{errorMessage(headingErrorCause)}</p><Button variant="outline" onClick={refetchHeading}>Tentar novamente</Button></div> : <>
      <div className="section-heading portfolios-heading"><div><p className="eyebrow">CONFIGURAÇÕES DE IA E NLU</p><h1>{(isPortfolioScope ? portfolio.data!.name : project.data!.name)}<span>.</span></h1><p className="muted">Defina o tom de voz global das respostas generativas e o limiar de confiança da NLU para todos os fluxos deste projeto.</p></div></div>
      {isPortfolioScope ? <PortfolioTabs portfolioId={routePortfolioId} /> : <ProjectTabs projectId={projectId} />}
      {isPortfolioScope && portfolioProjects.data && portfolioProjects.data.length > 0 && <div className="portfolio-project-bar">
        <label>Projeto<select aria-label="Selecionar projeto" value={projectId} onChange={event => { setSelectedProjectId(event.target.value); setNotice(null); setError(null) }}>{portfolioProjects.data.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </div>}
      {isPortfolioScope && portfolioProjects.isPending ? <p role="status">Carregando projetos...</p> : isPortfolioScope && portfolioProjects.data?.length === 0 ? <div className="panel"><p className="muted">Crie um projeto na aba <strong>Projetos</strong> para configurar IA e NLU.</p></div> : (permission.isPending || portfolio.isPending || project.isPending || settingsQuery.isPending) ? <p role="status">Carregando configurações...</p> : permission.isError || portfolio.isError || project.isError || settingsQuery.isError || !project.data || !portfolio.data ? <div className="panel"><p role="alert">Não foi possível carregar as configurações do projeto.</p><Button variant="outline" onClick={() => { if (settingsQuery.isError) void settingsQuery.refetch(); if (permission.isError) void permission.refetch(); if (portfolio.isError) void portfolio.refetch(); if (project.isError) void project.refetch() }}>Tentar novamente</Button></div> : <>
        {!canEdit && !busy && <p className="notice">Visualização somente leitura: você não pode editar este projeto ou ele está arquivado.</p>}
        {notice && <p className="nlu-success" role="status">{notice}</p>}
        {error && <p className="error-box" role="alert">{error}</p>}
        <form className="ai-settings-grid" onSubmit={event => void save(event)}>
          <section className="nlu-panel ai-settings-card">
            <div className="ai-settings-head">
              <div>
                <h2>System prompt e tom de voz global</h2>
                <p>Instruções aplicadas automaticamente a todos os nós de resposta generativa deste projeto.</p>
              </div>
              <span className="nlu-count-badge">{systemPrompt.length} / 4000</span>
            </div>
            {canEdit && <div className="ai-preset-row" aria-label="Modelos prontos de tom de voz">
              <span>Modelos rápidos:</span>
              {TONE_PRESETS.map(preset => <button key={preset.label} type="button" className="nlu-action-btn" onClick={() => { setSystemPrompt(preset.prompt); setNotice(null) }}>{preset.label}</button>)}
            </div>}
            <label className="nlu-field">
              Instruções globais do assistente
              <textarea
                aria-label="Instruções globais do assistente"
                rows={7}
                maxLength={4000}
                disabled={!canEdit}
                placeholder="Ex.: Você representa a equipe de atendimento da empresa X. Use linguagem amigável, nunca prometa descontos fora do fluxo e assine como Assistente Virtual."
                value={systemPrompt}
                onChange={event => setSystemPrompt(event.target.value)}
              />
              <span>Deixe em branco para usar apenas o comportamento padrão do Tabula.</span>
            </label>
          </section>

          <section className="nlu-panel ai-settings-card">
            <div className="ai-settings-head">
              <div>
                <h2>Classificação NLU e parâmetros de IA</h2>
                <p>Valores padrão do projeto. Nós generativos podem sobrescrever temperatura e tokens individualmente no editor.</p>
              </div>
            </div>

            <div className="ai-slider-field">
              <div className="ai-slider-top">
                <label htmlFor="ai-nlu-confidence">Confiança mínima da NLU</label>
                <span className="ai-metric-pill">{Math.round(nluMinConfidence * 100)}%</span>
              </div>
              <input
                id="ai-nlu-confidence"
                aria-label="Confiança mínima da NLU"
                type="range"
                min={0.30}
                max={0.98}
                step={0.01}
                disabled={!canEdit}
                value={nluMinConfidence}
                onChange={event => setNluMinConfidence(Number(event.target.value))}
              />
              <span className="nlu-field-hint">Frases abaixo deste percentual não disparam a intenção diretamente e seguem para a IA híbrida ou fallback. Padrão: 80%.</span>
            </div>

            <div className="ai-slider-field">
              <div className="ai-slider-top">
                <label htmlFor="ai-default-temp">Temperatura padrão das respostas</label>
                <span className="ai-metric-pill is-green">{defaultTemperature.toFixed(2)} · {temperatureLabel(defaultTemperature)}</span>
              </div>
              <input
                id="ai-default-temp"
                aria-label="Temperatura padrão das respostas"
                type="range"
                min={0}
                max={1}
                step={0.05}
                disabled={!canEdit}
                value={defaultTemperature}
                onChange={event => setDefaultTemperature(Number(event.target.value))}
              />
              <span className="nlu-field-hint">Valores mais baixos geram respostas mais diretas e previsíveis; valores altos trazem mais variação natural.</span>
            </div>

            <label className="nlu-field">
              Limite de tokens padrão
              <input
                aria-label="Limite de tokens padrão"
                type="number"
                min={64}
                max={4096}
                step={64}
                disabled={!canEdit}
                value={defaultMaxTokens}
                onChange={event => {
                  const parsed = Number(event.target.value)
                  if (Number.isFinite(parsed)) setDefaultMaxTokens(Math.round(parsed))
                }}
                onBlur={() => setDefaultMaxTokens(prev => Math.max(64, Math.min(4096, Math.round(prev || DEFAULTS.defaultMaxTokens))))}
              />
              <span>Entre 64 e 4096 tokens por resposta generativa (padrão: 1024).</span>
            </label>

            {canEdit && <div className="nlu-actions ai-settings-actions">
              <Button type="submit" disabled={busy}>{busy ? 'Salvando...' : 'Salvar configurações'}</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={restoreDefaults}>Restaurar padrões</Button>
            </div>}
          </section>
        </form>
      </>}
    </>}
  </AppShell>
}
