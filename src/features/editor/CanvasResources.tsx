import { useEffect, useRef, useState } from 'react'
import { Button } from '../../shared/ui/button'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import { useOutsideInspector } from './useOutsideInspector'

export function CanvasResources({ open, panel, variables, modules, editing, onClose, onVariablesChange, onSelectModule }: {
  open: boolean
  panel: 'modules' | 'variables' | 'addVariable'
  variables: Record<string, unknown>
  modules: { id: string; label: string }[]
  editing: boolean
  onClose: () => void
  onVariablesChange: (variables: Record<string, unknown>) => void
  onSelectModule: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const nameInputRef = useRef<HTMLInputElement>(null)
  const confirm = useConfirm()
  const inspectorRef = useOutsideInspector(open, false, onClose, '.canvas-menu')

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (open && panel === 'addVariable') {
      nameInputRef.current?.focus({ preventScroll: true })
    }
  }, [open, panel])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  useEffect(() => {
    setError('')
  }, [panel, open])

  const normalizedInputKey = name.trim().replace(/^\$/, '')
  const existingKeysLower = new Set(Object.keys(variables).map(k => k.trim().replace(/^\$/, '').toLowerCase()))
  const isDuplicate = normalizedInputKey.length > 0 && existingKeysLower.has(normalizedInputKey.toLowerCase())

  function addVariable(event: React.FormEvent) {
    event.preventDefault()
    const key = normalizedInputKey
    if (!key) { setError('Informe o nome da variável.'); return }
    if (!/^[A-Za-z0-9_]{1,128}$/.test(key)) { setError('Use apenas letras, números e _ (ex.: $cliente).'); return }
    if (existingKeysLower.has(key.toLowerCase())) { setError('Já existe uma variável com esse nome.'); return }
    onVariablesChange({ ...variables, [key]: value })
    setName(''); setValue(''); setError('')
  }

  const displayError = error || (isDuplicate ? 'Já existe uma variável com esse nome.' : '')

  const entries = Object.entries(variables)
  const count = panel === 'modules' ? modules.length : entries.length

  const createForm = editing ? <form className="resource-create-card" onSubmit={addVariable}>
    <div className="resource-create-header">
      <span className="resource-create-icon" aria-hidden="true">+</span>
      <div>
        <h4>Adicionar variável</h4>
        <p>Disponível em todos os nós via <code>$nome</code>.</p>
      </div>
    </div>
    <label>Nome da variável de contexto<input ref={nameInputRef} placeholder="$cliente" aria-invalid={displayError ? true : undefined} value={name} onChange={event => { setName(event.target.value); if (error) setError('') }} /></label>
    <label>Valor da variável de contexto<input placeholder="Valor inicial (opcional)" value={value} onChange={event => setValue(event.target.value)} /></label>
    {displayError && <p className="resource-form-error" role="alert">{displayError}</p>}
    <Button type="submit">Adicionar</Button>
  </form> : null

  return <aside
    ref={open ? inspectorRef : undefined}
    className={`canvas-inspector canvas-drawer-left canvas-resources${open ? ' is-open' : ''}`}
    aria-label={panel === 'modules' ? 'Módulos' : 'Variáveis de contexto'}
    aria-hidden={!open || undefined}
    onKeyDown={event => { if (open && event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); onClose() } }}
  >
    <div className="inspector-heading resource-drawer-heading">
      <div>
        <span className="inspector-eyebrow">{panel === 'modules' ? 'ESTRUTURA' : 'VARIÁVEIS GLOBAIS'}</span>
        <div className="resource-title-row">
          <h3>{panel === 'modules' ? 'Módulos' : 'Variáveis de contexto'}</h3>
          <span className="resource-count-pill">{count}</span>
        </div>
      </div>
      <button type="button" className="inspector-close" aria-label="Fechar painel" tabIndex={open ? 0 : -1} onClick={onClose}>×</button>
    </div>

    {panel === 'modules' ? <>
      <p className="inspector-note">Os módulos agrupam nós neste fluxo. Clique em um módulo para selecioná-lo e editar seu título.</p>
      {modules.length === 0 ? <div className="resource-empty">
        <span className="resource-empty-icon" aria-hidden="true">▦</span>
        <p>Nenhum módulo criado.</p>
      </div> : <ul className="canvas-resource-list">{modules.map(module => <li key={module.id}>
        <button type="button" className="resource-module-btn" onClick={() => onSelectModule(module.id)}>
          <span className="resource-module-icon" aria-hidden="true">▦</span>
          <span className="resource-module-name">{module.label}</span>
          <span className="resource-module-arrow" aria-hidden="true">→</span>
        </button>
      </li>)}</ul>}
    </> : <>
      {panel === 'addVariable' && createForm}

      <div className="resource-section-label">
        <span>Variáveis cadastradas</span>
        <span>{entries.length}</span>
      </div>

      {entries.length === 0 ? <div className="resource-empty">
        <span className="resource-empty-icon" aria-hidden="true">{'{}'}</span>
        <p>Nenhuma variável cadastrada.</p>
        <small>Use variáveis globais com <code>$nome</code> nas respostas, condições e expressões JavaScript.</small>
      </div> : <div className="resource-var-list">{entries.map(([key, current]) => {
        const displayName = key.startsWith('$') ? key : `$${key}`
        return <div className="resource-var-card" key={key}>
          <div className="resource-var-card-head">
            <span className="resource-var-token">{displayName}</span>
            <button type="button" className="resource-var-delete" disabled={!editing} aria-label={`Remover ${displayName}`} title={`Remover ${displayName}`} onClick={async () => {
              if (!await confirm(`Remover a variável "${displayName}"?`)) return
              const next = { ...variables }; delete next[key]; onVariablesChange(next)
            }}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M4 6h16M9 6V4h6v2m-9 0 1 14h10l1-14M10 10v6m4-6v6" /></svg>
            </button>
          </div>
          {typeof current === 'string'
            ? <label className="resource-var-field">
                <span className="resource-var-sublabel">Valor inicial</span>
                <input aria-label={displayName} placeholder="Sem valor inicial" value={current} disabled={!editing} onChange={event => onVariablesChange({ ...variables, [key]: event.target.value })} />
              </label>
            : <label className="resource-var-field">
                <span className="resource-var-sublabel">Valor JSON (somente leitura)</span>
                <textarea value={JSON.stringify(current, null, 2)} readOnly aria-label={`Valor JSON de ${displayName}`} />
              </label>}
        </div>
      })}</div>}

      {panel === 'variables' && createForm}
    </>}
  </aside>
}
