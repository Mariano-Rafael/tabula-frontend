import { request } from '../../shared/api/client'

export interface SentimentResult {
  sentiment: string
  confidence: number | null
}

export type SentimentTone = 'positive' | 'negative' | 'neutral' | 'mixed'

const toneByLabel: Record<string, SentimentTone> = {
  POSITIVO: 'positive',
  NEGATIVO: 'negative',
  NEUTRO: 'neutral',
  MISTO: 'mixed',
}

const labelByLabel: Record<string, string> = {
  POSITIVO: 'Positivo',
  NEGATIVO: 'Negativo',
  NEUTRO: 'Neutro',
  MISTO: 'Misto',
}

function normalize(sentiment: string): string {
  return sentiment.trim().toUpperCase()
}

export function sentimentTone(sentiment: string): SentimentTone {
  return toneByLabel[normalize(sentiment)] ?? 'neutral'
}

export function sentimentLabel(sentiment: string): string {
  return labelByLabel[normalize(sentiment)] ?? sentiment.trim()
}

export function confidencePercent(confidence: number | null): string | null {
  if (confidence == null || !Number.isFinite(confidence)) return null
  const percent = Math.round(Math.abs(confidence) * 100)
  return `${Math.max(0, Math.min(100, percent))}%`
}

export async function scoreSentiment(text: string): Promise<SentimentResult> {
  const { data } = await request<SentimentResult>('/score', { method: 'POST', body: JSON.stringify({ text }) })
  if (!data || typeof data.sentiment !== 'string' || !data.sentiment.trim()) {
    throw new Error('A API retornou um resultado de sentimento inválido.')
  }
  return data
}
