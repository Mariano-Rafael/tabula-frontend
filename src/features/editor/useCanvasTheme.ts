import { useCallback, useState } from 'react'

export type CanvasTheme = 'light' | 'dark'
const STORAGE_KEY = 'tabula.canvas-theme'

export function useCanvasTheme() {
  const [theme, setTheme] = useState<CanvasTheme>(() => {
    try { return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light' } catch { return 'light' }
  })
  const toggle = useCallback(() => {
    setTheme(previous => {
      const next: CanvasTheme = previous === 'light' ? 'dark' : 'light'
      try { localStorage.setItem(STORAGE_KEY, next) } catch { /* armazenamento indisponível */ }
      return next
    })
  }, [])
  return { theme, toggle }
}
