import { describe, expect, it } from 'vitest'
import { computeAutoLayout } from './autoLayout'

describe('computeAutoLayout', () => {
  it('organiza nós conectados em colunas da esquerda para a direita a partir do nó de início', () => {
    const nodes = [
      { id: 'c', type: 'text', position: { x: 0, y: 0 }, data: { label: 'Fim' } },
      { id: 'a', type: 'text', position: { x: 500, y: 300 }, data: { label: 'Início', isStart: true } },
      { id: 'b', type: 'text', position: { x: 10, y: 10 }, data: { label: 'Meio' } },
    ]
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
    ]
    const result = computeAutoLayout(nodes, edges)
    const byId = new Map(result.map(n => [n.id, n.position]))
    expect(byId.get('a')!.x).toBeLessThan(byId.get('b')!.x)
    expect(byId.get('b')!.x).toBeLessThan(byId.get('c')!.x)
  })

  it('organiza nós filhos dentro de módulos sem quebrar o parentId', () => {
    const nodes = [
      { id: 'm1', type: 'group', position: { x: 400, y: 400 }, data: { label: 'Módulo', module: true } },
      { id: 'n1', type: 'text', parentId: 'm1', position: { x: 0, y: 0 }, data: { label: 'Filho 1' } },
      { id: 'n2', type: 'text', parentId: 'm1', position: { x: 0, y: 0 }, data: { label: 'Filho 2' } },
    ]
    const result = computeAutoLayout(nodes, [])
    const n1 = result.find(n => n.id === 'n1')!
    const n2 = result.find(n => n.id === 'n2')!
    expect(n1.parentId).toBe('m1')
    expect(n2.parentId).toBe('m1')
    expect(n1.position.x).not.toBe(n2.position.x)
  })
})
