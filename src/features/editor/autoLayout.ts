import type { Edge, Node } from '@xyflow/react'

type LayoutNode = Node<Record<string, unknown>>

const COLUMN_GAP = 360
const ROW_GAP = 250
const START_X = 80
const START_Y = 80

/**
 * Organiza os nós do canvas em um layout horizontal (esquerda → direita) limpo,
 * preservando nós filhos dentro de seus respectivos módulos.
 */
export function computeAutoLayout<T extends LayoutNode>(nodes: T[], edges: Edge[]): T[] {
  if (nodes.length === 0) return nodes

  const childrenByParent = new Map<string, T[]>()
  const topLevel: T[] = []
  for (const node of nodes) {
    if (node.parentId) {
      const list = childrenByParent.get(node.parentId) ?? []
      list.push(node)
      childrenByParent.set(node.parentId, list)
    } else {
      topLevel.push(node)
    }
  }

  const topIds = new Set(topLevel.map(node => node.id))
  const outgoing = new Map<string, string[]>()
  const incomingCount = new Map<string, number>()
  for (const id of topIds) {
    outgoing.set(id, [])
    incomingCount.set(id, 0)
  }

  for (const edge of edges) {
    if (!topIds.has(edge.source) || !topIds.has(edge.target) || edge.source === edge.target) continue
    outgoing.get(edge.source)!.push(edge.target)
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1)
  }

  // Raízes: primeiro nó de início, depois nós sem entrada (ordenados por posição atual para estabilidade)
  const sortedTop = [...topLevel].sort((a, b) => {
    const aStart = a.data?.isStart === true ? 0 : 1
    const bStart = b.data?.isStart === true ? 0 : 1
    if (aStart !== bStart) return aStart - bStart
    return (a.position.y - b.position.y) || (a.position.x - b.position.x)
  })

  const roots = sortedTop.filter(node => node.data?.isStart === true || (incomingCount.get(node.id) ?? 0) === 0)
  if (roots.length === 0 && sortedTop.length > 0) roots.push(sortedTop[0])

  const depth = new Map<string, number>()
  const queue: string[] = []
  for (const root of roots) {
    if (!depth.has(root.id)) {
      depth.set(root.id, 0)
      queue.push(root.id)
    }
  }

  while (queue.length > 0) {
    const current = queue.shift()!
    const nextDepth = (depth.get(current) ?? 0) + 1
    for (const target of outgoing.get(current) ?? []) {
      if (!depth.has(target)) {
        depth.set(target, nextDepth)
        queue.push(target)
      }
    }
  }

  // Qualquer nó restante (ex.: ciclos desconectados) entra em uma faixa própria
  const unreachable: T[] = []
  for (const node of sortedTop) {
    if (!depth.has(node.id)) unreachable.push(node)
  }

  const columns = new Map<number, T[]>()
  for (const node of sortedTop) {
    const col = depth.get(node.id)
    if (col === undefined) continue
    const list = columns.get(col) ?? []
    list.push(node)
    columns.set(col, list)
  }

  const positions = new Map<string, { x: number; y: number }>()
  const moduleSizes = new Map<string, { width: number; height: number }>()

  // Calcula tamanho dos módulos a partir dos seus filhos
  for (const [parentId, children] of childrenByParent.entries()) {
    const cols = Math.min(2, Math.max(1, children.length))
    const rows = Math.ceil(children.length / cols)
    moduleSizes.set(parentId, {
      width: Math.max(540, 48 + cols * 300),
      height: Math.max(300, 80 + rows * 230),
    })
    children.forEach((child, idx) => {
      positions.set(child.id, {
        x: 24 + (idx % cols) * 300,
        y: 56 + Math.floor(idx / cols) * 230,
      })
    })
  }

  let maxBottom = START_Y
  const colKeys = [...columns.keys()].sort((a, b) => a - b)
  let currentX = START_X

  for (const col of colKeys) {
    const list = columns.get(col) ?? []
    let currentY = START_Y
    let colWidth = COLUMN_GAP
    for (const node of list) {
      positions.set(node.id, { x: currentX, y: currentY })
      const modSize = moduleSizes.get(node.id)
      const height = modSize ? modSize.height + 60 : ROW_GAP
      const width = modSize ? modSize.width + 80 : COLUMN_GAP
      if (width > colWidth) colWidth = width
      currentY += height
      if (currentY > maxBottom) maxBottom = currentY
    }
    currentX += colWidth
  }

  if (unreachable.length > 0) {
    const baseY = maxBottom + 80
    unreachable.forEach((node, idx) => {
      positions.set(node.id, {
        x: START_X + (idx % 4) * COLUMN_GAP,
        y: baseY + Math.floor(idx / 4) * ROW_GAP,
      })
    })
  }

  return nodes.map(node => {
    const pos = positions.get(node.id)
    const modSize = moduleSizes.get(node.id)
    if (!pos && !modSize) return node
    return {
      ...node,
      ...(pos ? { position: pos } : {}),
      ...(modSize ? { style: { ...node.style, width: modSize.width, height: modSize.height } } : {}),
    }
  })
}
