import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AppShell } from '../../shared/ui/AppShell'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { DOC_SECTIONS, type DocSection } from './docsContent'
import './docs.css'

const GROUPS: DocSection['group'][] = ['Conceitos', 'Construção', 'IA & NLU', 'Publicação & Análise']

export function DocsPage() {
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string>(DOC_SECTIONS[0].id)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return DOC_SECTIONS
    return DOC_SECTIONS.filter(sec => {
      const hay = [
        sec.title,
        sec.eyebrow,
        sec.summary,
        ...sec.keywords,
        ...(sec.paragraphs ?? []),
        ...(sec.cards ?? []).map(c => `${c.title} ${c.description}`),
        ...(sec.steps ?? []).map(s => `${s.title} ${s.detail}`),
        ...(sec.table?.rows.flat() ?? []),
      ].join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [query])

  const activeSection = filtered.find(s => s.id === activeId) ?? filtered[0] ?? null
  const activeIndex = activeSection ? filtered.findIndex(s => s.id === activeSection.id) : -1
  const prevSection = activeIndex > 0 ? filtered[activeIndex - 1] : null
  const nextSection = activeIndex >= 0 && activeIndex < filtered.length - 1 ? filtered[activeIndex + 1] : null

  async function copyCode(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey(curr => (curr === key ? null : curr)), 1800)
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  }

  return (
    <AppShell workspaceClassName="portfolios-workspace docs-workspace" footer={<CatalogFooter />}>
      <div className="docs-page-heading">
        <div>
          <p className="eyebrow">GUIA DE USO · CENTRAL DE AJUDA</p>
          <h1>Documentação<span>.</span></h1>
          <p className="muted">Aprenda como montar fluxos, treinar NLU, usar IA com RAG, Agentes, Chamadas de API e publicar seu assistente.</p>
        </div>
        <Link className="docs-cta-link" to="/portfolios">Ir para Portfólios <span aria-hidden="true">↗</span></Link>
      </div>

      <div className="docs-layout">
        <aside className="docs-sidebar" aria-label="Índice da documentação">
          <div className="docs-search-wrap">
            <label htmlFor="docs-search" className="sr-only">Buscar na documentação</label>
            <input
              id="docs-search"
              type="search"
              className="docs-search-input"
              placeholder="Buscar recurso (ex.: RAG, webhook, Ctrl+K)..."
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>

          {filtered.length === 0 ? (
            <p className="docs-sidebar-empty">Nenhum tópico encontrado para “{query}”.</p>
          ) : (
            <nav className="docs-nav">
              {GROUPS.map(group => {
                const items = filtered.filter(s => s.group === group)
                if (!items.length) return null
                return (
                  <div className="docs-nav-group" key={group}>
                    <span className="docs-nav-group-title">{group}</span>
                    <ul>
                      {items.map(item => (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={`docs-nav-item${activeSection?.id === item.id ? ' is-active' : ''}`}
                            onClick={() => setActiveId(item.id)}
                          >
                            {item.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </nav>
          )}
        </aside>

        <article className="docs-content">
          {!activeSection ? (
            <div className="docs-empty-state">
              <h2>Nenhum resultado encontrado</h2>
              <p className="muted">Tente buscar por termos como <code>NLU</code>, <code>Agente</code>, <code>RAG</code>, <code>API</code>, <code>Widget</code> ou <code>CSV</code>.</p>
              <button type="button" className="docs-reset-btn" onClick={() => setQuery('')}>Limpar busca</button>
            </div>
          ) : (
            <>
              <header className="docs-article-header">
                <span className="docs-article-eyebrow">{activeSection.eyebrow}</span>
                <h2>{activeSection.title}</h2>
                <p className="docs-article-summary">{activeSection.summary}</p>
              </header>

              {activeSection.paragraphs?.map((text, idx) => (
                <p className="docs-paragraph" key={idx}>{text}</p>
              ))}

              {activeSection.cards && (
                <div className="docs-card-grid">
                  {activeSection.cards.map(card => (
                    <div className="docs-feature-card" key={card.title}>
                      {card.badge && <span className="docs-card-badge">{card.badge}</span>}
                      <h3>{card.title}</h3>
                      <p>{card.description}</p>
                    </div>
                  ))}
                </div>
              )}

              {activeSection.steps && (
                <div className="docs-block">
                  <h3 className="docs-block-title">Como usar na prática</h3>
                  <ol className="docs-steps-list">
                    {activeSection.steps.map((step, index) => (
                      <li key={step.title}>
                        <span className="docs-step-num" aria-hidden="true">{index + 1}</span>
                        <div>
                          <strong>{step.title}</strong>
                          <p>{step.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {activeSection.table && (
                <div className="docs-block">
                  <div className="docs-table-wrap">
                    <table className="docs-table">
                      <thead>
                        <tr>
                          {activeSection.table.headers.map(h => <th key={h}>{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {activeSection.table.rows.map((row, idx) => (
                          <tr key={idx}>
                            <td><code>{row[0]}</code></td>
                            <td>{row[1]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeSection.snippets?.map((snippet, idx) => {
                const key = `${activeSection.id}:${idx}`
                return (
                  <div className="docs-snippet" key={key}>
                    <div className="docs-snippet-head">
                      <span>{snippet.label}</span>
                      <button
                        type="button"
                        className="docs-copy-btn"
                        onClick={() => void copyCode(key, snippet.code)}
                      >
                        {copiedKey === key ? '✓ Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <pre><code>{snippet.code}</code></pre>
                  </div>
                )
              })}

              {activeSection.callout && (
                <div className={`docs-callout docs-callout-${activeSection.callout.tone}`}>
                  <strong>{activeSection.callout.title}</strong>
                  <p>{activeSection.callout.text}</p>
                </div>
              )}

              <footer className="docs-pager">
                {prevSection ? (
                  <button type="button" className="docs-pager-btn" onClick={() => setActiveId(prevSection.id)}>
                    <span>← Anterior</span>
                    <strong>{prevSection.title}</strong>
                  </button>
                ) : <div />}
                {nextSection ? (
                  <button type="button" className="docs-pager-btn docs-pager-next" onClick={() => setActiveId(nextSection.id)}>
                    <span>Próximo →</span>
                    <strong>{nextSection.title}</strong>
                  </button>
                ) : null}
              </footer>
            </>
          )}
        </article>
      </div>
    </AppShell>
  )
}
