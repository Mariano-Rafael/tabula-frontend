import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { errorMessage, request } from '../../shared/api/client'
import { AppShell } from '../../shared/ui/AppShell'
import { Button } from '../../shared/ui/button'
import { CatalogFooter } from '../../shared/ui/CatalogVisuals'
import { useConfirm } from '../../shared/ui/ConfirmDialog'
import { useAuth, type Account } from '../auth/AuthProvider'
import './users.css'

type UserFilter = 'all' | 'active' | 'inactive' | 'admin' | 'google'

function formatDate(iso?: string | null) {
  if (!iso) return 'Nunca'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('pt-BR')
}

function providerLabel(provider?: string) {
  if (provider === 'GOOGLE') return 'Google'
  if (provider === 'BOTH') return 'Google + Senha'
  return 'Senha'
}

export function UsersPage() {
  const auth = useAuth()
  const queryClient = useQueryClient()
  const confirm = useConfirm()

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<UserFilter>('all')
  const [showCreate, setShowCreate] = useState(false)
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newAdmin, setNewAdmin] = useState(false)

  const [resetTarget, setResetTarget] = useState<Account | null>(null)
  const [resetPassword, setResetPassword] = useState('')

  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: async ({ signal }) => (await request<Account[]>('/admin/users', { signal })).data,
  })

  const users = usersQuery.data ?? []
  const totalCount = users.length
  const activeCount = users.filter(u => u.active).length
  const adminCount = users.filter(u => u.admin).length
  const googleCount = users.filter(u => u.authProvider === 'GOOGLE' || u.authProvider === 'BOTH').length

  const needle = search.trim().toLowerCase()
  const filtered = users.filter(user => {
    if (filter === 'active' && !user.active) return false
    if (filter === 'inactive' && user.active) return false
    if (filter === 'admin' && !user.admin) return false
    if (filter === 'google' && user.authProvider !== 'GOOGLE' && user.authProvider !== 'BOTH') return false
    if (needle && !user.name.toLowerCase().includes(needle) && !user.email.toLowerCase().includes(needle)) return false
    return true
  })

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ['admin-users'] })
  }

  async function createUser(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setNotice(null)
    setBusyId('create')
    try {
      await request<Account>('/admin/users', {
        method: 'POST',
        body: JSON.stringify({ name: newName.trim(), email: newEmail.trim(), password: newPassword, admin: newAdmin }),
      })
      setNewName('')
      setNewEmail('')
      setNewPassword('')
      setNewAdmin(false)
      setShowCreate(false)
      setNotice('Usuário criado com sucesso.')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function toggleActive(user: Account) {
    const next = !user.active
    const ok = await confirm(next
      ? `Reativar a conta de ${user.name} (${user.email})?`
      : `Desativar a conta de ${user.name} (${user.email})? As sessões ativas serão encerradas.`)
    if (!ok) return
    setError(null)
    setNotice(null)
    setBusyId(user.id)
    try {
      await request<Account>(`/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: next }),
      })
      setNotice(next ? `Conta de ${user.name} ativada.` : `Conta de ${user.name} desativada.`)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function toggleAdmin(user: Account) {
    const next = !user.admin
    const ok = await confirm(next
      ? `Conceder permissão de administrador para ${user.name}?`
      : `Remover permissão de administrador de ${user.name}?`)
    if (!ok) return
    setError(null)
    setNotice(null)
    setBusyId(user.id)
    try {
      await request<Account>(`/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ admin: next }),
      })
      setNotice(next ? `${user.name} agora é administrador.` : `Permissão de administrador removida de ${user.name}.`)
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function revokeSessions(user: Account) {
    if (!await confirm(`Encerrar todas as sessões ativas de ${user.name}?`)) return
    setError(null)
    setNotice(null)
    setBusyId(user.id)
    try {
      await request<void>(`/admin/users/${encodeURIComponent(user.id)}/revoke-sessions`, { method: 'POST' })
      setNotice(`Sessões de ${user.name} encerradas.`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function submitResetPassword(event: FormEvent) {
    event.preventDefault()
    if (!resetTarget) return
    setError(null)
    setNotice(null)
    setBusyId(resetTarget.id)
    try {
      await request<void>(`/admin/users/${encodeURIComponent(resetTarget.id)}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPassword }),
      })
      setNotice(`Nova senha definida para ${resetTarget.name}.`)
      setResetTarget(null)
      setResetPassword('')
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  return <AppShell workspaceClassName="portfolios-workspace users-workspace" footer={<CatalogFooter />}>
    <div className="users-page-heading">
      <div>
        <p className="eyebrow">ADMINISTRAÇÃO</p>
        <h1>Usuários e acessos<span>.</span></h1>
        <p className="muted">Gerencie contas, permissões de administrador, logins com Google e sessões ativas.</p>
      </div>
      <Button onClick={() => { setShowCreate(v => !v); setError(null) }}>{showCreate ? 'Fechar formulário' : 'Novo usuário'}</Button>
    </div>

    {notice && <p className="notice" role="status">{notice}</p>}
    {error && <p className="error-box" role="alert">{error}</p>}

    {showCreate && (
      <form className="panel users-create-panel" onSubmit={event => void createUser(event)}>
        <h2>Criar nova conta</h2>
        <div className="users-form-grid">
          <label>Nome<input type="text" value={newName} onChange={e => setNewName(e.target.value)} maxLength={120} required /></label>
          <label>E-mail<input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} maxLength={254} required /></label>
          <label>Senha inicial<input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} minLength={8} maxLength={72} placeholder="Mínimo 8 caracteres" required /></label>
        </div>
        <label className="users-checkbox">
          <input type="checkbox" checked={newAdmin} onChange={e => setNewAdmin(e.target.checked)} />
          <span>Conceder acesso de administrador</span>
        </label>
        <div className="users-form-actions">
          <Button type="submit" disabled={busyId === 'create'}>{busyId === 'create' ? 'Criando...' : 'Criar conta'}</Button>
          <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancelar</Button>
        </div>
      </form>
    )}

    {resetTarget && (
      <form className="panel users-create-panel" onSubmit={event => void submitResetPassword(event)}>
        <h2>Redefinir senha de {resetTarget.name}</h2>
        <p className="muted">Definir uma nova senha encerra automaticamente as sessões atuais de {resetTarget.email}.</p>
        <div className="users-form-grid">
          <label>Nova senha<input type="password" value={resetPassword} onChange={e => setResetPassword(e.target.value)} minLength={8} maxLength={72} placeholder="Mínimo 8 caracteres" required /></label>
        </div>
        <div className="users-form-actions">
          <Button type="submit" disabled={busyId === resetTarget.id}>{busyId === resetTarget.id ? 'Salvando...' : 'Salvar nova senha'}</Button>
          <Button type="button" variant="outline" onClick={() => { setResetTarget(null); setResetPassword('') }}>Cancelar</Button>
        </div>
      </form>
    )}

    <section className="users-stats" aria-label="Resumo de contas">
      <div className="users-stat"><span>Total de contas</span><strong>{totalCount}</strong></div>
      <div className="users-stat users-stat-green"><span>Contas ativas</span><strong>{activeCount}</strong></div>
      <div className="users-stat users-stat-violet"><span>Administradores</span><strong>{adminCount}</strong></div>
      <div className="users-stat users-stat-blue"><span>Login com Google</span><strong>{googleCount}</strong></div>
    </section>

    <div className="panel users-toolbar">
      <input
        type="search"
        className="users-search"
        placeholder="Buscar por nome ou e-mail..."
        aria-label="Buscar usuários"
        value={search}
        onChange={e => setSearch(e.target.value)}
      />
      <div className="users-filter-pills" role="group" aria-label="Filtrar usuários">
        {([
          ['all', `Todos (${totalCount})`],
          ['active', `Ativos (${activeCount})`],
          ['inactive', `Inativos (${totalCount - activeCount})`],
          ['admin', `Admins (${adminCount})`],
          ['google', `Google (${googleCount})`],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" className={`users-pill${filter === key ? ' users-pill-active' : ''}`} onClick={() => setFilter(key)}>{label}</button>
        ))}
      </div>
    </div>

    {usersQuery.isPending ? (
      <div className="panel" role="status">Carregando usuários...</div>
    ) : usersQuery.isError ? (
      <div className="panel"><p role="alert">{errorMessage(usersQuery.error)}</p><Button variant="outline" onClick={() => void usersQuery.refetch()}>Tentar novamente</Button></div>
    ) : filtered.length === 0 ? (
      <div className="panel empty"><h2>Nenhum usuário encontrado</h2><p className="muted">Ajuste a busca ou os filtros acima.</p></div>
    ) : (
      <ul className="users-list">
        {filtered.map(user => {
          const isSelf = auth.account?.id === user.id
          const busy = busyId === user.id
          return (
            <li key={user.id} className={`panel users-card${!user.active ? ' users-card-inactive' : ''}`}>
              <div className="users-card-info">
                <div className="users-card-title">
                  <strong>{user.name}</strong>
                  {isSelf && <span className="users-badge users-badge-self">Você</span>}
                  {user.admin && <span className="users-badge users-badge-admin">Admin</span>}
                  <span className={`users-badge ${user.active ? 'users-badge-active' : 'users-badge-inactive'}`}>{user.active ? 'Ativo' : 'Inativo'}</span>
                  <span className="users-badge users-badge-provider">{providerLabel(user.authProvider)}</span>
                </div>
                <p className="users-card-email">{user.email}</p>
                <div className="users-card-meta">
                  <span>Criado em: <b>{formatDate(user.createdAt)}</b></span>
                  <span>Último login: <b>{formatDate(user.lastLoginAt)}</b></span>
                </div>
              </div>
              <div className="users-card-actions">
                <button type="button" className="text-link" disabled={busy} onClick={() => void toggleActive(user)}>{user.active ? 'Desativar' : 'Ativar'}</button>
                <button type="button" className="text-link" disabled={busy} onClick={() => void toggleAdmin(user)}>{user.admin ? 'Remover admin' : 'Tornar admin'}</button>
                <button type="button" className="text-link" disabled={busy} onClick={() => { setResetTarget(user); setResetPassword(''); setError(null) }}>Redefinir senha</button>
                <button type="button" className="text-link" disabled={busy} onClick={() => void revokeSessions(user)}>Encerrar sessões</button>
              </div>
            </li>
          )
        })}
      </ul>
    )}
  </AppShell>
}
