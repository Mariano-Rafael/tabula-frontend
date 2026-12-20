import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { errorMessage, request } from '../../shared/api/client'
import { Button } from '../../shared/ui/button'
import { diffCanvasDocuments, type DiffCanvasDocument } from './versionDiff'

interface VersionSummary {
  id: string
  number: number
  name?: string
}

export function VersionDiffPanel({
  versions,
  initialBaseId,
  initialTargetId,
  onClose,
}: {
  versions: VersionSummary[]
  initialBaseId: string
  initialTargetId: string
  onClose: () => void
}) {
  const [baseId, setBaseId] = useState(initialBaseId)
  const [targetId, setTargetId] = useState(initialTargetId)

  const baseQuery = useQuery({
    queryKey: ['version-diff-doc', baseId],
    enabled: !!baseId,
    staleTime: 30_000,
    queryFn: async ({ signal }) => (await request<DiffCanvasDocument>(`/versions/${encodeURIComponent(baseId)}/canvas`, { signal })).data,
  })

  const targetQuery = useQuery({
    queryKey: ['version-diff-doc', targetId],
    enabled: !!targetId,
    staleTime: 30_000,
    queryFn: async ({ signal }) => (await request<DiffCanvasDocument>(`/versions/${encodeURIComponent(targetId)}/canvas`, { signal })).data,
  })

  const diff = useMemo(() => {
    if (!baseQuery.data || !targetQuery.data) return null
    return diffCanvasDocuments(baseQuery.data, targetQuery.data)
  }, [baseQuery.data, targetQuery.data])

  const labelOf = (v: VersionSummary) => v.name || `Versão ${v.number}`

  return <section className="panel version-diff-panel" aria-label="Comparação de versões">
    <div className="version-diff-header">
      <div>
        <span className="inspector-eyebrow">DIFF ENTRE VERSÕES</span>
        <h3>Comparar versões</h3>
      </div>
      <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
    </div>

    <div className="version-diff-pickers">
      <label>Versão base (A)
        <select value={baseId} onChange={event => setBaseId(event.target.value)}>
          {versions.map(v => <option key={v.id} value={v.id}>{labelOf(v)}</option>)}
        </select>
      </label>
      <span className="version-diff-arrow" aria-hidden="true">→</span>
      <label>Versão comparada (B)
        <select value={targetId} onChange={event => setTargetId(event.target.value)}>
          {versions.map(v => <option key={v.id} value={v.id}>{labelOf(v)}</option>)}
        </select>
      </label>
    </div>

    {(baseQuery.isPending || targetQuery.isPending) && <p className="muted" role="status">Carregando versões para comparação...</p>}
    {(baseQuery.isError || targetQuery.isError) && <p className="error-box" role="alert">{errorMessage(baseQuery.error || targetQuery.error)}</p>}

    {diff && <>
      <div className="version-diff-summary">
        <span className="diff-pill is-added">+{diff.summary.added} adicionado{diff.summary.added === 1 ? '' : 's'}</span>
        <span className="diff-pill is-modified">~{diff.summary.modified} alterado{diff.summary.modified === 1 ? '' : 's'}</span>
        <span className="diff-pill is-removed">−{diff.summary.removed} removido{diff.summary.removed === 1 ? '' : 's'}</span>
      </div>

      {diff.summary.total === 0 ? <p className="version-diff-equal">As duas versões possuem exatamente o mesmo conteúdo.</p> : <div className="version-diff-groups">
        {diff.nodes.length > 0 && <div className="version-diff-group">
          <h4>Nós ({diff.nodes.length})</h4>
          <ul>{diff.nodes.map(item => <li key={`${item.status}-${item.id}`} className={`diff-row is-${item.status}`}>
            <span className="diff-sign">{item.status === 'added' ? '+' : item.status === 'removed' ? '−' : '~'}</span>
            <div>
              <strong>{item.label}</strong>
              {item.changes && item.changes.length > 0 && <p>Alterado: {item.changes.join(', ')}</p>}
            </div>
          </li>)}</ul>
        </div>}

        {diff.edges.length > 0 && <div className="version-diff-group">
          <h4>Conexões ({diff.edges.length})</h4>
          <ul>{diff.edges.map(item => <li key={`${item.status}-${item.key}`} className={`diff-row is-${item.status}`}>
            <span className="diff-sign">{item.status === 'added' ? '+' : '−'}</span>
            <div><strong>{item.sourceLabel} → {item.targetLabel}</strong>{item.fallback && <p>Conexão de fallback</p>}</div>
          </li>)}</ul>
        </div>}

        {diff.variables.length > 0 && <div className="version-diff-group">
          <h4>Variáveis de contexto ({diff.variables.length})</h4>
          <ul>{diff.variables.map(item => <li key={`${item.status}-${item.name}`} className={`diff-row is-${item.status}`}>
            <span className="diff-sign">{item.status === 'added' ? '+' : item.status === 'removed' ? '−' : '~'}</span>
            <div>
              <strong>{item.name}</strong>
              {item.status === 'modified' && <p><code>{item.before}</code> → <code>{item.after}</code></p>}
              {item.status === 'added' && <p>Valor: <code>{item.after}</code></p>}
              {item.status === 'removed' && <p>Era: <code>{item.before}</code></p>}
            </div>
          </li>)}</ul>
        </div>}
      </div>}
    </>}
  </section>
}
