import { useEffect, useRef, useState } from 'react'
import { Button } from '../../shared/ui/button'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import type { FlowTemplate } from './flowTemplates'
import { useOutsideInspector } from './useOutsideInspector'

export type ResourcePanelKind = 'modules' | 'variables' | 'addVariable' | 'templates' | 'createTemplate'

export function CanvasResources({
  open,
  panel,
  variables,
  modules,
  templates = [],
  selectedCount = 0,
  totalNodesCount = 0,
  editing,
  onClose,
  onVariablesChange,
  onSelectModule,
  onCreateTemplate,
  onInsertTemplate,
  onDeleteTemplate,
}: {
  open: boolean
  panel: ResourcePanelKind
  variables: Record<string, unknown>
  modules: { id: string; label: string }[]
  templates?: FlowTemplate[]
  selectedCount?: number
  totalNodesCount?: number
  editing: boolean
  onClose: () => void
  onVariablesChange: (variables: Record<string, unknown>) => void
  onSelectModule: (id: string) => void
  onCreateTemplate?: (name: string, description: string, scope: 'selected' | 'all') => void
  onInsertTemplate?: (template: FlowTemplate) => void
  onDeleteTemplate?: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [tplName, setTplName] = useState('')
  const [tplDescription, setTplDescription] = useState('')
  const [tplScope, setTplScope] = useState<'selected' | 'all'>('all')
  const [tplError, setTplError] = useState('')
  const nameInputRef = useRef<HTMLInputElement>(null)
  const tplNameInputRef = useRef<HTMLInputElement>(null)
  const confirm = useConfirm()
  const inspectorRef = useOutsideInspector(open, false, onClose, '.canvas-menu')
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (open && panel === 'addVariable') {
      nameInputRef.current?.focus({ preventScroll: true })
    } else if (open && panel === 'createTemplate') {
      setTplScope(selectedCount > 0 ? 'selected' : 'all')
      tplNameInputRef.current?.focus({ preventScroll: true })
    }
  }, [open, panel, selectedCount])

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
    setTplError('')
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

  function submitTemplate(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = tplName.trim()
    if (!trimmed) { setTplError('Informe um nome para o template.'); return }
    const countToSave = tplScope === 'selected' ? selectedCount : totalNodesCount
    if (countToSave === 0) { setTplError('Adicione ou selecione ao menos um nó no canvas para salvar como template.'); return }
    onCreateTemplate?.(trimmed, tplDescription.trim(), tplScope)
    setTplName(''); setTplDescription(''); setTplError('')
  }

  const displayError = error || (isDuplicate ? 'Já existe uma variável com esse nome.' : '')
  const isTemplatePanel = panel === 'templates' || panel === 'createTemplate'
  const entries = Object.entries(variables)
  const count = panel === 'modules' ? modules.length : isTemplatePanel ? templates.length : entries.length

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

  const createTemplateForm = editing ? <form className="resource-create-card" onSubmit={submitTemplate}>
    <div className="resource-create-header">
      <span className="resource-create-icon" aria-hidden="true">⬡</span>
      <div>
        <h4>Salvar como template</h4>
        <p>Reutilize um conjunto de nós em outros fluxos.</p>
      </div>
    </div>
    <label>Nome do template<input ref={tplNameInputRef} placeholder="Ex.: Confirmação de CPF" maxLength={80} value={tplName} onChange={event => { setTplName(event.target.value); if (tplError) setTplError('') }} /></label>
    <label>Descrição (opcional)<input placeholder="Ex.: Pede CPF e valida resposta" maxLength={160} value={tplDescription} onChange={event => setTplDescription(event.target.value)} /></label>
    <label>Conteúdo do template<select value={tplScope} onChange={event => setTplScope(event.target.value as 'selected' | 'all')}>
      <option value="all">Todo o fluxo ({totalNodesCount} {totalNodesCount === 1 ? 'nó' : 'nós'})</option>
      {selectedCount > 0 && <option value="selected">Nós selecionados ({selectedCount})</option>}
    </select></label>
    {tplError && <p className="resource-form-error" role="alert">{tplError}</p>}
    <Button type="submit">Salvar template</Button>
  </form> : null

  const panelAriaLabel = panel === 'modules' ? 'Módulos' : isTemplatePanel ? 'Templates' : 'Variáveis de contexto'
  const panelEyebrow = panel === 'modules' ? 'ESTRUTURA' : isTemplatePanel ? 'BIBLIOTECA REUTILIZÁVEL' : 'VARIÁVEIS GLOBAIS'

  return <aside
    ref={open ? inspectorRef : undefined}
    className={`canvas-inspector canvas-drawer-left canvas-resources${open ? ' is-open' : ''}`}
    aria-label={panelAriaLabel}
    aria-hidden={!open || undefined}
    onKeyDown={event => { if (open && event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); onClose() } }}
  >
    <div className="inspector-heading resource-drawer-heading">
      <div>
        <span className="inspector-eyebrow">{panelEyebrow}</span>
        <div className="resource-title-row">
          <h3>{panelAriaLabel}</h3>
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
    </> : isTemplatePanel ? <>
      {panel === 'createTemplate' && createTemplateForm}

      <div className="resource-section-label">
        <span>Templates salvos</span>
        <span>{templates.length}</span>
      </div>

      {templates.length === 0 ? <div className="resource-empty">
        <span className="resource-empty-icon" aria-hidden="true">⬡</span>
        <p>Nenhum template salvo.</p>
        <small>Salve subfluxos recorrentes (ex.: coleta de dados, pesquisa CSAT) para inserir com um clique.</small>
      </div> : <div className="resource-var-list">{templates.map(tpl => <div className="resource-var-card" key={tpl.id}>
        <div className="resource-var-card-head">
          <strong className="resource-tpl-name">{tpl.name}</strong>
          <button type="button" className="resource-var-delete" aria-label={`Remover template ${tpl.name}`} title={`Remover ${tpl.name}`} onClick={async () => {
            if (!await confirm(`Remover o template "${tpl.name}"?`)) return
            onDeleteTemplate?.(tpl.id)
          }}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M4 6h16M9 6V4h6v2m-9 0 1 14h10l1-14M10 10v6m4-6v6" /></svg>
          </button>
        </div>
        {tpl.description && <p className="resource-tpl-desc">{tpl.description}</p>}
        <div className="resource-tpl-footer">
          <span className="resource-tpl-meta">{tpl.nodes.length} {tpl.nodes.length === 1 ? 'nó' : 'nós'} · {tpl.edges.length} {tpl.edges.length === 1 ? 'conexão' : 'conexões'}</span>
          <Button type="button" variant="outline" disabled={!editing} onClick={() => onInsertTemplate?.(tpl)}>Inserir no canvas</Button>
        </div>
      </div>)}</div>}

      {panel === 'templates' && createTemplateForm}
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
