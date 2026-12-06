import { useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../../shared/api/client'
import { Button } from '../../shared/ui/button'
import { confidencePercent, scoreSentiment, sentimentLabel, sentimentTone, type SentimentResult } from './sentiment'

export function SentimentScore({ text, disabled }: { text: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SentimentResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setResult(null); setError(null) }, [text])

  async function analyze() {
    const phrase = text.trim()
    if (!phrase || busy) return
    setBusy(true)
    setError(null)
    try {
      setResult(await scoreSentiment(phrase))
    } catch (cause) {
      setResult(null)
      setError(cause instanceof Error && !(cause instanceof ApiError) && !(cause instanceof TypeError) ? cause.message : errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const phrase = text.trim()
  const confidence = result ? confidencePercent(result.confidence) : null

  return <div className="sentiment-score">
    <Button type="button" variant="outline" disabled={disabled || busy || !phrase} onClick={() => void analyze()}>
      {busy ? 'Analisando…' : 'Analisar sentimento'}
    </Button>
    {result && <span className={`sentiment-badge sentiment-${sentimentTone(result.sentiment)}`} role="status">
      {sentimentLabel(result.sentiment)}{confidence ? ` · ${confidence}` : ''}
    </span>}
    {error && <span className="sentiment-error" role="alert">{error}</span>}
  </div>
}
