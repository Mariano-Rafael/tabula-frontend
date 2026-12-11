import { useEffect, useRef, useState } from 'react'
import { Button } from '../../shared/ui/button'
import { request, errorMessage } from '../../shared/api/client'
import { useBeforeUnload } from 'react-router'
import { chooseOption, createSession, sendMessage, type ChatMessage, type RuntimeEdge, type RuntimeNode, type Session } from './localRuntime'

export function LocalChat({ nodes, edges, initialContext, flowId, versionId, versionRevision, canvasDirty, ready, onPersistencePending, showButton = true }: { nodes: RuntimeNode[]; edges: RuntimeEdge[]; initialContext?: Record<string, unknown>; flowId: string; versionId: string | null; versionRevision: number | null; canvasDirty: boolean; ready: boolean; onPersistencePending: (pending: boolean) => void; showButton?: boolean }) {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [input, setInput] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const pending = useRef<(() => Promise<void>) | null>(null)
  const conversation = useRef<string | null>(null)
  const graph = useRef<{ nodes: RuntimeNode[]; edges: RuntimeEdge[] } | null>(null)
  const busy = useRef(false)
  useBeforeUnload(event => { if (pending.current || busy.current) { event.preventDefault(); event.returnValue = '' } })

  async function persist(operation: () => Promise<void>) {
    if (busy.current) return
    pending.current = operation
    busy.current = true
    setSaving(true)
    onPersistencePending(true)
    setSaveError(null)
    try { await operation(); pending.current = null; onPersistencePending(false) }
    catch (error) { setSaveError(errorMessage(error)) }
    finally { busy.current = false; setSaving(false) }
  }

  async function saveMessages(id: string, all: ChatMessage[], from: number) {
    for (let i = from; i < all.length; i++) {
      const message = all[i]
      await request<void>(`/local-test-conversations/${encodeURIComponent(id)}/messages`, {
        method: 'POST', body: JSON.stringify({ ...message, sequence: i + 1 }),
      })
    }
  }

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [session?.messages])

  function start() {
    if (busy.current || pending.current) return
    const id = crypto.randomUUID()
    const snapshot = { nodes: structuredClone(nodes), edges: structuredClone(edges) }
    const next = createSession(snapshot.nodes, snapshot.edges, initialContext)
    graph.current = snapshot
    conversation.current = id
    setSession(next)
    setInput('')
    const create = { id, flowId, versionId, versionRevision, canvasDirty }
    void persist(async () => {
      const flow = await request<{ projectId: string }>(`/flows/${encodeURIComponent(flowId)}`)
      await request(`/projects/${encodeURIComponent(flow.data.projectId)}/local-test-conversations`, { method: 'POST', body: JSON.stringify(create) })
      await saveMessages(id, next.messages, 0)
    })
  }

  function toggle() {
    if (!open) {
      setOpen(true)
      if (!session) start()
    } else setOpen(false)
  }

  async function reset() {
    if (busy.current || pending.current) return
    const old = conversation.current
    if (old) {
      await persist(async () => { await request(`/local-test-conversations/${encodeURIComponent(old)}/close`, { method: 'POST' }) })
      if (pending.current) return
    }
    start()
    inputRef.current?.focus()
  }

  function saveNext(next: Session) {
    if (!session || !conversation.current || busy.current || pending.current) return
    const id = conversation.current
    const from = session.messages.length
    setSession(next)
    void persist(() => saveMessages(id, next.messages, from))
  }

  function finish() {
    const id = conversation.current
    if (!id || busy.current || pending.current) return
    void persist(async () => {
      await request(`/local-test-conversations/${encodeURIComponent(id)}/close`, { method: 'POST' })
      conversation.current = null
      graph.current = null
      setSession(null)
      setOpen(false)
    })
  }

  function send() {
    const text = input.trim()
    if (!text || !session || !graph.current || busy.current || pending.current) return
    saveNext(sendMessage(session, graph.current.nodes, graph.current.edges, text))
    setInput('')
  }

  function choose(optionId: string) {
    if (!session || !graph.current || busy.current || pending.current) return
    const current = session.messages.at(-1)
    const label = current?.options?.find(option => option.id === optionId)?.label
    if (!label) return
    const selected = { ...session, messages: [...session.messages, { id: crypto.randomUUID(), role: 'user' as const, text: label }] }
    saveNext(chooseOption(selected, graph.current.nodes, graph.current.edges, optionId))
  }

  const hasMessages = (session?.messages.length ?? 0) > 0

  return <>
    {showButton && <button type="button" className="local-chat-fab" aria-label={open ? 'Fechar teste do fluxo' : 'Testar fluxo no chat'} aria-pressed={open} disabled={!ready} onClick={toggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.4 8.6 8.6 0 0 1-3.8-.9L3 20l1-5.6a8.4 8.4 0 1 1 17-2.9Z" /><path d="M8 10h8M8 13h5" /></svg>
      <span className="local-chat-fab-label">Testar</span>
    </button>}
    {open && <section className="local-chat-panel" aria-label="Teste do fluxo">
      <header className="local-chat-header">
        <div><span className="local-chat-title">Testar fluxo</span><span className="local-chat-subtitle">Simulação local · histórico salvo</span></div>
        <div className="local-chat-actions">
          <Button type="button" variant="outline" className="local-chat-btn" onClick={() => void reset()} disabled={saving || !!saveError} title="Reiniciar a conversa">Reiniciar</Button>
          <Button type="button" variant="outline" className="local-chat-btn" onClick={finish} disabled={saving || !!saveError}>Encerrar</Button>
          <button type="button" className="local-chat-close" aria-label="Fechar teste do fluxo" onClick={() => setOpen(false)}>×</button>
        </div>
      </header>
      {saving && <p role="status">Salvando conversa...</p>}
      {saveError && <div role="alert">Não foi possível salvar a conversa. {saveError} <Button type="button" onClick={() => { if (pending.current) void persist(pending.current) }}>Tentar novamente</Button></div>}
      <div ref={scrollRef} className="local-chat-messages">
        {!hasMessages && <p className="local-chat-empty">Marque um nó como <strong>nó de início</strong> (ou deixe um único nó sem conexão de entrada) e envie uma mensagem para testar o fluxo.</p>}
        {session?.messages.map(message => <div key={message.id} className={`local-chat-message local-chat-message-${message.role}`}>
          <p className="local-chat-bubble">{message.text}</p>
          {message.options && <div className="local-chat-options">{message.options.map(option => <button type="button" key={option.id} className="local-chat-option" disabled={saving || !!saveError} onClick={() => choose(option.id)}>{option.label}</button>)}</div>}
        </div>)}
      </div>
      <form className="local-chat-input" onSubmit={event => { event.preventDefault(); send() }}>
        <input ref={inputRef} value={input} onChange={event => setInput(event.target.value)} placeholder="Digite sua mensagem..." aria-label="Mensagem para testar o fluxo" autoComplete="off" />
        <Button type="submit" className="local-chat-btn" disabled={!input.trim() || saving || !!saveError}>Enviar</Button>
      </form>
    </section>}
  </>
}
