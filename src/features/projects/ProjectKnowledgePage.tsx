import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { errorMessage, request } from '../../shared/api/client'
import type { Page, Portfolio, Project } from '../../shared/api/types'
import { AppShell } from '../../shared/ui/AppShell'
import { Button } from '../../shared/ui/button'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import { useCanEditPortfolio } from '../portfolios/permissions'
import { PortfolioTabs } from './PortfolioTabs'
import { ProjectTabs } from './ProjectTabs'

export interface KnowledgeDoc {
  id: string
  projectId: string
  title: string
  category: string
  content: string
  enabled: boolean
  updatedAt: string
}

export interface KnowledgeSnippet {
  documentId: string
  title: string
  category: string
  excerpt: string
  score: number
}

export function ProjectKnowledgePage() {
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
  const docsKey = ['project-knowledge', projectId]
  const docsQuery = useQuery({
    queryKey: docsKey,
    enabled: !!projectId,
    queryFn: async ({ signal }) => (await request<KnowledgeDoc[]>(`/projects/${id}/knowledge`, { signal })).data,
  })

  const [filter, setFilter] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('')
  const [content, setContent] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [searchText, setSearchText] = useState('')
  const [searchBusy, setSearchBusy] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchHits, setSearchHits] = useState<KnowledgeSnippet[] | null>(null)

  const canEdit = permission.data === true && project.data?.archived === false && portfolio.data?.archived === false && !busy

  function resetForm() {
    setEditingId(null); setTitle(''); setCategory(''); setContent(''); setEnabled(true); setError(null)
  }

  function startEdit(doc: KnowledgeDoc) {
    setEditingId(doc.id); setTitle(doc.title); setCategory(doc.category); setContent(doc.content); setEnabled(doc.enabled)
    setError(null); setNotice(null)
  }

  async function submitDoc(event: FormEvent) {
    event.preventDefault()
    if (!canEdit || !projectId) return
    setBusy(true); setError(null); setNotice(null)
    const payload = { title: title.trim(), category: category.trim(), content: content.trim(), enabled }
    try {
      if (editingId) {
        await request<KnowledgeDoc>(`/projects/${id}/knowledge/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        setNotice('Documento atualizado com sucesso.')
      } else {
        await request<KnowledgeDoc>(`/projects/${id}/knowledge`, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setNotice('Documento adicionado à base de conhecimento.')
      }
      await queryClient.invalidateQueries({ queryKey: docsKey })
      resetForm()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function removeDoc(doc: KnowledgeDoc) {
    if (!canEdit || !await confirm(`Remover "${doc.title}" da base de conhecimento?`)) return
    setBusy(true); setError(null); setNotice(null)
    try {
      await request<void>(`/projects/${id}/knowledge/${encodeURIComponent(doc.id)}`, { method: 'DELETE' })
      if (editingId === doc.id) resetForm()
      await queryClient.invalidateQueries({ queryKey: docsKey })
      setNotice('Documento removido.')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function loadTextFile(file: File | undefined) {
    if (!file) return
    if (file.size > 256 * 1024) {
      setError('O arquivo deve ter no máximo 256 KiB.')
      return
    }
    try {
      const text = (await file.text()).slice(0, 30000).trim()
      if (!text) {
        setError('O arquivo selecionado está vazio.')
        return
      }
      if (!title.trim()) {
        setTitle(file.name.replace(/\.(txt|md|markdown)$/i, '').slice(0, 160))
      }
      setContent(text)
      setError(null)
    } catch {
      setError('Não foi possível ler o arquivo de texto.')
    }
  }

  async function runSearch(event: FormEvent) {
    event.preventDefault()
    const q = searchText.trim()
    if (!q || !projectId || searchBusy) return
    setSearchBusy(true); setSearchError(null)
    try {
      const res = await request<{ snippets: KnowledgeSnippet[] }>(`/projects/${id}/knowledge/search`, {
        method: 'POST',
        body: JSON.stringify({ query: q }),
      })
      setSearchHits(res.data.snippets)
    } catch (cause) {
      setSearchHits(null)
      setSearchError(errorMessage(cause))
    } finally {
      setSearchBusy(false)
    }
  }

  const rawDocs = docsQuery.data ?? []
  const q = filter.trim().toLocaleLowerCase('pt-BR')
  const visibleDocs = q
    ? rawDocs.filter(d => d.title.toLocaleLowerCase('pt-BR').includes(q) || d.category.toLocaleLowerCase('pt-BR').includes(q) || d.content.toLocaleLowerCase('pt-BR').includes(q))
    : rawDocs

  const headingReady = isPortfolioScope ? !!portfolio.data : !!project.data
  const headingPending = isPortfolioScope ? portfolio.isPending : project.isPending
  const headingError = isPortfolioScope ? portfolio.isError : project.isError
  const headingErrorCause = isPortfolioScope ? portfolio.error : project.error
  const refetchHeading = () => { if (isPortfolioScope) void portfolio.refetch(); else void project.refetch() }

  return <AppShell workspaceClassName="portfolios-workspace accent-portfolio" footer={<CatalogFooter />}>
    {isPortfolioScope
      ? <Link className="back-link" to="/portfolios">← Portfólios</Link>
      : project.data && <Link className="back-link" to={`/portfolios/${encodeURIComponent(project.data.portfolioId)}`}>← Projetos</Link>}
    {headingPending ? <p role="status">Carregando projeto...</p> : headingError || !headingReady ? <div className="panel"><p role="alert">{errorMessage(headingErrorCause)}</p><Button variant="outline" onClick={refetchHeading}>Tentar novamente</Button></div> : <>
      <div className="section-heading portfolios-heading"><div><p className="eyebrow">BASE DE CONHECIMENTO (RAG)</p><h1>{(isPortfolioScope ? portfolio.data!.name : project.data!.name)}<span>.</span></h1><p className="muted">Cadastre FAQs, regras e documentos para embasar automaticamente as respostas generativas com fatos confiáveis.</p></div></div>
      {isPortfolioScope ? <PortfolioTabs portfolioId={routePortfolioId} /> : <ProjectTabs projectId={projectId} />}
      {isPortfolioScope && portfolioProjects.data && portfolioProjects.data.length > 0 && <div className="portfolio-project-bar">
        <select aria-label="Selecionar projeto" value={projectId} onChange={event => { setSelectedProjectId(event.target.value); resetForm(); setSearchHits(null); setSearchError(null); setNotice(null); setError(null) }}>{portfolioProjects.data.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </div>}
      {isPortfolioScope && portfolioProjects.isPending ? <p role="status">Carregando projetos...</p> : isPortfolioScope && portfolioProjects.data?.length === 0 ? <div className="panel"><p className="muted">Crie um projeto na aba <strong>Projetos</strong> para cadastrar artigos na base de conhecimento.</p></div> : (permission.isPending || portfolio.isPending || project.isPending || docsQuery.isPending) ? <p role="status">Carregando base de conhecimento...</p> : permission.isError || portfolio.isError || project.isError || docsQuery.isError || !project.data || !portfolio.data ? <div className="panel"><p role="alert">Não foi possível carregar a base de conhecimento.</p><Button variant="outline" onClick={() => { if (docsQuery.isError) void docsQuery.refetch(); if (permission.isError) void permission.refetch(); if (portfolio.isError) void portfolio.refetch(); if (project.isError) void project.refetch() }}>Tentar novamente</Button></div> : <>
        {!canEdit && !busy && <p className="notice">Visualização somente leitura: você não pode editar este projeto ou ele está arquivado.</p>}
        {notice && <p className="nlu-success" role="status">{notice}</p>}
        {error && <p className="error-box" role="alert">{error}</p>}

        <section className="nlu-tester" aria-label="Testador da base de conhecimento">
          <form className="nlu-tester-form" onSubmit={event => void runSearch(event)}>
            <input aria-label="Simular consulta na base" value={searchText} onChange={event => setSearchText(event.target.value)} disabled={searchBusy} maxLength={1000} placeholder="Simule uma pergunta do cliente para ver quais trechos o RAG recupera (ex.: em quantas vezes posso parcelar?)..." />
            <Button type="submit" disabled={searchBusy || !searchText.trim()}>{searchBusy ? 'Buscando...' : 'Testar busca'}</Button>
          </form>
          {searchError && <p className="error-box" role="alert">{searchError}</p>}
          {searchHits && <div className="nlu-tester-result" role="status">
            {searchHits.length === 0
              ? <span className="nlu-tester-badge is-none">Nenhum trecho relevante encontrado na base ativa</span>
              : <ul className="kb-snippet-list">{searchHits.map((hit, idx) => <li key={`${hit.documentId}-${idx}`} className="kb-snippet-card">
                <div className="kb-snippet-top">
                  <strong>{hit.title}{hit.category ? ` · ${hit.category}` : ''}</strong>
                  <span className="ai-metric-pill is-green">{Math.round(hit.score * 100)}% relevância</span>
                </div>
                <p>{hit.excerpt}</p>
              </li>)}</ul>}
          </div>}
        </section>

        <div className="nlu-grid">
          <section className="nlu-panel">
            <div className="nlu-panel-heading">
              <div>
                <h2>Artigos e documentos ({rawDocs.length})</h2>
                <p>Os trechos mais relevantes dos documentos ativos são enviados automaticamente para a IA nos nós generativos.</p>
              </div>
              {rawDocs.length > 0 && <input className="nlu-search" type="search" aria-label="Filtrar documentos" placeholder="Filtrar por título, categoria ou texto..." value={filter} onChange={event => setFilter(event.target.value)} />}
            </div>
            {visibleDocs.length === 0 ? <p className="nlu-empty">{rawDocs.length === 0 ? 'Nenhum documento cadastrado ainda.' : 'Nenhum resultado para o filtro informado.'}</p> : <ul className="nlu-list">{visibleDocs.map(doc => <li key={doc.id} className={editingId === doc.id ? 'is-editing' : undefined}>
              <div className="nlu-list-main">
                <div className="nlu-list-title">
                  <strong>{doc.title}</strong>
                  {doc.category && <span className="nlu-count-badge">{doc.category}</span>}
                  <span className={`kb-status-pill ${doc.enabled ? 'is-on' : 'is-off'}`}>{doc.enabled ? 'Ativo' : 'Pausado'}</span>
                </div>
                <p className="kb-doc-excerpt">{doc.content}</p>
              </div>
              {canEdit && <div className="nlu-item-actions">
                <button type="button" className="nlu-action-btn" aria-label={`Editar ${doc.title}`} onClick={() => startEdit(doc)}>Editar</button>
                <button type="button" className="nlu-action-btn is-danger" aria-label={`Remover ${doc.title}`} onClick={() => void removeDoc(doc)}>Remover</button>
              </div>}
            </li>)}</ul>}
          </section>

          {permission.data && !project.data.archived && !portfolio.data.archived && <form className="nlu-panel nlu-form nlu-editor-card" onSubmit={event => void submitDoc(event)}>
            <div className="nlu-editor-head">
              <span className="nlu-editor-icon is-entity" aria-hidden="true">▤</span>
              <div>
                <h2>{editingId ? 'Editar documento' : 'Novo documento'}</h2>
                <p>Escreva uma FAQ/regra ou importe um arquivo .txt/.md.</p>
              </div>
            </div>
            <div className="kb-upload-row">
              <span>Tem o texto pronto em arquivo?</span>
              <label className="nlu-action-btn" style={{ cursor: canEdit ? 'pointer' : 'not-allowed' }}>
                Carregar .txt / .md
                <input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" hidden disabled={!canEdit} aria-label="Carregar arquivo de texto" onChange={event => { void loadTextFile(event.target.files?.[0]); event.target.value = '' }} />
              </label>
            </div>
            <label className="nlu-field">Título<input aria-label="Título do documento" value={title} onChange={event => setTitle(event.target.value)} disabled={!canEdit} maxLength={160} placeholder="Ex.: Política de Parcelamento e Acordos" required /></label>
            <label className="nlu-field"><span>Categoria <em className="nlu-optional">(opcional)</em></span><input aria-label="Categoria" value={category} onChange={event => setCategory(event.target.value)} disabled={!canEdit} maxLength={80} placeholder="Ex.: Cobrança, FAQ, Horários" /></label>
            <label className="nlu-field">
              <div className="nlu-chip-header"><span>Conteúdo</span><span className="nlu-count-badge">{content.length} / 30000</span></div>
              <textarea aria-label="Conteúdo do documento" rows={8} value={content} onChange={event => setContent(event.target.value)} disabled={!canEdit} maxLength={30000} placeholder="Descreva regras, prazos, respostas de perguntas frequentes ou procedimentos. Separe tópicos com linha em branco para facilitar a recuperação por trechos." required />
            </label>
            <label className={`kb-toggle-card${enabled ? ' is-on' : ''}`}>
              <span className="kb-toggle-text">
                <strong>Ativo nas respostas generativas (RAG)</strong>
                <span>{enabled ? 'A IA consulta este documento automaticamente quando relevante.' : 'Pausado: este documento fica salvo, mas não é enviado para a IA.'}</span>
              </span>
              <span className="kb-switch">
                <input type="checkbox" role="switch" checked={enabled} disabled={!canEdit} onChange={event => setEnabled(event.target.checked)} />
                <span className="kb-switch-track" aria-hidden="true" />
              </span>
            </label>
            <div className="kb-form-actions">
              <Button type="submit" disabled={!canEdit || !title.trim() || !content.trim()}>{busy ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Adicionar documento'}</Button>
              {editingId && <Button type="button" variant="outline" disabled={busy} onClick={resetForm}>Cancelar edição</Button>}
            </div>
          </form>}
        </div>
      </>}
    </>}
  </AppShell>
}
