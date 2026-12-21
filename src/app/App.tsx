import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes, useParams } from 'react-router'
import { AuthProvider, useAuth } from '../features/auth/AuthProvider'
import { LoginPage } from '../features/auth/LoginPage'
import { PortfoliosPage } from '../features/portfolios/PortfoliosPage'
import { ProjectsPage } from '../features/projects/ProjectsPage'
import { FlowsPage } from '../features/flows/FlowsPage'
import { errorMessage } from '../shared/api/client'
import { Button } from '../shared/ui/button'
import { ConfirmProvider } from '../shared/ui/ConfirmDialog'
import { StyleLab } from '../features/stylelab/StyleLab'
import { StyleLab2 } from '../features/stylelab/StyleLab2'
import { AtendimentosPage } from '../features/atendimentos/AtendimentosPage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { DocsPage } from '../features/docs/DocsPage'
import { ProjectNluPage } from '../features/projects/ProjectNluPage'
import { ProjectAiSettingsPage } from '../features/projects/ProjectAiSettingsPage'
import { ProjectKnowledgePage } from '../features/projects/ProjectKnowledgePage'
import { ProjectChannelsPage } from '../features/projects/ProjectChannelsPage'
import { UsersPage } from '../features/users/UsersPage'
const EditorPage = lazy(() => import('../features/editor/EditorPage').then(module => ({ default: module.EditorPage })))

function PortfolioRoute() {
  const { portfolioId } = useParams()
  return <ProjectsPage key={portfolioId} />
}
function ProjectRoute() {
  const { projectId } = useParams()
  return <FlowsPage key={projectId} />
}
function FlowRoute() {
  const { flowId } = useParams()
  return <EditorPage key={flowId} />
}
function ProjectNluRoute() {
  const { projectId, portfolioId } = useParams()
  return <ProjectNluPage key={portfolioId ?? projectId} />
}
function ProjectAiSettingsRoute() {
  const { projectId, portfolioId } = useParams()
  return <ProjectAiSettingsPage key={portfolioId ?? projectId} />
}
function ProjectKnowledgeRoute() {
  const { projectId, portfolioId } = useParams()
  return <ProjectKnowledgePage key={portfolioId ?? projectId} />
}
function ProjectChannelsRoute() {
  const { projectId, portfolioId } = useParams()
  return <ProjectChannelsPage key={portfolioId ?? projectId} />
}

function AppRoutes() {
  const auth = useAuth()
  if (auth.loading) return <main className="center-screen" role="status">Verificando sua sessão...</main>
  if (auth.error) return <main className="center-screen"><div className="panel"><h1>Não foi possível verificar sua sessão</h1><p role="alert">{errorMessage(auth.error)}</p><Button onClick={auth.retry}>Tentar novamente</Button></div></main>
  return <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/portfolios" element={auth.account ? <PortfoliosPage /> : <Navigate to="/login" replace />} />
    <Route path="/portfolios/:portfolioId" element={auth.account ? <PortfolioRoute /> : <Navigate to="/login" replace />} />
    <Route path="/portfolios/:portfolioId/nlu" element={auth.account ? <ProjectNluRoute /> : <Navigate to="/login" replace />} />
    <Route path="/portfolios/:portfolioId/ai-settings" element={auth.account ? <ProjectAiSettingsRoute /> : <Navigate to="/login" replace />} />
    <Route path="/portfolios/:portfolioId/knowledge" element={auth.account ? <ProjectKnowledgeRoute /> : <Navigate to="/login" replace />} />
    <Route path="/portfolios/:portfolioId/channels" element={auth.account ? <ProjectChannelsRoute /> : <Navigate to="/login" replace />} />
    <Route path="/projects/:projectId" element={auth.account ? <ProjectRoute /> : <Navigate to="/login" replace />} />
    <Route path="/projects/:projectId/nlu" element={auth.account ? <ProjectNluRoute /> : <Navigate to="/login" replace />} />
    <Route path="/projects/:projectId/ai-settings" element={auth.account ? <ProjectAiSettingsRoute /> : <Navigate to="/login" replace />} />
    <Route path="/projects/:projectId/knowledge" element={auth.account ? <ProjectKnowledgeRoute /> : <Navigate to="/login" replace />} />
    <Route path="/projects/:projectId/channels" element={auth.account ? <ProjectChannelsRoute /> : <Navigate to="/login" replace />} />
    <Route path="/flows/:flowId" element={auth.account ? <Suspense fallback={<main className="center-screen" role="status">Carregando editor...</main>}><FlowRoute /></Suspense> : <Navigate to="/login" replace />} />
    <Route path="/atendimentos" element={auth.account ? <AtendimentosPage /> : <Navigate to="/login" replace />} />
    <Route path="/dashboard" element={auth.account ? <DashboardPage /> : <Navigate to="/login" replace />} />
    <Route path="/docs" element={auth.account ? <DocsPage /> : <Navigate to="/login" replace />} />
    <Route path="/usuarios" element={auth.account?.admin ? <UsersPage /> : <Navigate to={auth.account ? '/portfolios' : '/login'} replace />} />
    <Route path="*" element={<Navigate to={auth.account ? '/portfolios' : '/login'} replace />} />
  </Routes>
}

export function App() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } } }))
  const [router] = useState(() => createBrowserRouter([
    ...(import.meta.env.DEV ? [
      { path: '/style', element: <StyleLab /> },
      { path: '/style/2', element: <StyleLab2 /> },
    ] : []),
    { path: '*', element: <AuthProvider><AppRoutes /></AuthProvider> },
  ]))
  return <QueryClientProvider client={queryClient}><ConfirmProvider><RouterProvider router={router} /></ConfirmProvider></QueryClientProvider>
}
