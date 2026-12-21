import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { errorMessage, request } from '../../shared/api/client'
import type { Page, Portfolio, Project } from '../../shared/api/types'
import { AppShell } from '../../shared/ui/AppShell'
import { Button } from '../../shared/ui/button'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import { listLocalFlows } from '../flows/localFlows'
import { useCanEditPortfolio } from '../portfolios/permissions'
import { PortfolioTabs } from './PortfolioTabs'
import { ProjectTabs } from './ProjectTabs'

interface ChannelView {
  id: string
  projectId: string
  flowId: string
  versionId: string
  name: string
  tokenPrefix: string
  allowedOrigins: string
  widgetTitle: string
  widgetColor: string
  active: boolean
  createdAt: string
  revokedAt: string | null
}

interface CreatedChannelView {
  channel: ChannelView
  token: string
}

interface EditorVersionItem {
  id: string
  name?: string | null
  versionNumber?: number
  revision?: number
}

export function ProjectChannelsPage() {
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
  const confirm = useConfirm()

  const project = useQuery({ queryKey: ['project', projectId], enabled: !!projectId, queryFn: async ({ signal }) => (await request<Project>(`/projects/${id}`, { signal })).data })
  const effectivePortfolioId = isPortfolioScope ? routePortfolioId : project.data?.portfolioId
  const portfolio = useQuery({ queryKey: ['portfolio', effectivePortfolioId], enabled: !!effectivePortfolioId, queryFn: async ({ signal }) => (await request<Portfolio>(`/portfolios/${encodeURIComponent(effectivePortfolioId!)}`, { signal })).data })
  const permission = useCanEditPortfolio(effectivePortfolioId)
  const channelsKey = ['project-channels', projectId]
  const channelsQuery = useQuery({
    queryKey: channelsKey,
    enabled: !!projectId,
    queryFn: async ({ signal }) => (await request<ChannelView[]>(`/projects/${id}/channels`, { signal })).data,
  })
  const flowsQuery = useQuery({
    queryKey: ['flows', projectId],
    enabled: !!projectId,
    queryFn: ({ signal }) => listLocalFlows(projectId, signal),
  })

  const [name, setName] = useState('')
  const [flowId, setFlowId] = useState('')
  const [versionId, setVersionId] = useState('')
  const [widgetTitle, setWidgetTitle] = useState('Assistente Virtual')
  const [widgetColor, setWidgetColor] = useState('#7c4dff')
  const [allowedOrigins, setAllowedOrigins] = useState('*')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdSecret, setCreatedSecret] = useState<CreatedChannelView | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const activeFlows = (flowsQuery.data ?? []).filter(f => !f.archived)
  useEffect(() => {
    if (!activeFlows.some(f => f.id === flowId)) {
      setFlowId(activeFlows[0]?.id ?? '')
    }
  }, [activeFlows, flowId])

  const versionsQuery = useQuery({
    queryKey: ['channel-flow-versions', flowId],
    enabled: !!flowId,
    queryFn: async ({ signal }) => (await request<Page<EditorVersionItem>>(`/flows/${encodeURIComponent(flowId)}/editor-versions?page=0&size=50`, { signal })).data.content,
  })
  useEffect(() => {
    const list = versionsQuery.data ?? []
    if (!list.some(v => v.id === versionId)) {
      setVersionId(list[0]?.id ?? '')
    }
  }, [versionsQuery.data, versionId])

  const canEdit = permission.data === true && project.data?.archived === false && portfolio.data?.archived === false && !busy

  async function publish(event: FormEvent) {
    event.preventDefault()
    if (!canEdit || !projectId || !flowId || !versionId) return
    setBusy(true); setError(null)
    try {
      const created = (await request<CreatedChannelView>(`/projects/${id}/channels`, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          flowId,
          versionId,
          widgetTitle: widgetTitle.trim(),
          widgetColor: widgetColor.trim(),
          allowedOrigins: allowedOrigins.trim() || '*',
        }),
      })).data
      setCreatedSecret(created)
      setName('')
      await queryClient.invalidateQueries({ queryKey: channelsKey })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function revoke(channel: ChannelView) {
    if (!canEdit || !await confirm(`Revogar o token do canal "${channel.name}"? O widget e integrações usando este token deixarão de funcionar imediatamente.`)) return
    setBusy(true); setError(null)
    try {
      await request<void>(`/projects/${id}/channels/${encodeURIComponent(channel.id)}`, { method: 'DELETE' })
      if (createdSecret?.channel.id === channel.id) setCreatedSecret(null)
      await queryClient.invalidateQueries({ queryKey: channelsKey })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function copyText(key: string, value: string) {
    void navigator.clipboard?.writeText(value)
    setCopiedKey(key)
    window.setTimeout(() => setCopiedKey(current => current === key ? null : current), 1800)
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://tabula-app.com.br'
  const widgetSnippet = createdSecret
    ? `<script src="${origin}/widget.js" data-token="${createdSecret.token}" async></script>`
    : ''
  const curlSnippet = createdSecret
    ? `curl -X POST "${origin}/api/v1/public/chat/sessions" \\\n  -H "Authorization: Bearer ${createdSecret.token}"`
    : ''

  const headingReady = isPortfolioScope ? !!portfolio.data : !!project.data
  const headingPending = isPortfolioScope ? portfolio.isPending : project.isPending
  const headingError = isPortfolioScope ? portfolio.isError : project.isError
  const headingErrorCause = isPortfolioScope ? portfolio.error : project.error
  const refetchHeading = () => { if (isPortfolioScope) void portfolio.refetch(); else void project.refetch() }
  const flowNameById = new Map((flowsQuery.data ?? []).map(f => [f.id, f.name]))

  return <AppShell workspaceClassName="portfolios-workspace accent-portfolio" footer={<CatalogFooter />}>
    {isPortfolioScope
      ? <Link className="back-link" to="/portfolios">← Portfólios</Link>
      : project.data && <Link className="back-link" to={`/portfolios/${encodeURIComponent(project.data.portfolioId)}`}>← Projetos</Link>}
    {headingPending ? <p role="status">Carregando projeto...</p> : headingError || !headingReady ? <div className="panel"><p role="alert">{errorMessage(headingErrorCause)}</p><Button variant="outline" onClick={refetchHeading}>Tentar novamente</Button></div> : <>
      <div className="section-heading portfolios-heading"><div><p className="eyebrow">PUBLICAÇÃO & CANAIS</p><h1>{(isPortfolioScope ? portfolio.data!.name : project.data!.name)}<span>.</span></h1><p className="muted">Gere tokens de publicação para incorporar o webchat em sites ou conectar canais externos via API pública.</p></div></div>
      {isPortfolioScope ? <PortfolioTabs portfolioId={routePortfolioId} /> : <ProjectTabs projectId={projectId} />}
      {isPortfolioScope && portfolioProjects.data && portfolioProjects.data.length > 0 && <div className="portfolio-project-bar">
        <select aria-label="Selecionar projeto" value={projectId} onChange={event => { setSelectedProjectId(event.target.value); setCreatedSecret(null); setError(null) }}>{portfolioProjects.data.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </div>}
      {isPortfolioScope && portfolioProjects.isPending ? <p role="status">Carregando projetos...</p> : isPortfolioScope && portfolioProjects.data?.length === 0 ? <div className="panel"><p className="muted">Crie um projeto na aba <strong>Projetos</strong> para publicar canais.</p></div> : (permission.isPending || portfolio.isPending || project.isPending || channelsQuery.isPending) ? <p role="status">Carregando canais...</p> : permission.isError || portfolio.isError || project.isError || channelsQuery.isError || !project.data || !portfolio.data ? <div className="panel"><p role="alert">Não foi possível carregar os canais do projeto.</p><Button variant="outline" onClick={() => { if (channelsQuery.isError) void channelsQuery.refetch(); if (permission.isError) void permission.refetch(); if (portfolio.isError) void portfolio.refetch(); if (project.isError) void project.refetch() }}>Tentar novamente</Button></div> : <>
        {!canEdit && !busy && <p className="notice">Visualização somente leitura: você não pode publicar ou revogar canais neste projeto.</p>}
        {error && <p className="error-box" role="alert">{error}</p>}

        {createdSecret && <section className="channel-secret-box" aria-label="Credenciais do canal publicado">
          <h3>Canal &ldquo;{createdSecret.channel.name}&rdquo; publicado! Copie o token agora — ele não será exibido novamente.</h3>
          <div className="channel-code-block">
            <div className="channel-code-head">
              <span>Token de acesso (Bearer / X-Tabula-Token)</span>
              <button type="button" className="nlu-action-btn" onClick={() => copyText('token', createdSecret.token)}>{copiedKey === 'token' ? 'Copiado!' : 'Copiar token'}</button>
            </div>
            <pre>{createdSecret.token}</pre>
          </div>
          <div className="channel-code-block">
            <div className="channel-code-head">
              <span>Widget de Webchat (&lt;script&gt; para colar antes do &lt;/body&gt;)</span>
              <button type="button" className="nlu-action-btn" onClick={() => copyText('widget', widgetSnippet)}>{copiedKey === 'widget' ? 'Copiado!' : 'Copiar snippet'}</button>
            </div>
            <pre>{widgetSnippet}</pre>
          </div>
          <div className="channel-code-block">
            <div className="channel-code-head">
              <span>Exemplo API pública (cURL)</span>
              <button type="button" className="nlu-action-btn" onClick={() => copyText('curl', curlSnippet)}>{copiedKey === 'curl' ? 'Copiado!' : 'Copiar cURL'}</button>
            </div>
            <pre>{curlSnippet}</pre>
          </div>
        </section>}

        <div className="nlu-grid">
          <section className="nlu-panel">
            <div className="nlu-panel-heading">
              <div>
                <h2>Canais publicados ({(channelsQuery.data ?? []).length})</h2>
                <p>Cada canal congela o snapshot da versão escolhida e autentica requisições públicas via token SHA-256.</p>
              </div>
            </div>
            {(channelsQuery.data ?? []).length === 0 ? <p className="nlu-empty">Nenhum canal publicado ainda.</p> : <ul className="nlu-list">{(channelsQuery.data ?? []).map(ch => <li key={ch.id}>
              <div className="nlu-list-main">
                <div className="nlu-list-title">
                  <span className="channel-swatch" style={{ background: ch.widgetColor }} aria-hidden="true" />
                  <strong>{ch.name}</strong>
                  <span className={`kb-status-pill ${ch.active ? 'is-on' : 'is-off'}`}>{ch.active ? 'Ativo' : 'Revogado'}</span>
                  <span className="nlu-count-badge">{ch.tokenPrefix}</span>
                </div>
                <p>Fluxo: <strong>{flowNameById.get(ch.flowId) ?? ch.flowId}</strong> · Widget: {ch.widgetTitle} · CORS: <code>{ch.allowedOrigins}</code></p>
              </div>
              {canEdit && ch.active && <div className="nlu-item-actions">
                <button type="button" className="nlu-action-btn is-danger" aria-label={`Revogar ${ch.name}`} onClick={() => void revoke(ch)}>Revogar</button>
              </div>}
            </li>)}</ul>}
          </section>

          {permission.data && !project.data.archived && !portfolio.data.archived && <form className="nlu-panel nlu-form nlu-editor-card" onSubmit={event => void publish(event)}>
            <div className="nlu-editor-head">
              <span className="nlu-editor-icon is-intent" aria-hidden="true">↗</span>
              <div>
                <h2>Publicar canal</h2>
                <p>Escolha o fluxo e a versão que serão expostos no widget ou API pública.</p>
              </div>
            </div>
            <label className="nlu-field">Nome do canal<input aria-label="Nome do canal" value={name} onChange={event => setName(event.target.value)} disabled={!canEdit} maxLength={120} placeholder="Ex.: Site institucional, WhatsApp Cobrança" required /></label>
            <label className="nlu-field">Fluxo<select aria-label="Fluxo para publicar" value={flowId} disabled={!canEdit || activeFlows.length === 0} onChange={event => setFlowId(event.target.value)}>{activeFlows.length === 0 ? <option value="">Nenhum fluxo disponível</option> : activeFlows.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            <label className="nlu-field">Versão publicada<select aria-label="Versão para publicar" value={versionId} disabled={!canEdit || (versionsQuery.data ?? []).length === 0} onChange={event => setVersionId(event.target.value)}>{(versionsQuery.data ?? []).length === 0 ? <option value="">Nenhuma versão salva</option> : (versionsQuery.data ?? []).map((v, idx) => <option key={v.id} value={v.id}>{v.name || `Versão ${v.versionNumber ?? idx + 1}`}</option>)}</select></label>
            <label className="nlu-field">Título do widget<input aria-label="Título do widget" value={widgetTitle} onChange={event => setWidgetTitle(event.target.value)} disabled={!canEdit} maxLength={80} placeholder="Assistente Virtual" /></label>
            <label className="nlu-field">Cor do widget<div className="channel-color-row"><input type="color" aria-label="Cor do widget" value={widgetColor} disabled={!canEdit} onChange={event => setWidgetColor(event.target.value)} /><input aria-label="Código hexadecimal da cor" value={widgetColor} disabled={!canEdit} maxLength={7} onChange={event => setWidgetColor(event.target.value)} /></div></label>
            <label className="nlu-field"><span>Origens permitidas (CORS) <em className="nlu-optional">(opcional)</em></span><input aria-label="Origens permitidas" value={allowedOrigins} onChange={event => setAllowedOrigins(event.target.value)} disabled={!canEdit} maxLength={1000} placeholder="* ou https://meusite.com.br" /><span>Use * para qualquer site ou informe domínios separados por vírgula.</span></label>
            <div className="kb-form-actions">
              <Button type="submit" disabled={!canEdit || !name.trim() || !flowId || !versionId}>{busy ? 'Publicando...' : 'Publicar canal'}</Button>
            </div>
          </form>}
        </div>
      </>}
    </>}
  </AppShell>
}
