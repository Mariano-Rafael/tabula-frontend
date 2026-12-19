import { useLayoutEffect, useRef, useState } from 'react'
import './atendimentos.css'
import { AppShell } from '../../shared/ui/AppShell'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { EmptyIcon } from '../../shared/ui/EmptyIcon'
import { Pagination } from '../../shared/ui/Pagination'
import { AtendimentoFilter, emptyAtendimentoFilter, type AtendimentoFilterValue } from './AtendimentoFilter'
import { conversationStateLabel, conversationStateTone, formatOpenedAt } from './conversation'
import { filterByAtendimentoDate, isAtendimentoDateRangeValid, useLocalTestMessages, useRuntimeHistory, useSimulationOverview, type LocalTestConversation } from './localTestConversations'
import type { RuntimeRecognition, RuntimeSessionSummary } from '../editor/runtimeClient'

function formatPercent(score: number | null | undefined) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null
  return `${Math.round(Math.max(0, Math.min(1, score)) * 100)}%`
}

function TranscriptRecognition({ recognition }: { recognition: RuntimeRecognition }) {
  const percent = formatPercent(recognition.confidence)
  const entities = recognition.matchedEntities?.length
    ? recognition.matchedEntities.map(item => `@${item.entity}: ${item.value}`)
    : recognition.entities.map(entity => `@${entity}`)
  return <div className="runtime-recognition" aria-label="Classificação NLU">
    {recognition.intent
      ? <span className="runtime-recognition-intent">#{recognition.intent}{percent ? ` · ${percent}` : ''}</span>
      : <span className="runtime-recognition-none">Sem intenção{percent ? ` · ${percent}` : ''}</span>}
    {entities.map(label => <span key={label} className="runtime-recognition-entity">{label}</span>)}
  </div>
}

type AtendimentoEntry = { kind: 'browser'; item: LocalTestConversation } | { kind: 'runtime'; item: RuntimeSessionSummary }
function runtimeState(item: RuntimeSessionSummary) {
  if (item.sessionStatus === 'CLOSED') return { label: 'Encerrada', tone: 'closed' }
  if (item.state === 'WAITING') return { label: 'Aguardando entrada', tone: 'active' }
  if (item.state === 'FINISHED') return { label: 'Fluxo concluído', tone: 'closed' }
  return { label: 'Diagnóstico', tone: 'error' }
}
function RuntimeTranscriptDialog({ item, flowName, projectName, onClose }: { item: RuntimeSessionSummary; flowName: string; projectName: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const events = useRuntimeHistory(item.id)
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.showModal()
    element.querySelector<HTMLButtonElement>('.atendimento-transcript-close')?.focus()
    return () => { if (element.open) element.close(); if (previous?.isConnected) previous.focus() }
  }, [])
  const status = runtimeState(item)
  const turnEvents = (events.data ?? []).filter(event => event.text !== null)
  const recognizedCount = turnEvents.filter(event => event.recognition?.intent).length
  const fallbackCount = turnEvents.length - recognizedCount
  return <dialog ref={dialog} className="atendimento-transcript" aria-labelledby="transcript-title" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="atendimento-transcript-heading"><div><span className="atendimento-transcript-kicker">HISTÓRICO · RUNTIME BACKEND</span><h2 id="transcript-title">{flowName}</h2><p>{projectName} · versão {item.versionRevision} · estado {status.label}</p></div><button type="button" className="atendimento-transcript-close" aria-label="Fechar conversa" onClick={onClose}>×</button></div>
    <div className="atendimento-transcript-summary" aria-label="Resumo NLU da conversa">
      {events.isPending ? <span>Carregando resumo NLU...</span> : turnEvents.length > 0 ? <>
        <span><strong>{turnEvents.length}</strong> {turnEvents.length === 1 ? 'turno' : 'turnos'}</span>
        <span><strong>{recognizedCount}</strong> {recognizedCount === 1 ? 'intenção reconhecida' : 'intenções reconhecidas'}</span>
        <span><strong>{fallbackCount}</strong> {fallbackCount === 1 ? 'fallback' : 'fallbacks'}</span>
      </> : <span>Nenhum turno de usuário registrado.</span>}
    </div>
    <p className="atendimento-transcript-notice">Histórico de execução do runtime local com classificação NLU.</p>
    {events.isPending ? <div className="atendimento-skeleton-chat" role="status" aria-label="Carregando eventos..."><div className="atendimento-skeleton-bubble" /><div className="atendimento-skeleton-bubble user" /><div className="atendimento-skeleton-bubble" /></div> : events.isError ? <div className="atendimento-transcript-status" role="alert">Não foi possível carregar os eventos. <button type="button" className="text-link" onClick={() => void events.refetch()}>Tentar novamente</button></div> : <ol className="atendimento-chat">{events.data.flatMap(event => [
      ...(event.text !== null ? [{ id: `${event.revision}:user`, role: 'user' as const, text: event.text, nodeId: null, recognition: event.recognition ?? null }] : []),
      ...event.outputs.map((output, index) => ({ id: `${event.revision}:bot:${index}`, role: 'bot' as const, text: output.text, nodeId: output.nodeId, recognition: null })),
      ...event.diagnostics.map((diagnostic, index) => ({ id: `${event.revision}:diagnostic:${index}`, role: 'diagnostic' as const, text: `${diagnostic.code}${diagnostic.elementId ? ` · nó ${diagnostic.elementId}` : ''}`, nodeId: diagnostic.elementId, recognition: null })),
    ]).map(message => <li key={message.id} className={`atendimento-chat-message atendimento-chat-${message.role}`}>
      <span className="atendimento-chat-role">{message.role === 'user' ? 'Usuário' : message.role === 'diagnostic' ? 'Diagnóstico' : 'Runtime'}</span><div className={`atendimento-chat-bubble${message.role === 'diagnostic' ? ' atendimento-chat-diagnostic' : ''}`}>{message.text}</div>{message.role === 'user' && message.recognition && <TranscriptRecognition recognition={message.recognition} />}{message.nodeId && <span className="runtime-message-node">Nó {message.nodeId}</span>}
    </li>)}</ol>}
    <div className="atendimento-transcript-footer">Versão {item.versionId} · {item.sessionStatus === 'CLOSED' ? 'Sessão encerrada' : `Sessão ${item.state === 'WAITING' ? 'aguardando entrada' : item.state.toLowerCase()}`}</div>
  </dialog>
}

function BrowserTranscriptDialog({ item, flowName, projectName, onClose }: { item: LocalTestConversation; flowName: string; projectName: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const messages = useLocalTestMessages(item.id)
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.showModal()
    element.querySelector<HTMLButtonElement>('.atendimento-transcript-close')?.focus()
    return () => { if (element.open) element.close(); if (previous?.isConnected) previous.focus() }
  }, [])
  return <dialog ref={dialog} className="atendimento-transcript" aria-labelledby="transcript-title" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="atendimento-transcript-heading"><div><span className="atendimento-transcript-kicker">HISTÓRICO · SIMULAÇÃO DO NAVEGADOR</span><h2 id="transcript-title">{flowName}</h2><p>{projectName} · {formatOpenedAt(item.openedAt)}</p></div><button type="button" className="atendimento-transcript-close" aria-label="Fechar conversa" onClick={onClose}>×</button></div>
    {item.canvasDirty && <p className="atendimento-transcript-notice">Este teste usou alterações não salvas no canvas.</p>}
    {messages.isPending ? <div className="atendimento-skeleton-chat" role="status" aria-label="Carregando mensagens..."><div className="atendimento-skeleton-bubble" /><div className="atendimento-skeleton-bubble user" /><div className="atendimento-skeleton-bubble" /></div> : messages.isError ? <div className="atendimento-transcript-status" role="alert">Não foi possível carregar as mensagens. <button type="button" className="text-link" onClick={() => void messages.refetch()}>Tentar novamente</button></div> : messages.data.length === 0 ? <p className="atendimento-transcript-status">Nenhuma mensagem registrada nesta conversa.</p> : <ol className="atendimento-chat">{messages.data.map(message => <li key={message.id} className={`atendimento-chat-message atendimento-chat-${message.role}`}><span className="atendimento-chat-role">{message.role === 'user' ? 'Usuário' : 'Assistente'}</span>{message.text && <div className="atendimento-chat-bubble">{message.text}</div>}{!!message.options?.length && <ul className="atendimento-chat-options" aria-label="Opções apresentadas">{message.options.map(option => <li key={option.id}>{option.label}</li>)}</ul>}</li>)}</ol>}
    <div className="atendimento-transcript-footer">Histórico somente para leitura · {conversationStateLabel(item.state)}</div>
  </dialog>
}

export function AtendimentosPage() {
  const [filter, setFilter] = useState<AtendimentoFilterValue>(emptyAtendimentoFilter)
  const [sourceFilter, setSourceFilter] = useState<'all' | 'runtime' | 'browser'>('all')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<AtendimentoEntry | null>(null)
  const overview = useSimulationOverview(filter)
  const portfolios = overview.data?.portfolios ?? []
  const projects = new Map(overview.data?.projects.map(item => [item.id, item.name]) ?? [])
  const flows = new Map(overview.data?.flows.map(item => [item.id, item.name]) ?? [])
  const runtimeEntries: AtendimentoEntry[] = filterByAtendimentoDate(overview.data?.runtimeSessions ?? [], filter).map(item => ({ kind: 'runtime' as const, item }))
  const browserEntries: AtendimentoEntry[] = filterByAtendimentoDate(overview.data?.conversations ?? [], filter).map(item => ({ kind: 'browser' as const, item }))
  const allEntries: AtendimentoEntry[] = sourceFilter === 'runtime' ? runtimeEntries : sourceFilter === 'browser' ? browserEntries : [...runtimeEntries, ...browserEntries]
  const entries = allEntries.sort((a, b) => Date.parse(b.item.openedAt) - Date.parse(a.item.openedAt) || b.item.id.localeCompare(a.item.id))
  const selectedItem = selected ? entries.find(entry => entry.kind === selected.kind && entry.item.id === selected.item.id) : null
  const result = { content: entries.slice(page * 20, page * 20 + 20), page, size: 20, totalElements: entries.length, totalPages: Math.ceil(entries.length / 20) }
  const portfolioNames = new Map(portfolios.map(item => [item.id, item.name]))
  const totalAll = runtimeEntries.length + browserEntries.length

  return <AppShell workspaceClassName="portfolios-workspace atendimento-workspace" footer={<CatalogFooter />}>
    <div className="atendimento-page-heading"><div><p className="eyebrow">CONVERSAS</p><h1>Atendimentos<span>.</span></h1><p className="muted">Acompanhe conversas do runtime e do navegador.</p></div></div>
    <AtendimentoFilter value={filter} onChange={value => { setFilter(value); setPage(0); setSelected(null) }} />
    {overview.isPending ? <div className="panel" role="status">Carregando atendimentos...</div> : overview.isError ? <div className="panel"><p role="alert">Não foi possível carregar todos os atendimentos. Nenhum resultado parcial foi exibido.</p><button type="button" className="text-link" onClick={() => void overview.refetch()}>Tentar novamente</button></div> : !isAtendimentoDateRangeValid(filter) ? <div className="panel">Ajuste o intervalo de data e hora acima para listar as conversas.</div> : totalAll === 0 ? <div className="panel empty"><EmptyIcon /><h2>Nenhum atendimento encontrado</h2><p className="muted">As conversas dos testes dos fluxos aparecerão aqui.</p></div> : <>
      <div className="atendimento-list-heading"><div><h2>Conversas</h2><p className="muted">Selecione um atendimento para consultar o histórico.</p></div><div className="atendimento-list-controls"><div className="atendimento-source-pills" role="group" aria-label="Filtrar por origem"><button type="button" className={`atendimento-pill${sourceFilter === 'all' ? ' atendimento-pill-active' : ''}`} onClick={() => { setSourceFilter('all'); setPage(0); setSelected(null) }}>Todos ({totalAll})</button><button type="button" className={`atendimento-pill${sourceFilter === 'runtime' ? ' atendimento-pill-active' : ''}`} onClick={() => { setSourceFilter('runtime'); setPage(0); setSelected(null) }}>Runtime ({runtimeEntries.length})</button><button type="button" className={`atendimento-pill${sourceFilter === 'browser' ? ' atendimento-pill-active' : ''}`} onClick={() => { setSourceFilter('browser'); setPage(0); setSelected(null) }}>Navegador ({browserEntries.length})</button></div><span className="atendimento-count">{entries.length} {entries.length === 1 ? 'atendimento' : 'atendimentos'}</span></div></div>
      {entries.length === 0 ? <div className="panel empty"><h2>Nenhum atendimento nesta origem</h2><p className="muted">Altere o filtro acima para visualizar outras conversas.</p></div> : <div className="atendimento-layout"><div><ul className="atendimento-list">{result.content.map(entry => {
        const item = entry.item
        const projectName = projects.get(item.projectId) ?? portfolioNames.get(overview.data?.projects.find(project => project.id === item.projectId)?.portfolioId ?? '') ?? `Projeto ${item.projectId}`
        const flowName = flows.get(item.flowId)

        return <li key={`${entry.kind}:${item.id}`}><button type="button" className={`atendimento-card atendimento-card-${entry.kind}${selected?.kind === entry.kind && selected.item.id === item.id ? ' atendimento-card-selected' : ''}`} aria-label={`Atendimento ${entry.kind === 'runtime' ? 'do runtime' : 'do navegador'}: ${projectName}. Abertura: ${formatOpenedAt(item.openedAt)}${item.closedAt ? `. Finalização: ${formatOpenedAt(item.closedAt)}` : ''}.`} aria-haspopup="dialog" onClick={() => setSelected(entry)}>
          <div className="atendimento-card-top"><span className={`atendimento-card-icon atendimento-card-icon-${entry.kind}`} aria-hidden="true">{entry.kind === 'runtime' ? '▶' : '☏'}</span><div className="atendimento-card-title"><strong>{projectName}</strong>{flowName && <span className="atendimento-card-flow">{flowName}</span>}<div className="atendimento-card-dates"><span><b>Abertura</b>{formatOpenedAt(item.openedAt)}</span></div></div></div>
          <div className="atendimento-card-bottom"><span className={`atendimento-origin-tag atendimento-origin-${entry.kind}`}>{entry.kind === 'runtime' ? `Runtime · Versão ${entry.item.versionRevision}` : 'Navegador'}</span>{item.closedAt && <span className="atendimento-card-finalized"><b>Finalização</b><span>{formatOpenedAt(item.closedAt)}</span></span>}</div>
        </button></li>
      })}</ul><Pagination result={result} page={page} onChange={next => { setSelected(null); setPage(next) }} /></div>
        {selectedItem?.kind === 'runtime' && <RuntimeTranscriptDialog key={`runtime:${selectedItem.item.id}`} item={selectedItem.item} flowName={flows.get(selectedItem.item.flowId) ?? `Fluxo ${selectedItem.item.flowId}`} projectName={projects.get(selectedItem.item.projectId) ?? `Projeto ${selectedItem.item.projectId}`} onClose={() => setSelected(null)} />}
        {selectedItem?.kind === 'browser' && <BrowserTranscriptDialog key={`browser:${selectedItem.item.id}`} item={selectedItem.item} flowName={flows.get(selectedItem.item.flowId) ?? `Fluxo ${selectedItem.item.flowId}`} projectName={projects.get(selectedItem.item.projectId) ?? `Projeto ${selectedItem.item.projectId}`} onClose={() => setSelected(null)} />}
      </div>}
    </>}
  </AppShell>
}
