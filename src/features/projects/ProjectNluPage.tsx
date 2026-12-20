import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError, errorMessage, request } from '../../shared/api/client'
import type { Page, Portfolio, Project } from '../../shared/api/types'
import { AppShell } from '../../shared/ui/AppShell'
import { Button } from '../../shared/ui/button'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import { useCanEditPortfolio } from '../portfolios/permissions'
import { mergeLibrary, parseLibraryImport, readLibrary, saveLibrary, testNluPhrase, validateLibrary, type NluEntity, type NluIntent, type NluLibrary, type NluTestResult } from './nluLibrary'
import { PortfolioTabs } from './PortfolioTabs'
import { ProjectTabs } from './ProjectTabs'

const template = { intents: [{ name: 'segunda_via', examples: ['Quero a segunda via do boleto', 'Preciso de outro boleto'] }], entities: [{ name: 'cidade', values: [{ value: 'São Paulo', synonyms: ['SP', 'Sampa'] }] }] }
const splitLines = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)

export function ProjectNluPage() {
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
  const queryKey = ['project-nlu', projectId]
  const library = useQuery({ queryKey, enabled: !!projectId, queryFn: ({ signal }) => readLibrary(projectId, signal) })
  const [tab, setTab] = useState<'intents' | 'entities'>('intents')
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [exampleChips, setExampleChips] = useState<string[]>([])
  const [exampleDraft, setExampleDraft] = useState('')
  const [values, setValues] = useState<{ value: string; synonyms: string[]; draft: string }[]>([{ value: '', synonyms: [], draft: '' }])
  const [preview, setPreview] = useState<NluLibrary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [needsReload, setNeedsReload] = useState(false)
  const [testPhrase, setTestPhrase] = useState('')
  const [testBusy, setTestBusy] = useState(false)
  const [testError, setTestError] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<NluTestResult | null>(null)
  const saving = useRef(false)
  const canEdit = permission.data === true && project.data?.archived === false && portfolio.data?.archived === false && !needsReload && !busy

  function resetForm() { setEditing(null); setName(''); setExampleChips([]); setExampleDraft(''); setValues([{ value: '', synonyms: [], draft: '' }]); setError(null) }
  function commitExampleDraft(raw = exampleDraft) {
    const lines = splitLines(raw)
    if (lines.length === 0) return
    setExampleChips(previous => [...previous, ...lines])
    setExampleDraft('')
  }
  function commitSynonymDraft(index: number, raw?: string) {
    setValues(previous => previous.map((item, i) => {
      if (i !== index) return item
      const lines = splitLines(raw ?? item.draft)
      if (lines.length === 0) return item
      return { ...item, synonyms: [...item.synonyms, ...lines], draft: '' }
    }))
  }
  async function save(next: NluLibrary): Promise<boolean> {
    if (!library.data || !canEdit || saving.current) return false
    try { validateLibrary(next) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Dados inválidos.'); return false }
    if (new TextEncoder().encode(JSON.stringify(next)).length > 512 * 1024) { setError('A biblioteca excede o limite de 512 KiB.'); return false }
    saving.current = true; setBusy(true); setError(null); setNotice(null)
    try {
      const updated = await saveLibrary(projectId, library.data.etag, next)
      queryClient.setQueryData(queryKey, updated)
      void queryClient.invalidateQueries({ queryKey: ['project-nlu-names', projectId] })
      setNotice('Biblioteca salva com sucesso.')
      return true
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 412) { setNeedsReload(true); setError('A biblioteca foi alterada por outra pessoa. Recarregue antes de salvar; os campos preenchidos serão mantidos.') }
      else if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) setError(errorMessage(cause))
      else { setNeedsReload(true); setError('Não foi possível confirmar o salvamento. Recarregue a biblioteca para verificar o resultado antes de tentar novamente.') }
      return false
    } finally { saving.current = false; setBusy(false) }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!library.data) return
    const normalizedName = name.trim()
    let next: NluLibrary
    if (tab === 'intents') {
      const allExamples = [...exampleChips, ...splitLines(exampleDraft)]
      const item: NluIntent = { name: normalizedName, examples: allExamples }
      next = { ...library.data.data, intents: editing === null ? [...library.data.data.intents, item] : library.data.data.intents.map(old => old.name === editing ? item : old) }
    } else {
      const item: NluEntity = {
        name: normalizedName,
        values: values
          .map(value => ({ value: value.value.trim(), synonyms: [...value.synonyms, ...splitLines(value.draft)] }))
          .filter(value => value.value || value.synonyms.length > 0),
      }
      next = { ...library.data.data, entities: editing === null ? [...library.data.data.entities, item] : library.data.data.entities.map(old => old.name === editing ? item : old) }
    }
    if (await save(next)) resetForm()
  }
  function editIntent(item: NluIntent) { setTab('intents'); setEditing(item.name); setName(item.name); setExampleChips(item.examples); setExampleDraft(''); setError(null); setNotice(null) }
  function editEntity(item: NluEntity) { setTab('entities'); setEditing(item.name); setName(item.name); setValues(item.values.length ? item.values.map(value => ({ value: value.value, synonyms: value.synonyms, draft: '' })) : [{ value: '', synonyms: [], draft: '' }]); setError(null); setNotice(null) }
  async function remove(kind: 'intents' | 'entities', itemName: string) {
    if (!library.data || !canEdit || !await confirm(`Remover “${itemName}” da biblioteca? Essa ação não altera os nós existentes.`)) return
    const current = library.data.data
    const next = kind === 'intents' ? { ...current, intents: current.intents.filter(item => item.name !== itemName) } : { ...current, entities: current.entities.filter(item => item.name !== itemName) }
    if (await save(next) && editing === itemName && tab === kind) resetForm()
  }
  async function loadFile(file: File | undefined) {
    setPreview(null); setError(null); setNotice(null)
    if (!file) return
    if (file.size > 512 * 1024) { setError('O arquivo deve ter no máximo 512 KiB.'); return }
    try {
      const data = parseLibraryImport(JSON.parse(await file.text()))
      if (!data.intents.length && !data.entities.length) throw new Error('O arquivo não contém intenções nem entidades.')
      if (library.data) mergeLibrary(library.data.data, data)
      setPreview(data)
    } catch (cause) { setError(cause instanceof SyntaxError ? 'O arquivo não contém um JSON válido.' : cause instanceof Error ? cause.message : 'Não foi possível ler o arquivo.') }
  }
  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a'); link.href = url; link.download = 'modelo-intencoes-entidades.json'; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function runNluTest(event: FormEvent) {
    event.preventDefault()
    const trimmed = testPhrase.trim()
    if (!trimmed || testBusy) return
    setTestBusy(true); setTestError(null)
    try {
      setTestResult(await testNluPhrase(projectId, trimmed))
    } catch (cause) {
      setTestResult(null)
      setTestError(errorMessage(cause))
    } finally {
      setTestBusy(false)
    }
  }
  const rawEntries = tab === 'intents' ? library.data?.data.intents ?? [] : library.data?.data.entities ?? []
  const normalizedFilter = filter.trim().toLocaleLowerCase('pt-BR')
  const entries = normalizedFilter
    ? rawEntries.filter(item => {
      if (item.name.toLocaleLowerCase('pt-BR').includes(normalizedFilter)) return true
      if ('examples' in item) return item.examples.some(ex => ex.toLocaleLowerCase('pt-BR').includes(normalizedFilter))
      return item.values.some(v => v.value.toLocaleLowerCase('pt-BR').includes(normalizedFilter) || v.synonyms.some(s => s.toLocaleLowerCase('pt-BR').includes(normalizedFilter)))
    })
    : rawEntries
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
      <div className="section-heading portfolios-heading"><div><p className="eyebrow">BIBLIOTECA DO PROJETO</p><h1>{(isPortfolioScope ? portfolio.data!.name : project.data!.name)}<span>.</span></h1><p className="muted">Cadastre intenções, entidades e exemplos compartilhados pelos fluxos deste projeto.</p></div></div>
      {isPortfolioScope ? <PortfolioTabs portfolioId={routePortfolioId} /> : <ProjectTabs projectId={projectId} />}
      {isPortfolioScope && portfolioProjects.data && portfolioProjects.data.length > 0 && <div className="portfolio-project-bar">
        <label>Projeto<select aria-label="Selecionar projeto" value={projectId} onChange={event => { setSelectedProjectId(event.target.value); resetForm(); setTestResult(null); setTestError(null); setNotice(null); setError(null) }}>{portfolioProjects.data.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      </div>}
      {isPortfolioScope && portfolioProjects.isPending ? <p role="status">Carregando projetos...</p> : isPortfolioScope && portfolioProjects.data?.length === 0 ? <div className="panel"><p className="muted">Crie um projeto na aba <strong>Projetos</strong> para configurar intenções e entidades.</p></div> : (permission.isPending || portfolio.isPending || project.isPending || library.isPending) ? <p role="status">Carregando biblioteca...</p> : permission.isError || portfolio.isError || project.isError || library.isError || !project.data || !portfolio.data || !library.data ? <div className="panel"><p role="alert">Não foi possível carregar a biblioteca ou verificar sua permissão.</p><Button variant="outline" onClick={() => { if (permission.isError) void permission.refetch(); if (portfolio.isError) void portfolio.refetch(); if (project.isError) void project.refetch(); if (library.isError) void library.refetch() }}>Tentar novamente</Button></div> : <>
        {!canEdit && !busy && !needsReload && <p className="notice">Visualização somente leitura: você não pode editar este projeto ou ele está arquivado.</p>}
        <p className="nlu-note">Esses dados são compartilhados entre os fluxos do projeto e usados em tempo real pelo classificador NLU.</p>
        <section className="nlu-tester" aria-label="Testador rápido de NLU">
          <form className="nlu-tester-form" onSubmit={event => void runNluTest(event)}>
            <input aria-label="Testar frase" value={testPhrase} onChange={event => setTestPhrase(event.target.value)} disabled={testBusy} maxLength={2000} placeholder="Digite uma frase para testar a NLU (ex.: quero a segunda via do boleto)..." />
            <Button type="submit" disabled={testBusy || !testPhrase.trim()}>{testBusy ? 'Testando...' : 'Testar frase'}</Button>
          </form>
          {testError && <p className="error-box" role="alert">{testError}</p>}
          {testResult && <div className="nlu-tester-result" role="status">
            <div className="nlu-tester-summary">
              {testResult.intent
                ? <span className="nlu-tester-badge is-match">#{testResult.intent}{testResult.confidence !== null ? ` · ${Math.round(testResult.confidence * 100)}%` : ''}</span>
                : <span className="nlu-tester-badge is-none">Sem intenção reconhecida{testResult.confidence !== null && testResult.confidence > 0 ? ` · ${Math.round(testResult.confidence * 100)}%` : ''}</span>}
              <span className={`nlu-tester-provider${testResult.hybridLlmUsed ? ' is-hybrid' : ''}`}>
                {testResult.hybridLlmUsed ? '✦ IA híbrida' : testResult.provider.toUpperCase()}
              </span>
            </div>
            {testResult.candidates.length > 0 && <div className="nlu-tester-candidates">
              <span className="nlu-tester-label">Top {testResult.candidates.length} intenções</span>
              <ul>{testResult.candidates.map(item => {
                const pct = Math.max(0, Math.min(100, Math.round(item.score * 100)))
                return <li key={item.intent}>
                  <span className="nlu-tester-cand-name">#{item.intent}</span>
                  <div className="nlu-tester-bar" aria-hidden="true"><div style={{ width: `${pct}%` }} /></div>
                  <span className="nlu-tester-cand-pct">{pct}%</span>
                </li>
              })}</ul>
            </div>}
            {testResult.matchedEntities.length > 0 && <div className="nlu-tester-entities">
              <span className="nlu-tester-label">Entidades identificadas</span>
              <div>{testResult.matchedEntities.map((item, idx) => <span className="nlu-tester-entity-pill" key={`${item.entity}-${idx}`}>@{item.entity} = <strong>{item.value}</strong></span>)}</div>
            </div>}
          </div>}
        </section>
        {notice && <p className="nlu-success" role="status">{notice}</p>}
        {error && <div className="error-box" role="alert">{error}{needsReload && <button type="button" className="text-link" onClick={async () => { try { const result = await library.refetch({ throwOnError: true }); if (result.data) { setNeedsReload(false); setError(null); setNotice('Biblioteca atualizada. Confira os dados antes de salvar novamente.') } } catch { setError('Não foi possível recarregar a biblioteca. Tente novamente.') } }}> Recarregar biblioteca</button>}</div>}
        <div className="nlu-toolbar"><div className="nlu-tabs" role="group" aria-label="Tipo de cadastro"><button type="button" disabled={busy} aria-pressed={tab === 'intents'} onClick={() => { setTab('intents'); setFilter(''); resetForm() }}>Intenções <span>{library.data.data.intents.length}</span></button><button type="button" disabled={busy} aria-pressed={tab === 'entities'} onClick={() => { setTab('entities'); setFilter(''); resetForm() }}>Entidades <span>{library.data.data.entities.length}</span></button></div><div className="nlu-import-actions"><Button variant="outline" onClick={downloadTemplate}>Baixar modelo JSON</Button>{canEdit && <label className="nlu-file-button">Importar JSON<input type="file" accept=".json,application/json" disabled={!canEdit} onChange={event => { void loadFile(event.target.files?.[0]); event.target.value = '' }} /></label>}</div></div>
        {preview && <section className="nlu-preview" aria-label="Prévia da importação"><h2>Prévia da importação</h2><p>{preview.intents.length} intenções e {preview.entities.length} entidades serão adicionadas. Nomes existentes não são substituídos.</p><p>{[...preview.intents.map(item => `#${item.name}`), ...preview.entities.map(item => `@${item.name}`)].join(' · ')}</p><div className="nlu-actions"><Button disabled={!canEdit} onClick={async () => { if (!library.data) return; try { const next = mergeLibrary(library.data.data, preview); if (await save(next)) setPreview(null) } catch { setError('O arquivo contém nomes já existentes ou ultrapassa os limites da biblioteca.') } }}>Confirmar importação</Button><Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>Cancelar</Button></div></section>}
        <div className="nlu-grid"><section className="nlu-panel"><div className="nlu-panel-heading"><div><h2>{tab === 'intents' ? 'Intenções' : 'Entidades'}</h2><p>{tab === 'intents' ? 'O que a pessoa deseja fazer.' : 'Informações identificadas na mensagem.'}</p></div>{rawEntries.length > 0 && <input className="nlu-search" type="search" aria-label={tab === 'intents' ? 'Filtrar intenções' : 'Filtrar entidades'} placeholder={tab === 'intents' ? 'Filtrar intenções ou frases...' : 'Filtrar entidades ou valores...'} value={filter} onChange={event => setFilter(event.target.value)} />}</div>{entries.length === 0 ? <p className="nlu-empty">{rawEntries.length === 0 ? 'Nenhum item cadastrado ainda.' : 'Nenhum resultado para o filtro informado.'}</p> : <ul className="nlu-list">{entries.map(item => {
          const isEditingItem = editing === item.name
          const isIntent = 'examples' in item
          const previewItems = isIntent ? item.examples : item.values.map(v => v.value)
          const visiblePreview = previewItems.slice(0, 4)
          const hiddenCount = previewItems.length - visiblePreview.length
          return <li key={item.name} className={isEditingItem ? 'is-editing' : undefined}><div className="nlu-list-main"><div className="nlu-list-title"><span className={`nlu-token-badge ${isIntent ? 'is-intent' : 'is-entity'}`}>{isIntent ? '#' : '@'}{item.name}</span><span className="nlu-count-badge">{isIntent ? `${item.examples.length} ${item.examples.length === 1 ? 'exemplo' : 'exemplos'}` : `${item.values.length} ${item.values.length === 1 ? 'valor' : 'valores'}`}</span></div>{visiblePreview.length > 0 && <div className="nlu-tag-preview">{visiblePreview.map((text, idx) => <span key={idx}>{text}</span>)}{hiddenCount > 0 && <span className="is-more">+{hiddenCount}</span>}</div>}</div>{canEdit && <div className="nlu-item-actions"><button type="button" className="nlu-action-btn" aria-label={`Editar ${item.name}`} onClick={() => isIntent ? editIntent(item) : editEntity(item)}>Editar</button><button type="button" className="nlu-action-btn is-danger" aria-label={`Remover ${item.name}`} onClick={() => void remove(tab, item.name)}>Remover</button></div>}</li>
        })}</ul>}</section>
          {permission.data && !project.data.archived && !portfolio.data.archived && <form className="nlu-panel nlu-form nlu-editor-card" onSubmit={event => void submit(event)}>
            <div className="nlu-editor-head">
              <span className={`nlu-editor-icon ${tab === 'intents' ? 'is-intent' : 'is-entity'}`} aria-hidden="true">{tab === 'intents' ? '#' : '@'}</span>
              <div>
                <h2>{editing ? 'Editar' : 'Adicionar'} {tab === 'intents' ? 'intenção' : 'entidade'}</h2>
                <p>{tab === 'intents' ? 'Defina o identificador e frases reais de exemplo.' : 'Cadastre os valores esperados e seus sinônimos.'}</p>
              </div>
            </div>
            {editing && <p className="nlu-note">Alterar o nome não atualiza as condições dos nós existentes.</p>}
            <label className="nlu-field">Nome<div className="nlu-prefix-input"><span aria-hidden="true">{tab === 'intents' ? '#' : '@'}</span><input aria-label="Nome" value={name} onChange={event => setName(event.target.value)} disabled={!canEdit} placeholder={tab === 'intents' ? 'segunda_via' : 'cidade'} maxLength={128} required /></div><span>Use letras, números e sublinhado, sem espaços.</span></label>
            {tab === 'intents' ? <div className="nlu-chip-section">
              <div className="nlu-chip-header"><label htmlFor="nlu-example-input">Frases de exemplo</label><span className="nlu-count-badge">{exampleChips.length} {exampleChips.length === 1 ? 'frase' : 'frases'}</span></div>
              <div className="nlu-chip-input-row">
                <input id="nlu-example-input" aria-label="Frases de exemplo" value={exampleDraft} onChange={event => setExampleDraft(event.target.value)} onKeyDown={event => {
                  if (event.key === 'Enter') { event.preventDefault(); commitExampleDraft() }
                }} onPaste={event => {
                  const pasted = event.clipboardData.getData('text')
                  if (/[\r\n]/.test(pasted)) { event.preventDefault(); commitExampleDraft(pasted) }
                }} disabled={!canEdit} placeholder="Digite uma frase e pressione Enter..." />
                <button type="button" className="nlu-chip-add-btn" disabled={!canEdit || !exampleDraft.trim()} onClick={() => commitExampleDraft()}>+ Incluir</button>
              </div>
              <span className="nlu-field-hint">Pressione Enter para adicionar uma frase ou cole várias linhas de uma vez.</span>
              {exampleChips.length > 0 && <ul className="nlu-chip-list" aria-label="Frases adicionadas">{exampleChips.map((phrase, idx) => <li key={`${phrase}-${idx}`}><span>{phrase}</span><button type="button" disabled={!canEdit} aria-label={`Remover frase ${phrase}`} onClick={() => setExampleChips(previous => previous.filter((_, i) => i !== idx))}>×</button></li>)}</ul>}
            </div> : <div className="nlu-values-section">
              <div className="nlu-chip-header"><h3>Valores e sinônimos</h3><span className="nlu-count-badge">{values.length} {values.length === 1 ? 'valor' : 'valores'}</span></div>
              {values.map((value, index) => <div className="nlu-value" key={index}>
                <div className="nlu-value-head">
                  <span className="nlu-value-num">#{index + 1}</span>
                  <button type="button" className="nlu-action-btn is-danger" disabled={!canEdit || values.length === 1} aria-label={`Remover valor ${index + 1}`} onClick={() => setValues(previous => previous.filter((_, i) => i !== index))}>Remover</button>
                </div>
                <label className="nlu-field">Valor {index + 1}<input aria-label={`Valor ${index + 1}`} value={value.value} onChange={event => setValues(previous => previous.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} disabled={!canEdit} maxLength={255} placeholder="Ex.: São Paulo" /></label>
                <div className="nlu-chip-section">
                  <label htmlFor={`nlu-syn-${index}`}>Sinônimos do valor {index + 1}</label>
                  <div className="nlu-chip-input-row">
                    <input id={`nlu-syn-${index}`} aria-label={`Sinônimos do valor ${index + 1}`} value={value.draft} onChange={event => setValues(previous => previous.map((item, i) => i === index ? { ...item, draft: event.target.value } : item))} onKeyDown={event => {
                      if (event.key === 'Enter') { event.preventDefault(); commitSynonymDraft(index) }
                    }} onPaste={event => {
                      const pasted = event.clipboardData.getData('text')
                      if (/[\r\n]/.test(pasted)) { event.preventDefault(); commitSynonymDraft(index, pasted) }
                    }} disabled={!canEdit} placeholder="Ex.: SP, Sampa (Enter para incluir)" />
                    <button type="button" className="nlu-chip-add-btn" disabled={!canEdit || !value.draft.trim()} onClick={() => commitSynonymDraft(index)}>+ Incluir</button>
                  </div>
                  {value.synonyms.length > 0 && <ul className="nlu-chip-list is-compact">{value.synonyms.map((syn, sIdx) => <li key={`${syn}-${sIdx}`}><span>{syn}</span><button type="button" disabled={!canEdit} aria-label={`Remover sinônimo ${syn}`} onClick={() => setValues(previous => previous.map((item, i) => i === index ? { ...item, synonyms: item.synonyms.filter((_, j) => j !== sIdx) } : item))}>×</button></li>)}</ul>}
                </div>
              </div>)}
            </div>}
            <div className="nlu-actions">{tab === 'entities' && <Button type="button" variant="outline" disabled={!canEdit || values.length >= 200} onClick={() => setValues(previous => [...previous, { value: '', synonyms: [], draft: '' }])}>+ Adicionar valor</Button>}<Button type="submit" disabled={!canEdit}>{busy ? 'Salvando...' : editing ? 'Salvar alterações' : 'Adicionar'}</Button>{editing && <Button type="button" variant="outline" disabled={busy} onClick={resetForm}>Cancelar edição</Button>}</div>
          </form>}
        </div>
      </>}
    </>}
  </AppShell>
}
