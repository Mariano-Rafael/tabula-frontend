import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from '@xyflow/react'

export type CanvasEdgeData = { color?: string; label?: string; isFallback?: boolean }
type CanvasEdgeType = Edge<CanvasEdgeData, 'canvas'>

export function CanvasEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, style, markerEnd, label }: EdgeProps<CanvasEdgeType>) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  const isFallback = data?.isFallback === true
  const color = isFallback ? '#f59e0b' : (data?.color ?? '#a78bfa')
  const baseLabel = label ?? data?.label
  const displayLabel = isFallback ? (baseLabel ? `${baseLabel} · Fallback` : 'Fallback') : baseLabel
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ ...style, stroke: color, strokeWidth: style?.strokeWidth ?? 2, ...(isFallback ? { strokeDasharray: '6 4' } : {}) }} />
    <circle r="4" fill={color} className="canvas-edge-dot"><animateMotion dur="2s" repeatCount="indefinite" path={path} /></circle>
    {displayLabel && <EdgeLabelRenderer><span className={`canvas-edge-label${isFallback ? ' canvas-edge-label-fallback' : ''}`} style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>{displayLabel}</span></EdgeLabelRenderer>}
  </>
}

export const canvasEdgeTypes = { canvas: CanvasEdge }
