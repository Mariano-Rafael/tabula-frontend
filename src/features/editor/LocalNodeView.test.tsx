import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { NodeProps } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocalNodeView, NodeActions } from './LocalCanvas'

vi.mock('@xyflow/react', async importOriginal => {
  const actual = await importOriginal<typeof import('@xyflow/react')>()
  return { ...actual, Handle: () => null, useUpdateNodeInternals: () => vi.fn() }
})

afterEach(cleanup)

describe('nós locais', () => {
  it('exibe a condição de entrada formatada no próprio nó', () => {
    const actions = { editing: false, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn() }
    const props = { id: 'node', type: 'text', data: { label: 'Saudação', conditionType: 'intent', conditionValue: 'saudacao' }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    expect(screen.getByText('# saudacao')).toBeInTheDocument()
    expect(screen.queryByText('Condição de entrada')).not.toBeInTheDocument()
  })

  it('exibe condição booleana sem prefixo de variável', () => {
    const actions = { editing: false, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn() }
    const props = { id: 'node', type: 'text', data: { label: 'Booleano', conditionType: 'boolean', conditionValue: 'false' }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    expect(screen.getByText('false')).toBeInTheDocument()
    expect(screen.queryByText('$ false')).not.toBeInTheDocument()
  })

  it('exibe condições já importadas no formato IBM', () => {
    const actions = { editing: false, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn() }
    const props = { id: 'node', type: 'ibmDialog', data: { label: 'Saudação', original: { conditions: '#saudacao' } }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    expect(screen.getByText('#saudacao')).toBeInTheDocument()
  })

  it('permite marcar um nó de texto para aguardar resposta', () => {
    const actions = { editing: true, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn() }
    const props = { id: 'node', type: 'text', data: { label: 'Saudação' }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    const toggle = screen.getByRole('button', { name: 'Aguardar resposta em Saudação' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(actions.setWait).toHaveBeenCalledWith('node', true)
  })

  it('reconhece perguntas existentes e impede alterar opções que sempre aguardam escolha', () => {
    const actions = { editing: true, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn() }
    const props = { id: 'old', type: 'question', data: { label: 'Nome' }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    const view = render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    expect(screen.getByRole('button', { name: 'Aguardar resposta em Nome' })).toHaveAttribute('aria-pressed', 'true')
    view.rerender(<NodeActions.Provider value={actions}><LocalNodeView {...props} type="options" /></NodeActions.Provider>)
    expect(screen.getByRole('button', { name: 'Aguardar resposta em Nome' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Aguardar resposta em Nome' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('permite editar e adicionar opções e solicitar exclusão', () => {
    const actions = { editing: true, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn() }
    const props = { id: 'node', type: 'options', data: { label: 'Escolha', outputs: [{ id: 'out', name: 'Sim' }] }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    fireEvent.change(screen.getByLabelText('Opção 1 de Escolha'), { target: { value: 'Não' } })
    expect(actions.renameOutput).toHaveBeenCalledWith('node', 'out', 'Não')
    fireEvent.click(screen.getByRole('button', { name: '+ Adicionar opção' }))
    expect(actions.addOutput).toHaveBeenCalledWith('node')
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Escolha' }))
    expect(actions.remove).toHaveBeenCalledWith('node')
  })

  it('deixa a condição em branco quando o nó sem condição vem diretamente de um nó de opções', () => {
    const baseActions = { editing: false, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn() }
    const props = { id: 'child', type: 'text', data: { label: 'Destino' }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    const view = render(<NodeActions.Provider value={baseActions}><LocalNodeView {...props} /></NodeActions.Provider>)
    expect(screen.getByText('Sem condição específica')).toBeInTheDocument()
    view.rerender(<NodeActions.Provider value={{ ...baseActions, optionTargetIds: new Set(['child']) }}><LocalNodeView {...props} /></NodeActions.Provider>)
    expect(screen.queryByText('Sem condição específica')).not.toBeInTheDocument()
  })

  it('exibe condição fixa Fallback para nós ligados por fallback', () => {
    const actions = { editing: false, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn(), fallbackTargetIds: new Set(['fb']) }
    const props = { id: 'fb', type: 'text', data: { label: 'Não entendi', conditionType: 'intent', conditionValue: 'antiga' }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    expect(screen.getByText('Fallback')).toBeInTheDocument()
    expect(screen.queryByText('# antiga')).not.toBeInTheDocument()
  })

  it('permite adicionar, editar, esconder e remover nota adesiva vinculada ao nó', () => {
    const setNote = vi.fn()
    const actions = { editing: true, remove: vi.fn(), renameOutput: vi.fn(), addOutput: vi.fn(), setWait: vi.fn(), setNote }
    const props = { id: 'node', type: 'text', data: { label: 'Saudação' }, selected: false, dragging: false, selectable: true, deletable: true, draggable: true, isConnectable: true, zIndex: 0, positionAbsoluteX: 0, positionAbsoluteY: 0 } satisfies NodeProps
    const view = render(<NodeActions.Provider value={actions}><LocalNodeView {...props} /></NodeActions.Provider>)
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar nota em Saudação' }))
    expect(setNote).toHaveBeenCalledWith('node', { text: '', color: 'yellow', collapsed: false })
    view.rerender(<NodeActions.Provider value={actions}><LocalNodeView {...props} data={{ label: 'Saudação', note: { text: 'Revisar texto', color: 'yellow', collapsed: false } }} /></NodeActions.Provider>)
    fireEvent.change(screen.getByLabelText('Nota de Saudação'), { target: { value: 'Aprovado' } })
    expect(setNote).toHaveBeenCalledWith('node', { text: 'Aprovado', color: 'yellow', collapsed: false })
    fireEvent.click(screen.getByRole('button', { name: 'Fechar nota de Saudação' }))
    expect(setNote).toHaveBeenCalledWith('node', { text: 'Revisar texto', color: 'yellow', collapsed: true })
    view.rerender(<NodeActions.Provider value={actions}><LocalNodeView {...props} data={{ label: 'Saudação', note: { text: 'Revisar texto', color: 'yellow', collapsed: true } }} /></NodeActions.Provider>)
    expect(screen.queryByLabelText('Nota de Saudação')).not.toBeInTheDocument()
    const badge = screen.getByRole('button', { name: 'Mostrar nota de Saudação' })
    expect(badge).toHaveClass('has-content')
    fireEvent.click(badge)
    expect(setNote).toHaveBeenCalledWith('node', { text: 'Revisar texto', color: 'yellow', collapsed: false })
  })
})
