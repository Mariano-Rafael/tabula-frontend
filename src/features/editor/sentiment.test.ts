import { describe, expect, it } from 'vitest'
import { confidencePercent, sentimentLabel, sentimentTone } from './sentiment'

describe('sentimento (mapeamento e formatação)', () => {
  it('mapeia os rótulos IBM para tom e rótulo amigável', () => {
    expect(sentimentTone('POSITIVO')).toBe('positive')
    expect(sentimentTone('NEGATIVO')).toBe('negative')
    expect(sentimentTone('NEUTRO')).toBe('neutral')
    expect(sentimentTone('MISTO')).toBe('mixed')
    expect(sentimentTone('  desconhecido ')).toBe('neutral')
    expect(sentimentLabel('NEGATIVO')).toBe('Negativo')
    expect(sentimentLabel('NEUTRO')).toBe('Neutro')
    expect(sentimentLabel(' algo novo ')).toBe('algo novo')
  })

  it('formata a confiança como porcentagem absoluta e trata ausência', () => {
    expect(confidencePercent(-0.8944)).toBe('89%')
    expect(confidencePercent(0.5)).toBe('50%')
    expect(confidencePercent(1.4)).toBe('100%')
    expect(confidencePercent(null)).toBeNull()
    expect(confidencePercent(Number.NaN)).toBeNull()
  })
})
