import { describe, expect, it } from 'vitest'
import { validateFlow } from './flowValidator'

describe('validateFlow', () => {
  it('não reporta alertas para fluxo válido e conectado', () => {
    const issues = validateFlow({
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, data: { label: 'Início', isStart: true, text: 'Olá $cliente' } },
        { id: 'b', type: 'text', position: { x: 300, y: 0 }, data: { label: 'Pagamento', conditionType: 'intent', conditionValue: 'alega_pagamento', text: 'Entendi: $input' } },
      ],
      edges: [{ id: 'e1', source: 'a', target: 'b' }],
      contextVariables: { cliente: 'Maria' },
      nluIntents: ['alega_pagamento'],
      nluEntities: [],
    })
    expect(issues).toEqual([])
  })

  it('detecta falta de nó de início, nó órfão, intenção ausente, variável não declarada e resposta vazia', () => {
    const issues = validateFlow({
      nodes: [
        { id: 'a', type: 'text', position: { x: 0, y: 0 }, data: { label: 'Solto', conditionType: 'intent', conditionValue: 'inexistente', text: 'Oi $fantasma' } },
        { id: 'b', type: 'text', position: { x: 300, y: 0 }, data: { label: 'Vazio', isOpen: true, text: '' } },
      ],
      edges: [],
      contextVariables: {},
      nluIntents: ['saudacao'],
      nluEntities: [],
    })
    expect(issues.map(i => i.id)).toEqual(expect.arrayContaining([
      'missing-start',
      'orphan-a',
      'missing-intent-a',
      'undeclared-vars-a',
      'empty-response-b',
    ]))
    expect(issues.some(i => i.id === 'orphan-b')).toBe(false)
  })
})
