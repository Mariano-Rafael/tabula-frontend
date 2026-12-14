import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate } from 'react-router'
import { z } from 'zod'
import brandSymbol from '../../assets/tabula-symbol.png'
import { ApiError, errorMessage, refreshCsrf, request } from '../../shared/api/client'
import { Button } from '../../shared/ui/button'
import { useAuth } from './AuthProvider'

interface AuthConfig {
  googleEnabled: boolean
  googleClientId: string
  allowSelfRegistration: boolean
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: { client_id: string; callback: (response: { credential?: string }) => void }) => void
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void
        }
      }
    }
  }
}

const loginSchema = z.object({
  email: z.string().trim().min(1, 'Informe seu e-mail.').email('Informe um e-mail válido.').max(254),
  password: z.string().min(1, 'Informe sua senha.'),
})
type LoginValues = z.infer<typeof loginSchema>

type AuthMode = 'login' | 'register' | 'reset'

function GoogleSignInButton({ clientId, onCredential, onError }: { clientId: string; onCredential: (credential: string) => Promise<void>; onError: (msg: string) => void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const callbackRef = useRef(onCredential)
  const errorRef = useRef(onError)
  callbackRef.current = onCredential
  errorRef.current = onError

  useEffect(() => {
    let cancelled = false
    function renderGoogle() {
      if (cancelled || !containerRef.current || !window.google?.accounts?.id) return
      containerRef.current.innerHTML = ''
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => {
          if (!response.credential) {
            errorRef.current('Não foi possível concluir o login com o Google.')
            return
          }
          void callbackRef.current(response.credential).catch(err => errorRef.current(errorMessage(err)))
        },
      })
      window.google.accounts.id.renderButton(containerRef.current, {
        theme: 'outline',
        size: 'large',
        width: '100%',
        text: 'continue_with',
        shape: 'pill',
        locale: 'pt-BR',
      })
    }

    if (window.google?.accounts?.id) {
      renderGoogle()
      return () => { cancelled = true }
    }

    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]')
    if (existing) {
      existing.addEventListener('load', renderGoogle)
      return () => { cancelled = true; existing.removeEventListener('load', renderGoogle) }
    }

    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = renderGoogle
    document.head.appendChild(script)
    return () => { cancelled = true }
  }, [clientId])

  return <div className="login-google-slot" ref={containerRef} aria-label="Continuar com Google" />
}

export function LoginPage() {
  const auth = useAuth()
  const [mode, setMode] = useState<AuthMode>('login')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Register state
  const [regName, setRegName] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [regCode, setRegCode] = useState('')
  const [regStep, setRegStep] = useState<'form' | 'code'>('form')

  // Password reset state
  const [resetEmail, setResetEmail] = useState('')
  const [resetCode, setResetCode] = useState('')
  const [resetPassword, setResetPassword] = useState('')
  const [resetStep, setResetStep] = useState<'email' | 'confirm'>('email')

  const authConfig = useQuery<AuthConfig>({
    queryKey: ['auth-config'],
    queryFn: async ({ signal }) => {
      try {
        return (await request<AuthConfig>('/auth/config', { signal, skipUnauthorized: true })).data
      } catch {
        return { googleEnabled: false, googleClientId: '', allowSelfRegistration: false }
      }
    },
    staleTime: 300_000,
    retry: false,
  })

  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })
  if (auth.account) return <Navigate to="/portfolios" replace />

  function switchMode(next: AuthMode) {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  const submitLogin = handleSubmit(async ({ email, password }) => {
    setError(null)
    setNotice(null)
    try { await auth.login(email, password) }
    catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'E-mail ou senha inválidos.' : errorMessage(err))
    } finally { setValue('password', '') }
  })

  async function submitRegisterRequest(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setNotice(null)
    if (!regName.trim() || !regEmail.trim() || regPassword.length < 8) {
      setError('Preencha nome, e-mail válido e senha com pelo menos 8 caracteres.')
      return
    }
    setBusy(true)
    try {
      await refreshCsrf()
      await request<void>('/auth/register/request', {
        method: 'POST',
        body: JSON.stringify({ name: regName.trim(), email: regEmail.trim(), password: regPassword }),
        skipUnauthorized: true,
      })
      setRegStep('code')
      setNotice(`Enviamos um código de 6 dígitos para ${regEmail.trim()}.`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitRegisterVerify(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setNotice(null)
    if (!/^\d{6}$/.test(regCode.trim())) {
      setError('Informe o código de 6 dígitos recebido no e-mail.')
      return
    }
    setBusy(true)
    try {
      await auth.verifyRegistration(regEmail.trim(), regCode.trim())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitResetRequest(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setNotice(null)
    if (!resetEmail.trim()) {
      setError('Informe seu e-mail.')
      return
    }
    setBusy(true)
    try {
      await refreshCsrf()
      await request<void>('/auth/password-reset/request', {
        method: 'POST',
        body: JSON.stringify({ email: resetEmail.trim() }),
        skipUnauthorized: true,
      })
      setResetStep('confirm')
      setNotice('Se existir uma conta ativa para este e-mail, enviamos um código de 6 dígitos.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitResetConfirm(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setNotice(null)
    if (!/^\d{6}$/.test(resetCode.trim()) || resetPassword.length < 8) {
      setError('Informe o código de 6 dígitos e uma nova senha com pelo menos 8 caracteres.')
      return
    }
    setBusy(true)
    try {
      await refreshCsrf()
      await request<void>('/auth/password-reset/confirm', {
        method: 'POST',
        body: JSON.stringify({ email: resetEmail.trim(), code: resetCode.trim(), newPassword: resetPassword }),
        skipUnauthorized: true,
      })
      setResetStep('email')
      setResetCode('')
      setResetPassword('')
      setMode('login')
      setNotice('Senha redefinida com sucesso. Entre com a nova senha.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const googleEnabled = !!authConfig.data?.googleEnabled && !!authConfig.data?.googleClientId
  const allowSelfRegistration = !!authConfig.data?.allowSelfRegistration

  return <main className="login-shell">
    <div className="login-intro">
      <svg className="login-graph" viewBox="0 0 480 360" fill="none" aria-hidden="true" focusable="false">
        <g stroke="currentColor" strokeWidth="1">
          <path d="M22 265h92a40 40 0 0 0 40-40v-32a40 40 0 0 1 40-40h62a40 40 0 0 0 40-40V64" />
          <path d="M154 193v26a40 40 0 0 0 40 40h103a40 40 0 0 0 40-40v-28a40 40 0 0 1 40-40h81" />
          <path d="M256 153h35a40 40 0 0 1 40 40v47a40 40 0 0 0 40 40h69" />
        </g>
        <g fill="var(--brand-navy)" stroke="currentColor" strokeWidth="1.5">
          <circle cx="22" cy="265" r="5" /><circle cx="154" cy="193" r="7" />
          <circle cx="256" cy="153" r="5" /><circle cx="296" cy="64" r="5" />
          <circle cx="337" cy="191" r="5" /><circle cx="458" cy="151" r="5" />
          <circle cx="440" cy="280" r="7" />
        </g>
      </svg>
      <div className="login-brand"><img className="brand-mark" src={brandSymbol} alt="" /><span>Tabula</span></div>
      <div className="login-intro-content">
        <p className="login-kicker">CLAREZA PARA CRIAR</p>
        <h1>Organize, crie e atualize seus bots de conversação em um só lugar, com recursos visuais e <em>muito mais facilidade.</em></h1>
        <p className="login-description">Crie, organize e exporte seus fluxos em um só lugar.</p>
      </div>
    </div>
    <section className="login-card">
      <p className="login-card-kicker">BEM-VINDO AO TABULA</p>
      {allowSelfRegistration && mode !== 'reset' && (
        <div className="login-mode-tabs" role="tablist" aria-label="Modo de acesso">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>Entrar</button>
          <button type="button" role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => switchMode('register')}>Criar conta</button>
        </div>
      )}

      {mode === 'login' && <>
        <h2>Entrar na sua conta</h2>
        <p className="muted">Use suas credenciais{googleEnabled ? ' ou entre com sua conta Google' : ' fornecidas pelo administrador'}.</p>
        {auth.expired && <p className="notice" role="status">Sua sessão expirou. Entre novamente para continuar.</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="error-box" role="alert">{error}</p>}
        {googleEnabled && <>
          <GoogleSignInButton
            clientId={authConfig.data!.googleClientId}
            onCredential={async credential => {
              setError(null)
              await auth.loginWithGoogle(credential)
            }}
            onError={msg => setError(msg)}
          />
          <div className="login-divider"><span>ou continue com e-mail</span></div>
        </>}
        <form onSubmit={submitLogin} noValidate className="form-stack">
          <label>E-mail<input type="email" autoComplete="username" {...register('email')} aria-invalid={!!errors.email} />{errors.email && <span className="field-error">{errors.email.message}</span>}</label>
          <label>Senha<input type="password" autoComplete="current-password" {...register('password')} aria-invalid={!!errors.password} />{errors.password && <span className="field-error">{errors.password.message}</span>}</label>
          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Entrando...' : 'Entrar'}</Button>
        </form>
        <div className="login-secondary-links">
          <button type="button" className="text-link" onClick={() => { setResetStep('email'); switchMode('reset') }}>Esqueci minha senha</button>
        </div>
      </>}

      {mode === 'register' && <>
        <h2>Criar sua conta</h2>
        <p className="muted">{regStep === 'form' ? 'Enviaremos um código de 6 dígitos para confirmar seu e-mail.' : 'Digite o código enviado para concluir seu cadastro.'}</p>
        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="error-box" role="alert">{error}</p>}
        {regStep === 'form' ? (
          <form onSubmit={event => void submitRegisterRequest(event)} className="form-stack">
            <label>Nome<input type="text" value={regName} onChange={e => setRegName(e.target.value)} maxLength={120} required /></label>
            <label>E-mail<input type="email" value={regEmail} onChange={e => setRegEmail(e.target.value)} maxLength={254} required /></label>
            <label>Senha<input type="password" value={regPassword} onChange={e => setRegPassword(e.target.value)} minLength={8} maxLength={72} placeholder="Mínimo de 8 caracteres" required /></label>
            <Button type="submit" disabled={busy}>{busy ? 'Enviando código...' : 'Enviar código de verificação'}</Button>
          </form>
        ) : (
          <form onSubmit={event => void submitRegisterVerify(event)} className="form-stack">
            <label>Código de verificação (6 dígitos)
              <input type="text" inputMode="numeric" pattern="\d{6}" maxLength={6} value={regCode} onChange={e => setRegCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" required />
            </label>
            <Button type="submit" disabled={busy}>{busy ? 'Confirmando...' : 'Confirmar e entrar'}</Button>
            <div className="login-secondary-links">
              <button type="button" className="text-link" disabled={busy} onClick={() => { setRegStep('form'); setError(null) }}>Voltar e alterar dados</button>
            </div>
          </form>
        )}
      </>}

      {mode === 'reset' && <>
        <h2>Redefinir senha</h2>
        <p className="muted">{resetStep === 'email' ? 'Informe seu e-mail para receber o código de verificação.' : 'Informe o código de 6 dígitos e defina uma nova senha.'}</p>
        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="error-box" role="alert">{error}</p>}
        {resetStep === 'email' ? (
          <form onSubmit={event => void submitResetRequest(event)} className="form-stack">
            <label>E-mail<input type="email" value={resetEmail} onChange={e => setResetEmail(e.target.value)} maxLength={254} required /></label>
            <Button type="submit" disabled={busy}>{busy ? 'Enviando...' : 'Enviar código'}</Button>
          </form>
        ) : (
          <form onSubmit={event => void submitResetConfirm(event)} className="form-stack">
            <label>Código (6 dígitos)
              <input type="text" inputMode="numeric" pattern="\d{6}" maxLength={6} value={resetCode} onChange={e => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" required />
            </label>
            <label>Nova senha<input type="password" value={resetPassword} onChange={e => setResetPassword(e.target.value)} minLength={8} maxLength={72} placeholder="Mínimo de 8 caracteres" required /></label>
            <Button type="submit" disabled={busy}>{busy ? 'Salvando...' : 'Redefinir senha'}</Button>
          </form>
        )}
        <div className="login-secondary-links">
          <button type="button" className="text-link" onClick={() => switchMode('login')}>Voltar para o login</button>
        </div>
      </>}
    </section>
  </main>
}
