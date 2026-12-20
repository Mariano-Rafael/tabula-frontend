import { describe, expect, it } from 'vitest'
import { diffCanvasDocuments } from './versionDiff'

describe('diffCanvasDocuments', () => {
  it('retorna zero diferenças para documentos idênticos', () => {
    const doc = {
      nodes: [{ id: 'a', type: 'text', position: { x: 0, y: 0 }, data: { label: 'Início', text: 'Oi' } }],
      edges: [],
      variables: { cliente: 'Ana' },
    }
    const diff = diffCanvasDocuments(doc, structuredClone(doc))
    expect(diff.summary.total).toBe(0)
  })

  it('detecta nós adicionados, removidos, modificados, conexões e variáveis', () => {
    const base = {
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, data: { label: 'Início', text: 'Oi' } },
        { id: 'old', type: 'text', position: { x: 200, y: 0 }, data: { label: 'Antigo', text: 'X' } },
      ],
      edges: [{ id: 'e1', source: 'a', target: 'old' }],
      variables: { cliente: 'Ana', removida: '1' },
    }
    const target = {
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, data: { label: 'Início', text: 'Olá!', generative: true } },
        { id: 'new', type: 'options', position: { x: 200, y: 0 }, data: { label: 'Novo', text: 'Escolha' } },
      ],
      edges: [{ id: 'e2', source: 'a', target: 'new', data: { isFallback: true } }],
      variables: { cliente: 'Bruno', criada: '2' },
    }
    const diff = diffCanvasDocuments(base, target)
    expect(diff.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'a', status: 'modified', changes: expect.arrayContaining(['Resposta / Prompt', 'Tipo de resposta']) }),
      expect.objectContaining({ id: 'new', status: 'added' }),
      expect.objectContaining({ id: 'old', status: 'removed' }),
    ]))
    expect(diff.edges).toHaveLength(2)
    expect(diff.variables).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '$cliente', status: 'modified', before: 'Ana', after: 'Bruno' }),
      expect.objectContaining({ name: '$criada', status: 'added', after: '2' }),
      expect.objectContaining({ name: '$removida', status: 'removed', before: '1' }),
    ]))
    expect(diff.summary).toEqual({ added: 3, removed: 3, modified: 2, total: 8 })
  })
})
