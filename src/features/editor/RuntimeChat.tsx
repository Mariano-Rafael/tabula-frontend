import { useEffect, useRef, useState } from 'react'
import { useBeforeUnload } from 'react-router'
import { ApiError, errorMessage } from '../../shared/api/client'
import { Button } from '../../shared/ui/button'
import { getRuntimeSession, prepareRuntimeClose, prepareRuntimeSession, prepareRuntimeTurn, runtimeErrorDiagnostics, type RuntimeCanvas, type RuntimeDiagnostic, type RuntimeIntent, type RuntimeRecognition, type RuntimeSession } from './runtimeClient'

type Bubble = { id: string; role: 'user' | 'bot'; text: string; nodeId?: string; recognition?: RuntimeRecognition | null }
type Pending = { intent: RuntimeIntent; kind: 'open' | 'turn' | 'close'; text?: string; baseRevision?: number; apply: (session: RuntimeSession) => void }

const diagnosticText: Record<string, string> = {
  START_NODE_REQUIRED: 'Marque um nó como início.',
  MULTIPLE_START_NODES: 'Há mais de um nó marcado como início.',
  START_CONDITION_NOT_MET: 'A condição do nó inicial não corresponde ao início da conversa.',
  NO_MATCHING_TRANSITION: 'Nenhuma saída correspondeu e não há fallback configurado nesse nó.',
  STEP_LIMIT_EXCEEDED: 'O fluxo excedeu o limite de avanços automáticos. Verifique possíveis ciclos.',
  UNSUPPORTED_NODE_TYPE: 'O runtime ainda não suporta este tipo de nó.',
  UNSUPPORTED_EDGE_RELATION: 'O runtime não executa relações IBM importadas.',
  UNSUPPORTED_OPEN_NODE: 'O runtime ainda não suporta nós abertos.',
  INVALID_OPEN_NODE: 'Configuração de nó aberto inválida neste nó.',
  UNSUPPORTED_GENERATIVE: 'Respostas generativas ainda não são executadas pelo runtime.',
  INVALID_GENERATIVE: 'Configuração de resposta generativa inválida neste nó.',
  UNSUPPORTED_VARIABLES: 'O runtime só aceita as variáveis de contexto suportadas pelo motor.',
  INVALID_VARIABLE: 'Variável inválida neste nó. Use o padrão $nome (apenas letras sem acento, números e _) e remova variáveis em branco.',
  DUPLICATE_VARIABLE: 'Há variáveis duplicadas neste nó.',
  CONDITION_REQUIRED: 'Configure uma condição de entrada para este nó.',
  UNSUPPORTED_CONDITION: 'Expressão de condição não suportada. Use o padrão $variavel (ex.: $cliente == "ativo").',
  INVALID_CONDITION_IDENTIFIER: 'Nome de intenção ou entidade inválido na condição.',
  MULTIPLE_FALLBACKS: 'Este nó possui mais de uma conexão de fallback.',
}

function outputBubbles(session: RuntimeSession, prefix: string): Bubble[] {
  return session.outputs.map((output, index) => ({ id: `${prefix}:${index}:${output.nodeId}`, role: 'bot', text: output.text, nodeId: output.nodeId }))
}

function nodeTitleById(canvas: RuntimeCanvas | null, elementId: string): string | null {
  if (!canvas || !Array.isArray(canvas.nodes)) return null
  for (const raw of canvas.nodes) {
    if (!raw || typeof raw !== 'object') continue
    const node = raw as { id?: unknown; data?: { label?: unknown } }
    if (node.id === elementId && typeof node.data?.label === 'string' && node.data.label.trim()) {
      return node.data.label.trim()
    }
  }
  return null
}

function diagnosticsText(diagnostics: RuntimeDiagnostic[], canvas: RuntimeCanvas | null = null) {
  return diagnostics.map(item => {
    const base = diagnosticText[item.code] ?? `Diagnóstico: ${item.code}`
    if (!item.elementId) return base
    const title = nodeTitleById(canvas, item.elementId)
    return title ? `${base} (nó "${title}")` : `${base} (nó ${item.elementId})`
  }).join(' ')
}

function formatPercent(score: number | null | undefined) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null
  return `${Math.round(Math.max(0, Math.min(1, score)) * 100)}%`
}

function RecognitionMeta({ recognition }: { recognition: RuntimeRecognition }) {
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

export interface RuntimeTrace {
  currentNodeId: string | null
  visitedNodeIds: string[]
  context: Record<string, unknown>
}

export function RuntimeChat({ projectId, flowId, versionId, versionRevision, canvas, ready, onPendingChange, onTraceChange, showButton = true }: {
  projectId: string | null
  flowId: string
  versionId: string | null
  versionRevision: number | null
  canvas: RuntimeCanvas | null
  ready: boolean
  onPendingChange: (pending: boolean) => void
  onTraceChange?: (trace: RuntimeTrace | null) => void
  showButton?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [showVars, setShowVars] = useState(false)
  const [session, setSession] = useState<RuntimeSession | null>(null)
  const [visitedPath, setVisitedPath] = useState<string[]>([])
  const [messages, setMessages] = useState<Bubble[]>([])
  const [input, setInput] = useState('')
  const [pendingText, setPendingText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostic[]>([])
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pending = useRef<Pending | null>(null)
  const busyRef = useRef(false)
  const onPendingChangeRef = useRef(onPendingChange)
  onPendingChangeRef.current = onPendingChange
  const onTraceChangeRef = useRef(onTraceChange)
  onTraceChangeRef.current = onTraceChange
  useBeforeUnload(event => { if (pending.current || busyRef.current) { event.preventDefault(); event.returnValue = '' } })

  useEffect(() => {
    if (!open || !session) {
      onTraceChangeRef.current?.(null)
      return
    }
    onTraceChangeRef.current?.({
      currentNodeId: visitedPath.at(-1) ?? null,
      visitedNodeIds: visitedPath,
      context: session.context ?? {},
    })
  }, [open, session, visitedPath])
  useEffect(() => () => { onTraceChangeRef.current?.(null) }, [])

  useEffect(() => { if (open && (session ? session.state === 'WAITING' && session.sessionStatus === 'OPEN' : ready) && !busy) inputRef.current?.focus() }, [open, session, ready, busy])
  useEffect(() => { const element = scrollRef.current; if (element) element.scrollTop = element.scrollHeight }, [messages, pendingText, error])

  async function run(operation: Pending): Promise<boolean> {
    if (busyRef.current || pending.current && pending.current !== operation) return false
    pending.current = operation
    busyRef.current = true
    setBusy(true)
    setError(null)
    onPendingChangeRef.current(true)
    try {
      const result = await operation.intent()
      operation.apply(result.data)
      pending.current = null
      setPendingText(null)
      setDiagnostics(result.data.diagnostics)
      return true
    } catch (cause) {
      const receivedDiagnostics = runtimeErrorDiagnostics(cause)
      if (receivedDiagnostics) {
        setDiagnostics(receivedDiagnostics)
        pending.current = null
        setPendingText(null)
      }
      setError(cause instanceof ApiError && cause.status === 422 && receivedDiagnostics
        ? diagnosticsText(receivedDiagnostics, canvas)
        : cause instanceof ApiError && cause.problem?.code === 'RUNTIME_NLU_UNAVAILABLE'
          ? 'Classificador NLU indisponível no backend. Verifique o modelo configurado e tente novamente.'
          : errorMessage(cause))
      return false
    } finally {
      busyRef.current = false
      setBusy(false)
      onPendingChangeRef.current(!!pending.current)
    }
  }

  function start(initialText: string) {
    if (!ready || !projectId || !versionId || versionRevision === null || !canvas || busyRef.current || pending.current) return
    setSession(null); setMessages([]); setDiagnostics([]); setError(null)
    let intent: RuntimeIntent
    try {
      intent = prepareRuntimeSession({ projectId, flowId, versionId, revision: versionRevision, canvas: structuredClone(canvas) }, crypto.randomUUID())
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível preparar a sessão.'); return }
    setPendingText(initialText)
    setInput('')
    void run({
      kind: 'open',
      intent,
      text: initialText,
      apply: opened => {
        setSession(opened)
        setVisitedPath(opened.visited)
        setMessages([{ id: `open:${opened.revision}:user`, role: 'user', text: initialText }, ...outputBubbles(opened, `open:${opened.revision}`)])
      },
    })
  }

  async function reconcile() {
    if (!session || busyRef.current) return
    busyRef.current = true; setBusy(true); onPendingChangeRef.current(true); setError(null)
    try {
      const { data } = await getRuntimeSession(session.id)
      setSession(data)
      const reconstructed: Bubble[] = []
      const reconstructedVisited: string[] = []
      for (const event of data.history) {
        if (event.text !== null) reconstructed.push({ id: `runtime:${event.revision}:user`, role: 'user', text: event.text, recognition: event.recognition ?? null })
        reconstructed.push(...event.outputs.map((output, index) => ({ id: `runtime:${event.revision}:bot:${index}:${output.nodeId}`, role: 'bot' as const, text: output.text, nodeId: output.nodeId })))
        reconstructedVisited.push(...event.visited)
      }
      setMessages(reconstructed)
      setVisitedPath(reconstructedVisited)
      setDiagnostics(data.diagnostics)
      if (pending.current?.kind === 'turn') {
        const wasCommitted = data.history.some(event => event.revision === (pending.current?.baseRevision ?? 0) + 1 && event.text === pending.current?.text)
        if (wasCommitted) pending.current = null
        else if (data.revision !== pending.current.baseRevision) pending.current = null
        else { setError('O servidor ainda não confirmou este turno. Você pode reenviar a mesma solicitação.'); return }
      } else if (pending.current?.kind === 'close') {
        if (data.sessionStatus === 'CLOSED') {
          pending.current = null
          setSession(null); setVisitedPath([]); setMessages([]); setDiagnostics([]); setPendingText(null); setError(null)
          return
        }
        else if (data.revision !== pending.current.baseRevision) pending.current = null
        else { setError('O servidor ainda não confirmou o encerramento. Você pode reenviar a mesma solicitação.'); return }
      }
      if (!pending.current) { setPendingText(null); setError(null) }
      else setError('A abertura ainda não foi confirmada. Reenvie a mesma solicitação para consultar o resultado idempotente.')
    } catch (cause) { setError(errorMessage(cause)) }
    finally { busyRef.current = false; setBusy(false); onPendingChangeRef.current(!!pending.current) }
  }

  function send(explicitText?: string) {
    const text = (explicitText ?? input).trim()
    if (!text || busyRef.current || pending.current) return
    if (!session) {
      start(text)
      return
    }
    if (session.state !== 'WAITING' || session.sessionStatus !== 'OPEN') return
    let intent: RuntimeIntent
    try { intent = prepareRuntimeTurn(session.id, session.revision, text, crypto.randomUUID()) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Mensagem inválida.'); return }
    setPendingText(text)
    if (explicitText === undefined) setInput('')
    void run({ kind: 'turn', intent, text, baseRevision: session.revision, apply: updated => { setSession(updated); setVisitedPath(previous => [...previous, ...updated.visited]); setMessages(previous => [...previous, { id: `turn:${updated.revision}:user`, role: 'user', text, recognition: updated.recognition ?? null }, ...outputBubbles(updated, `turn:${updated.revision}`)]) } })
  }

  function closeSession() {
    if (!session || session.sessionStatus !== 'OPEN' || busyRef.current || pending.current) return
    let intent: RuntimeIntent
    try { intent = prepareRuntimeClose(session.id, session.revision, crypto.randomUUID()) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível preparar o encerramento.'); return }
    void run({
      kind: 'close',
      intent,
      baseRevision: session.revision,
      apply: () => {
        setSession(null)
        setVisitedPath([])
        setMessages([])
        setInput('')
        setDiagnostics([])
        setError(null)
        setPendingText(null)
      },
    })
  }

  const waiting = session?.state === 'WAITING' && session.sessionStatus === 'OPEN'
  const canStart = !session && ready && !!projectId && !!versionId && versionRevision !== null && !!canvas
  const canSend = waiting || canStart
  const canRetry = !!pending.current && !busy && !diagnostics.length
  const nluNotice = <p className="runtime-chat-notice">NLU local ativo: intenções e entidades da biblioteca do projeto são avaliadas pelo backend a cada turno.</p>

  return <>
    {showButton && <button type="button" className="local-chat-fab" aria-label={open ? 'Fechar teste do fluxo' : 'Testar versão salva no runtime'} aria-pressed={open} disabled={!ready && !session} title={!ready && !session ? 'Salve a versão antes de iniciar o runtime.' : 'Executar no backend'} onClick={() => setOpen(current => !current)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.6 8.6 0 0 1-3.8-.9L3 20l1-5.6a8.4 8.4 0 1 1 17-2.9Z" /><path d="M8 10h8M8 13h5" /></svg><span className="local-chat-fab-label">Testar</span>
    </button>}
    {open && <section className="local-chat-panel runtime-chat-panel" aria-label="Teste de runtime local">
      <header className="local-chat-header"><div><span className="local-chat-title">Runtime local</span><span className="local-chat-subtitle">Sessão persistida no backend · versão {versionId?.slice(0, 8) ?? 'indisponível'}</span></div><div className="local-chat-actions">{session && <button type="button" className={`runtime-vars-toggle${showVars ? ' is-active' : ''}`} aria-pressed={showVars} title="Ver variáveis ao vivo" onClick={() => setShowVars(prev => !prev)}>$</button>}{session?.sessionStatus === 'OPEN' && <Button type="button" variant="outline" className="local-chat-btn" disabled={busy || !!pending.current} onClick={closeSession}>Encerrar</Button>}<button type="button" className="local-chat-close" aria-label="Fechar teste do fluxo" onClick={() => setOpen(false)}>×</button></div></header>
      {showVars && session && <div className="runtime-live-vars" aria-label="Variáveis ao vivo">
        <div className="runtime-live-vars-head"><span>Variáveis de contexto</span><span>{Object.keys(session.context ?? {}).length}</span></div>
        {Object.keys(session.context ?? {}).length === 0 ? <p className="runtime-live-vars-empty">Nenhuma variável definida nesta sessão.</p> : <dl>{Object.entries(session.context ?? {}).map(([key, val]) => <div key={key}><dt>${key.replace(/^\$/, '')}</dt><dd>{typeof val === 'string' ? val || '""' : JSON.stringify(val)}</dd></div>)}</dl>}
      </div>}
      {nluNotice}
      {session?.state === 'FINISHED' && <p className="runtime-chat-status">O fluxo chegou ao fim. Encerre a sessão para finalizar o atendimento.</p>}
      {(diagnostics.length > 0 || error) && <div className="runtime-chat-error" role="alert">{error ?? diagnosticsText(diagnostics, canvas)}{pending.current?.kind === 'turn' || pending.current?.kind === 'close' ? <Button type="button" variant="outline" className="local-chat-btn" disabled={busy} onClick={() => void reconcile()}>Consultar estado</Button> : null}{canRetry && <Button type="button" className="local-chat-btn" onClick={() => { if (pending.current) void run(pending.current) }}>Reenviar mesma solicitação</Button>}{session && !waiting && session.sessionStatus === 'OPEN' && !busy && !pending.current && <Button type="button" variant="outline" className="local-chat-btn" onClick={closeSession}>Encerrar sessão</Button>}</div>}
      {busy && <p role="status" className="runtime-chat-status">Aguardando confirmação do backend...</p>}
      <div ref={scrollRef} className="local-chat-messages">
        {!session && !pending.current && !busy && <p className="local-chat-empty">{canStart ? 'Envie uma mensagem (ex.: Oi) para iniciar o atendimento.' : 'Salve a versão do fluxo e configure um nó inicial para começar a simulação.'}</p>}
        {messages.map(message => <div key={message.id} className={`local-chat-message local-chat-message-${message.role}`}><p className="local-chat-bubble">{message.text}</p>{message.role === 'user' && message.recognition && <RecognitionMeta recognition={message.recognition} />}</div>)}
        {waiting && !busy && !pending.current && (session?.options?.length ?? 0) > 0 && <div className="local-chat-options" role="group" aria-label="Opções disponíveis">{session?.options?.map(option => <button type="button" key={option.id} className="local-chat-option" onClick={() => send(option.label)}>{option.label}</button>)}</div>}
        {pendingText && <div className="local-chat-message local-chat-message-user"><p className="local-chat-bubble">{pendingText}</p></div>}
      </div>
      <form className="local-chat-input" onSubmit={event => { event.preventDefault(); send() }}><input ref={inputRef} value={input} onChange={event => setInput(event.target.value)} placeholder={canStart ? 'Envie um "Oi" para iniciar...' : waiting ? 'Digite sua mensagem...' : 'O fluxo não está aguardando entrada'} aria-label="Mensagem para testar o runtime" autoComplete="off" disabled={!canSend || busy || !!pending.current} /><Button type="submit" className="local-chat-btn" disabled={!input.trim() || !canSend || busy || !!pending.current}>Enviar</Button></form>
    </section>}
  </>
}
