import { useEffect, useRef, useState } from 'react'
import { useBeforeUnload } from 'react-router'
import { ApiError, errorMessage } from '../../shared/api/client'
import { Button } from '../../shared/ui/button'
import { getRuntimeSession, prepareRuntimeClose, prepareRuntimeSession, prepareRuntimeTurn, runtimeErrorDiagnostics, type RuntimeCanvas, type RuntimeDiagnostic, type RuntimeIntent, type RuntimeSession } from './runtimeClient'

type Bubble = { id: string; role: 'user' | 'bot'; text: string; nodeId?: string }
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
  UNSUPPORTED_GENERATIVE: 'Respostas generativas ainda não são executadas pelo runtime.',
  UNSUPPORTED_VARIABLES: 'O runtime só aceita as variáveis de contexto suportadas pelo motor.',
}

function outputBubbles(session: RuntimeSession, prefix: string): Bubble[] {
  return session.outputs.map((output, index) => ({ id: `${prefix}:${index}:${output.nodeId}`, role: 'bot', text: output.text, nodeId: output.nodeId }))
}

function diagnosticsText(diagnostics: RuntimeDiagnostic[]) {
  return diagnostics.map(item => `${diagnosticText[item.code] ?? `Diagnóstico: ${item.code}`}${item.elementId ? ` (nó ${item.elementId})` : ''}`).join(' ')
}

export function RuntimeChat({ projectId, flowId, versionId, versionRevision, canvas, ready, onPendingChange, showButton = true }: {
  projectId: string | null
  flowId: string
  versionId: string | null
  versionRevision: number | null
  canvas: RuntimeCanvas | null
  ready: boolean
  onPendingChange: (pending: boolean) => void
  showButton?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<RuntimeSession | null>(null)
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
  useBeforeUnload(event => { if (pending.current || busyRef.current) { event.preventDefault(); event.returnValue = '' } })

  useEffect(() => { if (open && session?.state === 'WAITING' && session.sessionStatus === 'OPEN' && !busy) inputRef.current?.focus() }, [open, session?.state, session?.sessionStatus, busy])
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
        ? diagnosticsText(receivedDiagnostics)
        : errorMessage(cause))
      return false
    } finally {
      busyRef.current = false
      setBusy(false)
      onPendingChangeRef.current(!!pending.current)
    }
  }

  function start() {
    if (!ready || !projectId || !versionId || versionRevision === null || !canvas || busyRef.current || pending.current) return
    setSession(null); setMessages([]); setInput(''); setDiagnostics([]); setError(null); setPendingText(null)
    let intent: RuntimeIntent
    try {
      intent = prepareRuntimeSession({ projectId, flowId, versionId, revision: versionRevision, canvas: structuredClone(canvas) }, crypto.randomUUID())
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível preparar a sessão.'); return }
    void run({ kind: 'open', intent, apply: opened => { setSession(opened); setMessages(outputBubbles(opened, `open:${opened.revision}`)) } })
  }

  async function reconcile() {
    if (!session || busyRef.current) return
    busyRef.current = true; setBusy(true); onPendingChangeRef.current(true); setError(null)
    try {
      const { data } = await getRuntimeSession(session.id)
      setSession(data)
      const reconstructed: Bubble[] = []
      for (const event of data.history) {
        if (event.text !== null) reconstructed.push({ id: `runtime:${event.revision}:user`, role: 'user', text: event.text })
        reconstructed.push(...event.outputs.map((output, index) => ({ id: `runtime:${event.revision}:bot:${index}:${output.nodeId}`, role: 'bot' as const, text: output.text, nodeId: output.nodeId })))
      }
      setMessages(reconstructed)
      setDiagnostics(data.diagnostics)
      if (pending.current?.kind === 'turn') {
        const wasCommitted = data.history.some(event => event.revision === (pending.current?.baseRevision ?? 0) + 1 && event.text === pending.current?.text)
        if (wasCommitted) pending.current = null
        else if (data.revision !== pending.current.baseRevision) pending.current = null
        else { setError('O servidor ainda não confirmou este turno. Você pode reenviar a mesma solicitação.'); return }
      } else if (pending.current?.kind === 'close') {
        if (data.sessionStatus === 'CLOSED') pending.current = null
        else if (data.revision !== pending.current.baseRevision) pending.current = null
        else { setError('O servidor ainda não confirmou o encerramento. Você pode reenviar a mesma solicitação.'); return }
      }
      if (!pending.current) { setPendingText(null); setError(null) }
      else setError('A abertura ainda não foi confirmada. Reenvie a mesma solicitação para consultar o resultado idempotente.')
    } catch (cause) { setError(errorMessage(cause)) }
    finally { busyRef.current = false; setBusy(false); onPendingChangeRef.current(!!pending.current) }
  }

  function send() {
    const text = input.trim()
    if (!text || !session || session.state !== 'WAITING' || session.sessionStatus !== 'OPEN' || busyRef.current || pending.current) return
    let intent: RuntimeIntent
    try { intent = prepareRuntimeTurn(session.id, session.revision, text, crypto.randomUUID()) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Mensagem inválida.'); return }
    setPendingText(text); setInput('')
    void run({ kind: 'turn', intent, text, baseRevision: session.revision, apply: updated => { setSession(updated); setMessages(previous => [...previous, { id: `turn:${updated.revision}:user`, role: 'user', text }, ...outputBubbles(updated, `turn:${updated.revision}`)]) } })
  }

  function closeSession() {
    if (!session || session.sessionStatus !== 'OPEN' || busyRef.current || pending.current) return
    let intent: RuntimeIntent
    try { intent = prepareRuntimeClose(session.id, session.revision, crypto.randomUUID()) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível preparar o encerramento.'); return }
    void run({ kind: 'close', intent, baseRevision: session.revision, apply: closed => setSession(closed) })
  }

  const waiting = session?.state === 'WAITING' && session.sessionStatus === 'OPEN'
  const canRetry = !!pending.current && !busy && !diagnostics.length
  const nluNotice = <p className="runtime-chat-notice">NLP ainda não conectado: condições de intenção e entidade não serão reconhecidas. Use condições booleanas, de contexto e fallbacks no teste.</p>

  return <>
    {showButton && <button type="button" className="local-chat-fab" aria-label={open ? 'Fechar teste do fluxo' : 'Testar versão salva no runtime'} aria-pressed={open} disabled={!ready && !session} title={!ready && !session ? 'Salve a versão antes de iniciar o runtime.' : 'Executar no backend'} onClick={() => { if (open) setOpen(false); else { setOpen(true); if (!session) start() } }}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.6 8.6 0 0 1-3.8-.9L3 20l1-5.6a8.4 8.4 0 1 1 17-2.9Z" /><path d="M8 10h8M8 13h5" /></svg><span className="local-chat-fab-label">Testar</span>
    </button>}
    {open && <section className="local-chat-panel runtime-chat-panel" aria-label="Teste de runtime local">
      <header className="local-chat-header"><div><span className="local-chat-title">Runtime local</span><span className="local-chat-subtitle">Sessão persistida no backend · versão {versionId?.slice(0, 8) ?? 'indisponível'}</span></div><div className="local-chat-actions">{session?.sessionStatus === 'CLOSED' && <Button type="button" variant="outline" className="local-chat-btn" disabled={!ready || busy || !!pending.current} onClick={() => { setSession(null); setMessages([]); setDiagnostics([]); setError(null); start() }}>Novo teste</Button>}{session?.sessionStatus === 'OPEN' && <Button type="button" variant="outline" className="local-chat-btn" disabled={busy || !!pending.current} onClick={closeSession}>Encerrar</Button>}<button type="button" className="local-chat-close" aria-label="Fechar teste do fluxo" onClick={() => setOpen(false)}>×</button></div></header>
      {nluNotice}
      {session?.sessionStatus === 'CLOSED' && <p className="runtime-chat-status">Sessão encerrada.</p>}
      {session?.state === 'FINISHED' && <p className="runtime-chat-status">O fluxo chegou ao fim. Encerre a sessão para finalizar o atendimento.</p>}
      {(diagnostics.length > 0 || error) && <div className="runtime-chat-error" role="alert">{error ?? diagnosticsText(diagnostics)}{pending.current?.kind === 'turn' || pending.current?.kind === 'close' ? <Button type="button" variant="outline" className="local-chat-btn" disabled={busy} onClick={() => void reconcile()}>Consultar estado</Button> : null}{canRetry && <Button type="button" className="local-chat-btn" onClick={() => { if (pending.current) void run(pending.current) }}>Reenviar mesma solicitação</Button>}{session && !waiting && session.sessionStatus === 'OPEN' && !busy && !pending.current && <Button type="button" variant="outline" className="local-chat-btn" onClick={closeSession}>Encerrar sessão</Button>}{!session && !pending.current && !busy && <Button type="button" variant="outline" className="local-chat-btn" onClick={start}>Tentar novamente</Button>}</div>}
      {busy && <p role="status" className="runtime-chat-status">Aguardando confirmação do backend...</p>}
      <div ref={scrollRef} className="local-chat-messages">
        {!session && !pending.current && !busy && <p className="local-chat-empty">Salve a versão do fluxo e configure um nó inicial para começar a simulação.</p>}
        {messages.map(message => <div key={message.id} className={`local-chat-message local-chat-message-${message.role}`}><p className="local-chat-bubble">{message.text}</p></div>)}
        {pendingText && <div className="local-chat-message local-chat-message-user"><p className="local-chat-bubble">{pendingText}</p></div>}
      </div>
      <form className="local-chat-input" onSubmit={event => { event.preventDefault(); send() }}><input ref={inputRef} value={input} onChange={event => setInput(event.target.value)} placeholder={waiting ? 'Digite sua mensagem...' : 'O fluxo não está aguardando entrada'} aria-label="Mensagem para testar o runtime" autoComplete="off" disabled={!waiting || busy || !!pending.current} /><Button type="submit" className="local-chat-btn" disabled={!input.trim() || !waiting || busy || !!pending.current}>Enviar</Button></form>
    </section>}
  </>
}
