import { describe, expect, it } from 'vitest'
import { chooseOption, createSession, nodeOptions, sendMessage, type RuntimeEdge, type RuntimeNode } from './localRuntime'

const node = (id: string, data: RuntimeNode['data'], type: string = 'text'): RuntimeNode => ({ id, type, data })
const edge = (source: string, target: string, sourceHandle?: string): RuntimeEdge => ({ id: `${source}->${target}`, source, target, sourceHandle })

describe('localRuntime', () => {
  it('responde ao nó de início marcado assim que a sessão abre', () => {
    const nodes = [node('a', { label: 'Boas-vindas', text: 'Olá! Como posso ajudar?' })]
    const session = createSession(nodes, [])
    expect(session.messages).toHaveLength(1)
    expect(session.messages[0].role).toBe('bot')
    expect(session.messages[0].text).toBe('Olá! Como posso ajudar?')
    expect(session.currentNodeId).toBe('a')
  })

  it('segue uma ligação única e encadeia respostas até um nó de opções', () => {
    const nodes = [
      node('start', { label: 'Início', text: 'Bem-vindo' }),
      node('menu', { label: 'Menu', text: 'Escolha:', outputs: [{ id: 'o1', name: 'A' }, { id: 'o2', name: 'B' }] }, 'options'),
    ]
    const edges = [edge('start', 'menu', '__tabula_default_output__')]
    const session = createSession(nodes, edges)
    expect(session.messages.map(message => message.role)).toEqual(['bot', 'bot'])
    expect(session.messages[1].options).toHaveLength(2)
    expect(session.currentNodeId).toBe('menu')
  })

  it('avança para o filho cuja condição (intenção) casa com o texto', () => {
    const nodes = [
      node('start', { label: 'Início', text: 'Oi' }),
      node('x', { label: 'X', conditionType: 'intent', conditionValue: 'pagamento', text: 'Sobre pagamento' }),
    ]
    const edges = [edge('start', 'x')]
    const session = createSession(nodes, edges)
    expect(session.messages.map(message => message.text)).toEqual(['Oi'])
    const after = sendMessage(session, nodes, edges, 'quero saber sobre pagamento')
    expect(after.messages.at(-1)?.text).toBe('Sobre pagamento')
    expect(after.currentNodeId).toBe('x')
  })

  it('seleciona opção digitando o rótulo do botão', () => {
    const nodes = [
      node('menu', { label: 'Menu', text: 'Escolha:', outputs: [{ id: 'o1', name: 'Suporte' }] }, 'options'),
      node('suporte', { label: 'Suporte', text: 'Vou te ajudar.' }),
    ]
    const edges = [edge('menu', 'suporte', 'o1')]
    const session = createSession(nodes, edges)
    const after = sendMessage(session, nodes, edges, 'suporte')
    expect(after.messages.at(-1)?.text).toBe('Vou te ajudar.')
  })

  it('chooseOption segue a ligação da saída clicada', () => {
    const nodes = [
      node('menu', { label: 'Menu', text: 'Escolha:', outputs: [{ id: 'o1', name: 'A' }, { id: 'o2', name: 'B' }] }, 'options'),
      node('a', { label: 'A', text: 'Você escolheu A.' }),
      node('b', { label: 'B', text: 'Você escolheu B.' }),
    ]
    const edges = [edge('menu', 'a', 'o1'), edge('menu', 'b', 'o2')]
    const session = createSession(nodes, edges)
    const after = chooseOption(session, nodes, edges, 'o2')
    expect(after.messages.at(-1)?.text).toBe('Você escolheu B.')
  })

  it('nó pergunta pausa a execução e só avança após a resposta do usuário', () => {
    const nodes = [
      node('question', { label: 'Nome', text: 'Qual é o seu nome?' }, 'question'),
      node('done', { label: 'Pronto', text: 'Obrigado!' }),
    ]
    const edges = [edge('question', 'done')]
    const session = createSession(nodes, edges)
    expect(session.currentNodeId).toBe('question')
    expect(session.messages.map(message => message.text)).toEqual(['Qual é o seu nome?'])
    const after = sendMessage(session, nodes, edges, 'Maria')
    expect(after.currentNodeId).toBe('done')
    expect(after.messages.at(-1)?.text).toBe('Obrigado!')
  })

  it('aguarda no nó de texto marcado e avança após a resposta', () => {
    const nodes = [node('start', { text: 'Qual seu nome?', waitForUserInput: true }), node('next', { text: 'Obrigado!' })]
    const edges = [edge('start', 'next')]
    const session = createSession(nodes, edges)
    expect(session.messages.map(message => message.text)).toEqual(['Qual seu nome?'])
    const next = sendMessage(session, nodes, edges, 'Maria')
    expect(next.messages.at(-1)?.text).toBe('Obrigado!')
  })

  it('permite desmarcar uma pergunta legada para avançar automaticamente', () => {
    const nodes = [node('start', { text: 'Oi', waitForUserInput: false }, 'question'), node('next', { text: 'Continuando' })]
    const session = createSession(nodes, [edge('start', 'next')])
    expect(session.messages.map(message => message.text)).toEqual(['Oi', 'Continuando'])
  })

  it('cai no fallback quando nada casa', () => {
    const nodes = [node('start', { label: 'Início', text: 'Oi' })]
    const session = createSession(nodes, [])
    const after = sendMessage(session, nodes, [], 'assunto qualquer')
    expect(after.messages.at(-1)?.text).toBe('Não encontrei uma resposta para isso.')
  })

  it('avalia validação $variavel == "valor" contra o contexto', () => {
    const nodes = [
      node('start', { label: 'Início', text: 'Oi', variables: [{ id: 'v', name: '$tipo', value: 'vip', scope: 'context' }] }),
      node('vip', { label: 'Vip', conditionType: 'validation', conditionValue: '$tipo == "vip"', text: 'Atendimento vip' }),
    ]
    const edges = [edge('start', 'vip')]
    const session = createSession(nodes, edges)
    const after = sendMessage(session, nodes, edges, 'ok')
    expect(after.messages.at(-1)?.text).toBe('Atendimento vip')
  })

  it('condição booleana true casa sempre e false nunca, sem prefixo de variável', () => {
    const nodes = [
      node('start', { label: 'Início', text: 'Oi' }),
      node('true', { label: 'Sempre', conditionType: 'boolean', conditionValue: 'true', text: 'Condição verdadeira' }),
      node('false', { label: 'Nunca', conditionType: 'boolean', conditionValue: 'false', text: 'Não deve aparecer' }),
    ]
    const edges = [edge('start', 'true'), edge('start', 'false')]
    const session = createSession(nodes, edges)
    const after = sendMessage(session, nodes, edges, 'qualquer resposta')
    expect(after.messages.at(-1)?.text).toBe('Condição verdadeira')
  })

  it('nó aberto (isOpen) casa globalmente sem condição', () => {
    const nodes = [
      node('start', { label: 'Início', text: 'Oi' }),
      node('help', { label: 'Ajuda', isOpen: true, text: 'Aqui está a ajuda.' }),
    ]
    const session = createSession(nodes, [])
    const after = sendMessage(session, nodes, [], 'qualquer coisa')
    expect(after.messages.at(-1)?.text).toBe('Aqui está a ajuda.')
  })

  it('nodeOptions usa saída padrão quando não há saídas', () => {
    const options = nodeOptions(node('x', { label: 'X', text: '' }, 'options'))
    expect(options).toEqual([{ id: '__tabula_default_output__', label: 'Continuar' }])
  })
})
