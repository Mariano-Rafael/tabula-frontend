import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError, errorMessage, request } from '../../shared/api/client'
import type { Portfolio, Project } from '../../shared/api/types'
import { AppShell } from '../../shared/ui/AppShell'
import { Button } from '../../shared/ui/button'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import { useCanEditPortfolio } from '../portfolios/permissions'
import { mergeLibrary, parseLibraryImport, readLibrary, saveLibrary, testNluPhrase, validateLibrary, type NluEntity, type NluIntent, type NluLibrary, type NluTestResult } from './nluLibrary'
import { ProjectTabs } from './ProjectTabs'

const template = { intents: [{ name: 'segunda_via', examples: ['Quero a segunda via do boleto', 'Preciso de outro boleto'] }], entities: [{ name: 'cidade', values: [{ value: 'São Paulo', synonyms: ['SP', 'Sampa'] }] }] }
const splitLines = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)

export function ProjectNluPage() {
  const { projectId = '' } = useParams()
  const id = encodeURIComponent(projectId)
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const project = useQuery({ queryKey: ['project', projectId], queryFn: async ({ signal }) => (await request<Project>(`/projects/${id}`, { signal })).data })
  const portfolio = useQuery({ queryKey: ['portfolio', project.data?.portfolioId], enabled: !!project.data, queryFn: async ({ signal }) => (await request<Portfolio>(`/portfolios/${encodeURIComponent(project.data!.portfolioId)}`, { signal })).data })
  const permission = useCanEditPortfolio(project.data?.portfolioId)
  const queryKey = ['project-nlu', projectId]
  const library = useQuery({ queryKey, queryFn: ({ signal }) => readLibrary(projectId, signal) })
  const [tab, setTab] = useState<'intents' | 'entities'>('intents')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [examples, setExamples] = useState('')
  const [values, setValues] = useState<{ value: string; synonyms: string }[]>([{ value: '', synonyms: '' }])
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

  function resetForm() { setEditing(null); setName(''); setExamples(''); setValues([{ value: '', synonyms: '' }]); setError(null) }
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
      const item: NluIntent = { name: normalizedName, examples: splitLines(examples) }
      next = { ...library.data.data, intents: editing === null ? [...library.data.data.intents, item] : library.data.data.intents.map(old => old.name === editing ? item : old) }
    } else {
      const item: NluEntity = { name: normalizedName, values: values.filter(value => value.value.trim() || value.synonyms.trim()).map(value => ({ value: value.value.trim(), synonyms: splitLines(value.synonyms) })) }
      next = { ...library.data.data, entities: editing === null ? [...library.data.data.entities, item] : library.data.data.entities.map(old => old.name === editing ? item : old) }
    }
    if (await save(next)) resetForm()
  }
  function editIntent(item: NluIntent) { setTab('intents'); setEditing(item.name); setName(item.name); setExamples(item.examples.join('\n')); setError(null); setNotice(null) }
  function editEntity(item: NluEntity) { setTab('entities'); setEditing(item.name); setName(item.name); setValues(item.values.length ? item.values.map(value => ({ value: value.value, synonyms: value.synonyms.join('\n') })) : [{ value: '', synonyms: '' }]); setError(null); setNotice(null) }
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
  const entries = tab === 'intents' ? library.data?.data.intents ?? [] : library.data?.data.entities ?? []
  return <AppShell workspaceClassName="portfolios-workspace accent-flow nlu-workspace" footer={<CatalogFooter />}>
    {project.data && <Link className="back-link" to={`/portfolios/${encodeURIComponent(project.data.portfolioId)}`}>← Projetos</Link>}
    {project.isPending ? <p role="status">Carregando projeto...</p> : project.isError ? <div className="panel"><p role="alert">{errorMessage(project.error)}</p><Button variant="outline" onClick={() => void project.refetch()}>Tentar novamente</Button></div> : <>
      <div className="section-heading portfolios-heading"><div><p className="eyebrow">BIBLIOTECA DO PROJETO</p><h1>{project.data.name}<span>.</span></h1><p className="muted">Cadastre intenções, entidades e exemplos compartilhados pelos fluxos deste projeto.</p></div></div>
      <ProjectTabs projectId={projectId} />
      {(permission.isPending || portfolio.isPending || library.isPending) ? <p role="status">Carregando biblioteca...</p> : permission.isError || portfolio.isError || library.isError ? <div className="panel"><p role="alert">Não foi possível carregar a biblioteca ou verificar sua permissão.</p><Button variant="outline" onClick={() => { if (permission.isError) void permission.refetch(); if (portfolio.isError) void portfolio.refetch(); if (library.isError) void library.refetch() }}>Tentar novamente</Button></div> : <>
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
        <div className="nlu-toolbar"><div className="nlu-tabs" role="group" aria-label="Tipo de cadastro"><button type="button" disabled={busy} aria-pressed={tab === 'intents'} onClick={() => { setTab('intents'); resetForm() }}>Intenções <span>{library.data.data.intents.length}</span></button><button type="button" disabled={busy} aria-pressed={tab === 'entities'} onClick={() => { setTab('entities'); resetForm() }}>Entidades <span>{library.data.data.entities.length}</span></button></div><div className="nlu-import-actions"><Button variant="outline" onClick={downloadTemplate}>Baixar modelo JSON</Button>{canEdit && <label className="nlu-file-button">Importar JSON<input type="file" accept=".json,application/json" disabled={!canEdit} onChange={event => { void loadFile(event.target.files?.[0]); event.target.value = '' }} /></label>}</div></div>
        {preview && <section className="nlu-preview" aria-label="Prévia da importação"><h2>Prévia da importação</h2><p>{preview.intents.length} intenções e {preview.entities.length} entidades serão adicionadas. Nomes existentes não são substituídos.</p><p>{[...preview.intents.map(item => `#${item.name}`), ...preview.entities.map(item => `@${item.name}`)].join(' · ')}</p><div className="nlu-actions"><Button disabled={!canEdit} onClick={async () => { if (!library.data) return; try { const next = mergeLibrary(library.data.data, preview); if (await save(next)) setPreview(null) } catch { setError('O arquivo contém nomes já existentes ou ultrapassa os limites da biblioteca.') } }}>Confirmar importação</Button><Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>Cancelar</Button></div></section>}
        <div className="nlu-grid"><section className="nlu-panel"><div className="nlu-panel-heading"><div><h2>{tab === 'intents' ? 'Intenções' : 'Entidades'}</h2><p>{tab === 'intents' ? 'O que a pessoa deseja fazer.' : 'Informações identificadas na mensagem.'}</p></div></div>{entries.length === 0 ? <p className="nlu-empty">Nenhum item cadastrado ainda.</p> : <ul className="nlu-list">{entries.map(item => <li key={item.name}><div><strong>{tab === 'intents' ? '#' : '@'}{item.name}</strong><p>{'examples' in item ? `${item.examples.length} ${item.examples.length === 1 ? 'exemplo' : 'exemplos'}` : `${item.values.length} ${item.values.length === 1 ? 'valor' : 'valores'}`}</p>{'examples' in item ? item.examples.length > 0 && <p>{item.examples.join(' · ')}</p> : item.values.length > 0 && <p>{item.values.map(value => value.value).join(' · ')}</p>}</div>{canEdit && <div className="nlu-item-actions"><button type="button" className="text-link" aria-label={`Editar ${item.name}`} onClick={() => 'examples' in item ? editIntent(item) : editEntity(item)}>Editar</button><button type="button" className="text-link" aria-label={`Remover ${item.name}`} onClick={() => void remove(tab, item.name)}>Remover</button></div>}</li>)}</ul>}</section>
          {permission.data && !project.data.archived && !portfolio.data.archived && <form className="nlu-panel nlu-form" onSubmit={event => void submit(event)}><h2>{editing ? 'Editar' : 'Adicionar'} {tab === 'intents' ? 'intenção' : 'entidade'}</h2>{editing && <p className="nlu-note">Alterar o nome não atualiza as condições dos nós existentes.</p>}<label>Nome<input aria-label="Nome" value={name} onChange={event => setName(event.target.value)} disabled={!canEdit} placeholder={tab === 'intents' ? 'segunda_via' : 'cidade'} maxLength={128} required /><span>Use letras, números e sublinhado, sem espaços.</span></label>{tab === 'intents' ? <label>Frases de exemplo<textarea aria-label="Frases de exemplo" value={examples} onChange={event => setExamples(event.target.value)} disabled={!canEdit} placeholder={'Quero a segunda via\nPreciso de outro boleto'} rows={5} /><span>Uma frase por linha.</span></label> : <><h3>Valores e sinônimos</h3>{values.map((value, index) => <div className="nlu-value" key={index}><label>Valor {index + 1}<input value={value.value} onChange={event => setValues(previous => previous.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} disabled={!canEdit} maxLength={255} placeholder="São Paulo" /></label><label>Sinônimos do valor {index + 1}<textarea aria-label={`Sinônimos do valor ${index + 1}`} value={value.synonyms} onChange={event => setValues(previous => previous.map((item, i) => i === index ? { ...item, synonyms: event.target.value } : item))} disabled={!canEdit} rows={2} placeholder={'SP\nSampa'} /><span>Um sinônimo por linha.</span></label><button type="button" className="text-link" disabled={!canEdit} onClick={() => setValues(previous => previous.filter((_, i) => i !== index))}>Remover valor {index + 1}</button></div>)}</>}
            <div className="nlu-actions">{tab === 'entities' && <Button type="button" variant="outline" disabled={!canEdit || values.length >= 200} onClick={() => setValues(previous => [...previous, { value: '', synonyms: '' }])}>Adicionar valor</Button>}<Button type="submit" disabled={!canEdit}>{busy ? 'Salvando...' : editing ? 'Salvar alterações' : 'Adicionar'}</Button>{editing && <Button type="button" variant="outline" disabled={busy} onClick={resetForm}>Cancelar edição</Button>}</div></form>}
        </div>
      </>}
    </>}
  </AppShell>
}
