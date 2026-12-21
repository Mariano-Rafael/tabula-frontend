import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import '../atendimentos/atendimentos.css'
import { Link } from 'react-router'
import { AppShell } from '../../shared/ui/AppShell'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { AtendimentoFilter, emptyAtendimentoFilter, type AtendimentoFilterValue } from '../atendimentos/AtendimentoFilter'
import { conversationStateLabel, conversationStateTone, formatOpenedAt } from '../atendimentos/conversation'
import {
  downloadRuntimeTranscriptsCsv,
  filterByAtendimentoDate,
  isAtendimentoDateRangeValid,
  useRuntimeAnalytics,
  useSimulationOverview,
  type RuntimeUnmatchedUtterance,
} from '../atendimentos/localTestConversations'
import { readLibrary, saveLibrary } from '../projects/nluLibrary'

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function DashboardPage() {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<AtendimentoFilterValue>(emptyAtendimentoFilter)
  const [exportingCsv, setExportingCsv] = useState(false)
  const [csvError, setCsvError] = useState<string | null>(null)
  const [selectedIntents, setSelectedIntents] = useState<Record<string, string>>({})
  const [trainingKey, setTrainingKey] = useState<string | null>(null)
  const [trainedMap, setTrainedMap] = useState<Record<string, string>>({})
  const [trainError, setTrainError] = useState<string | null>(null)

  const overview = useSimulationOverview(filter)
  const projectIds = overview.data?.projects.map(project => project.id) ?? []
  const nlu = useRuntimeAnalytics(projectIds, filter, !overview.isPending && !overview.isError)
  const dateRangeValid = isAtendimentoDateRangeValid(filter)
  const browserItems = filterByAtendimentoDate(overview.data?.conversations ?? [], filter)
  const runtimeItems = filterByAtendimentoDate(overview.data?.runtimeSessions ?? [], filter)
  const total = browserItems.length + runtimeItems.length
  const active = browserItems.filter(item => item.state === 'ACTIVE').length + runtimeItems.filter(item => item.sessionStatus === 'OPEN' && item.state === 'WAITING').length
  const closed = browserItems.filter(item => item.state === 'CLOSED').length + runtimeItems.filter(item => item.sessionStatus === 'CLOSED').length
  const other = total - active - closed
  const dirty = browserItems.filter(item => item.canvasDirty).length
  const projects = new Map(overview.data?.projects.map(item => [item.id, item.name]) ?? [])
  const flows = new Map(overview.data?.flows.map(item => [item.id, item.name]) ?? [])

  const unmatchedProjectIds = useMemo(
    () => [...new Set((nlu.data?.unmatchedUtterances ?? []).map(item => item.projectId))].sort(),
    [nlu.data?.unmatchedUtterances],
  )
  const projectIntentsQuery = useQuery({
    queryKey: ['dashboard-project-intents', unmatchedProjectIds],
    enabled: unmatchedProjectIds.length > 0,
    queryFn: async ({ signal }) => {
      const entries = await Promise.all(unmatchedProjectIds.map(async pid => {
        try {
          const snap = await readLibrary(pid, signal)
          return [pid, snap.data.intents.map(intent => intent.name)] as const
        } catch {
          return [pid, [] as string[]] as const
        }
      }))
      return Object.fromEntries(entries) as Record<string, string[]>
    },
    staleTime: 30_000,
  })

  async function handleExportCsv() {
    if (exportingCsv || !projectIds.length) return
    setExportingCsv(true)
    setCsvError(null)
    try {
      await downloadRuntimeTranscriptsCsv(projectIds, filter)
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Erro ao exportar CSV.')
    } finally {
      setExportingCsv(false)
    }
  }

  async function handleTrainUtterance(utt: RuntimeUnmatchedUtterance, rowKey: string, targetIntent: string) {
    if (!targetIntent || trainingKey) return
    setTrainingKey(rowKey)
    setTrainError(null)
    try {
      const snapshot = await readLibrary(utt.projectId)
      const phrase = utt.text.trim()
      const nextIntents = snapshot.data.intents.map(intent => {
        if (intent.name !== targetIntent) return intent
        const exists = intent.examples.some(ex => ex.trim().toLowerCase() === phrase.toLowerCase())
        return exists ? intent : { ...intent, examples: [...intent.examples, phrase] }
      })
      await saveLibrary(utt.projectId, snapshot.etag, { ...snapshot.data, intents: nextIntents })
      await queryClient.invalidateQueries({ queryKey: ['project-nlu', utt.projectId] })
      setTrainedMap(prev => ({ ...prev, [rowKey]: targetIntent }))
    } catch (err) {
      setTrainError(err instanceof Error ? err.message : 'Não foi possível adicionar a frase à intenção.')
    } finally {
      setTrainingKey(null)
    }
  }

  const recentEntries = [...browserItems.map(item => ({ kind: 'browser' as const, item })), ...runtimeItems.map(item => ({ kind: 'runtime' as const, item }))].sort((a, b) => Date.parse(b.item.openedAt) - Date.parse(a.item.openedAt) || b.item.id.localeCompare(a.item.id))
  const activityItems = [...browserItems, ...runtimeItems]
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - (6 - index))
    const key = dayKey(date)
    return { key, label: date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), count: activityItems.filter(item => { const opened = new Date(item.openedAt); return !Number.isNaN(opened.getTime()) && dayKey(opened) === key }).length }
  })
  const maxDay = Math.max(1, ...days.map(day => day.count))
  const projectCounts = [...projects].map(([id, name]) => ({ id, name, count: browserItems.filter(item => item.projectId === id).length + runtimeItems.filter(item => item.projectId === id).length })).filter(item => item.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'))
  const maxProject = Math.max(1, ...projectCounts.map(project => project.count))
  const weekTotal = days.reduce((total, day) => total + day.count, 0)
  const stats = [
    { label: 'Total de atendimentos', value: total, note: 'Runtime e simulações locais', icon: '▦', color: 'pink' },
    { label: 'Aguardando resposta', value: active, note: 'Sessões prontas para receber entrada', icon: '●', color: 'green' },
    { label: 'Encerradas', value: closed, note: 'Sessões fechadas', icon: '✓', color: 'blue' },
    { label: 'Concluídas ou com diagnóstico', value: other, note: 'Runtime terminal ou em diagnóstico', icon: '!', color: 'orange' },
    { label: 'Canvas não salvo', value: dirty, note: 'Testes com alterações locais', icon: '✎', color: 'coral' },
  ]

  return <AppShell workspaceClassName="portfolios-workspace atendimento-workspace" footer={<CatalogFooter />}>
    <div className="atendimento-page-heading">
      <div><p className="eyebrow">VISÃO GERAL · SIMULAÇÃO LOCAL</p><h1>Dashboard<span>.</span></h1><p className="muted">Explore a atividade dos testes e acompanhe suas conversas.</p></div>
      <div className="dashboard-heading-actions">
        <button type="button" className="dashboard-csv-btn" onClick={() => void handleExportCsv()} disabled={exportingCsv || !projectIds.length || !dateRangeValid}>
          {exportingCsv ? 'Exportando CSV...' : '↓ Exportar transcrições (CSV)'}
        </button>
        <Link className="dashboard-link" to="/atendimentos">Ver atendimentos <span aria-hidden="true">↗</span></Link>
      </div>
    </div>
    {csvError ? <p className="dashboard-inline-error" role="alert">{csvError}</p> : null}
    <AtendimentoFilter value={filter} onChange={setFilter} />
    {overview.isPending ? <div className="panel" role="status">Carregando métricas...</div> : overview.isError ? <div className="panel"><p role="alert">Não foi possível carregar todos os dados. Nenhuma métrica parcial foi exibida.</p><button type="button" className="text-link" onClick={() => void overview.refetch()}>Tentar novamente</button></div> : !dateRangeValid ? <div className="panel">Ajuste o intervalo de data e hora acima para atualizar as métricas.</div> : <>
      <div className="dashboard-section-heading"><div><h2>Visão geral</h2><p className="muted">Runtime e simulações dos filtros selecionados.</p></div></div>
      <div className="dashboard-stats">{stats.map(stat => <div className={`dashboard-stat dashboard-stat-${stat.color}`} key={stat.label}><div className="dashboard-stat-top"><span className={`dashboard-stat-icon dashboard-icon-${stat.color}`} aria-hidden="true">{stat.icon}</span><span className="dashboard-stat-label">{stat.label}</span></div><strong className="dashboard-stat-value">{stat.value}</strong><span className="dashboard-stat-note">{stat.note}</span></div>)}</div>
      <div className="dashboard-grid"><section className="dashboard-panel" aria-labelledby="activity-heading"><div className="dashboard-panel-heading"><div><h2 id="activity-heading">Atividade recente</h2><p>Atendimentos iniciados nos últimos 7 dias</p></div><span className="dashboard-panel-badge">{weekTotal} {weekTotal === 1 ? 'conversa' : 'conversas'} · 7 dias</span></div><div className="dashboard-chart" role="img" aria-label={`Atendimentos iniciados por dia: ${days.map(day => `${day.label}: ${day.count}`).join(', ')}`}>{days.map(day => <div className="dashboard-chart-column" key={day.key}><span>{day.count}</span><div className="dashboard-chart-track"><div className="dashboard-chart-bar" style={{ height: `${day.count / maxDay * 100}%` }} /></div><small>{day.label}</small></div>)}</div></section>
        <section className="dashboard-panel" aria-labelledby="status-heading"><div className="dashboard-panel-heading"><div><h2 id="status-heading">Situação das conversas</h2><p>Distribuição dos atendimentos</p></div></div>{total === 0 ? <p className="dashboard-empty">Ainda não há atendimentos para exibir.</p> : <div className="dashboard-status-content"><div className="dashboard-donut" role="img" aria-label={`${active} aguardando resposta, ${closed} encerrados${other ? `, ${other} concluídos ou em diagnóstico` : ''}`} style={{ background: `conic-gradient(var(--brand-green) 0% ${active / total * 100}%, var(--brand-accent) ${active / total * 100}% ${(active + closed) / total * 100}%, color-mix(in srgb, var(--brand-ink) 18%, white) ${(active + closed) / total * 100}% 100%)` }}><div><strong>{total}</strong><span>total</span></div></div><div className="dashboard-breakdown">{[{ label: 'Aguardando resposta', count: active, color: 'green' }, { label: 'Encerrados', count: closed, color: 'violet' }, ...(other ? [{ label: 'Concluídos / diagnóstico', count: other, color: 'other' }] : [])].map(row => <div className="dashboard-breakdown-label" key={row.label}><span><i className={`dashboard-dot dashboard-dot-${row.color}`} />{row.label}</span><strong>{row.count} <small>({Math.round(row.count / total * 100)}%)</small></strong></div>)}</div></div>}</section>
        <section className="dashboard-panel" aria-labelledby="projects-heading"><div className="dashboard-panel-heading"><div><h2 id="projects-heading">Atividade por projeto</h2><p>Projetos com mais atendimentos</p></div></div>{projectCounts.length ? <ol className="dashboard-projects">{projectCounts.slice(0, 5).map(project => <li key={project.id}><div className="dashboard-project-label"><span>{project.name}</span><strong>{project.count}</strong></div><div className="dashboard-project-track" aria-hidden="true"><span style={{ width: `${project.count / maxProject * 100}%` }} /></div></li>)}</ol> : <p className="dashboard-empty">Nenhum projeto com simulações neste filtro.</p>}</section>
        <section className="dashboard-panel" aria-labelledby="recent-heading"><div className="dashboard-panel-heading"><div><h2 id="recent-heading">Atendimentos recentes</h2><p>Runtime e simulações do navegador</p></div><Link className="text-link" to="/atendimentos">Ver todas</Link></div>{recentEntries.length ? <ul className="dashboard-recent">{recentEntries.slice(0, 8).map(entry => {
          const item = entry.item
          let status: { label: string; tone: string }
          if (entry.kind === 'runtime') {
            status = { label: entry.item.sessionStatus === 'CLOSED' ? 'Encerrada' : entry.item.state === 'WAITING' ? 'Aguardando' : entry.item.state === 'FINISHED' ? 'Concluída' : 'Diagnóstico', tone: entry.item.sessionStatus === 'CLOSED' || entry.item.state === 'FINISHED' ? 'closed' : entry.item.state === 'DIAGNOSTIC' ? 'error' : 'active' }
          } else {
            status = { label: conversationStateLabel(entry.item.state), tone: conversationStateTone(entry.item.state) }
          }
          return <li key={`${entry.kind}:${item.id}`}><div><strong>{entry.kind === 'runtime' ? 'Runtime · ' : 'Simulação · '}{flows.get(item.flowId) ?? `Fluxo ${item.flowId}`}</strong><span>{projects.get(item.projectId) ?? `Projeto ${item.projectId}`} · {formatOpenedAt(item.openedAt)}</span></div><span className={`atendimento-state atendimento-state-${status.tone}`}>{status.label}</span></li>
        })}</ul> : <p className="dashboard-empty">Atendimentos recentes aparecerão aqui.</p>}</section></div>
      {nlu.data && <>
        <div className="dashboard-section-heading dashboard-nlu-heading"><div><h2>Inteligência NLU (Runtime)</h2><p className="muted">Desempenho do reconhecimento de intenções e entidades nos turnos do runtime.</p></div></div>
        <div className="dashboard-stats dashboard-nlu-stats">
          <div className="dashboard-stat dashboard-stat-blue"><div className="dashboard-stat-top"><span className="dashboard-stat-icon dashboard-icon-blue" aria-hidden="true">⇄</span><span className="dashboard-stat-label">Turnos avaliados</span></div><strong className="dashboard-stat-value">{nlu.data.totalTurns}</strong><span className="dashboard-stat-note">Mensagens classificadas pelo NLU</span></div>
          <div className="dashboard-stat dashboard-stat-green"><div className="dashboard-stat-top"><span className="dashboard-stat-icon dashboard-icon-green" aria-hidden="true">#</span><span className="dashboard-stat-label">Intenções reconhecidas</span></div><strong className="dashboard-stat-value">{nlu.data.recognizedTurns}</strong><span className="dashboard-stat-note">{nlu.data.totalTurns > 0 ? `${Math.round(nlu.data.recognizedTurns / nlu.data.totalTurns * 100)}% dos turnos` : 'Sem turnos no período'}</span></div>
          <div className="dashboard-stat dashboard-stat-orange"><div className="dashboard-stat-top"><span className="dashboard-stat-icon dashboard-icon-orange" aria-hidden="true">↺</span><span className="dashboard-stat-label">Taxa de fallback</span></div><strong className="dashboard-stat-value">{nlu.data.fallbackRate !== null ? `${Math.round(nlu.data.fallbackRate * 100)}%` : '—'}</strong><span className="dashboard-stat-note">{nlu.data.fallbackTurns} {nlu.data.fallbackTurns === 1 ? 'turno sem intenção' : 'turnos sem intenção'}</span></div>
          <div className="dashboard-stat dashboard-stat-pink"><div className="dashboard-stat-top"><span className="dashboard-stat-icon dashboard-icon-violet" aria-hidden="true">★</span><span className="dashboard-stat-label">Confiança média</span></div><strong className="dashboard-stat-value">{nlu.data.avgConfidence !== null ? `${Math.round(nlu.data.avgConfidence * 100)}%` : '—'}</strong><span className="dashboard-stat-note">Média das intenções reconhecidas</span></div>
        </div>
        <div className="dashboard-grid">
          <section className="dashboard-panel" aria-labelledby="top-intents-heading"><div className="dashboard-panel-heading"><div><h2 id="top-intents-heading">Intenções mais acionadas</h2><p>Ranking de intenções reconhecidas no runtime</p></div></div>{nlu.data.topIntents.length ? <ol className="dashboard-projects">{nlu.data.topIntents.map(intent => { const maxIntent = Math.max(1, nlu.data!.topIntents[0]?.count ?? 1); return <li key={intent.intent}><div className="dashboard-project-label"><span><code>#{intent.intent}</code></span><strong>{intent.count}{intent.avgConfidence !== null ? <small className="dashboard-intent-conf"> · {Math.round(intent.avgConfidence * 100)}%</small> : null}</strong></div><div className="dashboard-project-track" aria-hidden="true"><span style={{ width: `${intent.count / maxIntent * 100}%` }} /></div></li> })}</ol> : <p className="dashboard-empty">Nenhuma intenção reconhecida neste filtro ainda.</p>}</section>
          <section className="dashboard-panel" aria-labelledby="top-entities-heading"><div className="dashboard-panel-heading"><div><h2 id="top-entities-heading">Entidades mais extraídas</h2><p>Entidades identificadas nas mensagens dos usuários</p></div></div>{nlu.data.topEntities.length ? <ol className="dashboard-projects">{nlu.data.topEntities.map(entity => { const maxEntity = Math.max(1, nlu.data!.topEntities[0]?.count ?? 1); return <li key={entity.entity}><div className="dashboard-project-label"><span><code>@{entity.entity}</code></span><strong>{entity.count}</strong></div><div className="dashboard-project-track" aria-hidden="true"><span className="dashboard-entity-bar" style={{ width: `${entity.count / maxEntity * 100}%` }} /></div></li> })}</ol> : <p className="dashboard-empty">Nenhuma entidade extraída neste filtro ainda.</p>}</section>
        </div>
        <div className="dashboard-grid dashboard-advanced-grid">
          <section className="dashboard-panel" aria-labelledby="node-fallbacks-heading">
            <div className="dashboard-panel-heading">
              <div><h2 id="node-fallbacks-heading">Taxa de fallback por nó</h2><p>Nós onde os usuários mais ficaram sem intenção reconhecida</p></div>
            </div>
            {nlu.data.nodeFallbacks.length ? <ol className="dashboard-projects">
              {nlu.data.nodeFallbacks.map(node => (
                <li key={`${node.nodeId}:${node.nodeLabel}`}>
                  <div className="dashboard-project-label">
                    <span>{node.nodeLabel}</span>
                    <strong>{Math.round(node.fallbackRate * 100)}% <small className="dashboard-intent-conf">({node.fallbackTurns}/{node.totalTurns})</small></strong>
                  </div>
                  <div className="dashboard-project-track" aria-hidden="true">
                    <span className="dashboard-fallback-bar" style={{ width: `${Math.max(4, Math.round(node.fallbackRate * 100))}%` }} />
                  </div>
                </li>
              ))}
            </ol> : <p className="dashboard-empty">Nenhum fallback registrado nos nós neste filtro.</p>}
          </section>
          <section className="dashboard-panel" aria-labelledby="unmatched-heading">
            <div className="dashboard-panel-heading">
              <div><h2 id="unmatched-heading">Frases sem intenção</h2><p>Retroalimente sua biblioteca NLU em 1 clique</p></div>
              {nlu.data.unmatchedUtterances.length ? <span className="dashboard-panel-badge">{nlu.data.unmatchedUtterances.length} {nlu.data.unmatchedUtterances.length === 1 ? 'frase' : 'frases'}</span> : null}
            </div>
            {trainError ? <p className="dashboard-inline-error" role="alert">{trainError}</p> : null}
            {nlu.data.unmatchedUtterances.length ? <ul className="dashboard-unmatched-list">
              {nlu.data.unmatchedUtterances.map(utt => {
                const rowKey = `${utt.projectId}::${utt.text.toLowerCase()}`
                const availableIntents = projectIntentsQuery.data?.[utt.projectId] ?? []
                const defaultIntent = utt.suggestedIntent && availableIntents.includes(utt.suggestedIntent)
                  ? utt.suggestedIntent
                  : (availableIntents[0] ?? '')
                const chosenIntent = selectedIntents[rowKey] ?? defaultIntent
                const trainedIntent = trainedMap[rowKey]
                return (
                  <li className="dashboard-unmatched-item" key={rowKey}>
                    <div className="dashboard-unmatched-body">
                      <strong className="dashboard-unmatched-text">“{utt.text}”</strong>
                      <div className="dashboard-unmatched-meta">
                        <span className="dashboard-unmatched-count">{utt.count}×</span>
                        {utt.lastNodeLabel ? <span>Nó: {utt.lastNodeLabel}</span> : null}
                        {utt.suggestedIntent ? <span>Sugestão: <code>#{utt.suggestedIntent}</code>{utt.topScore !== null ? ` (${Math.round(utt.topScore * 100)}%)` : ''}</span> : null}
                      </div>
                    </div>
                    <div className="dashboard-unmatched-actions">
                      {trainedIntent ? (
                        <span className="dashboard-trained-badge">✓ Treinada em #{trainedIntent}</span>
                      ) : availableIntents.length > 0 ? (
                        <>
                          <select
                            className="dashboard-unmatched-select"
                            aria-label={`Escolher intenção para treinar "${utt.text}"`}
                            value={chosenIntent}
                            onChange={e => setSelectedIntents(prev => ({ ...prev, [rowKey]: e.target.value }))}
                            disabled={trainingKey === rowKey}
                          >
                            {availableIntents.map(intentName => (
                              <option key={intentName} value={intentName}>#{intentName}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="dashboard-train-btn"
                            disabled={!chosenIntent || trainingKey !== null}
                            onClick={() => void handleTrainUtterance(utt, rowKey, chosenIntent)}
                          >
                            {trainingKey === rowKey ? 'Salvando...' : '+ Treinar'}
                          </button>
                        </>
                      ) : (
                        <span className="dashboard-unmatched-empty-intents">Sem intenções no projeto</span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul> : <p className="dashboard-empty">Nenhuma frase sem intenção neste filtro.</p>}
          </section>
        </div>
      </>}
    </>}
  </AppShell>
}
