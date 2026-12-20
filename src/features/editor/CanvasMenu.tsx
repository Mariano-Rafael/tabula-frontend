import type { VisualNodeType } from './contracts'

export const visualLabels: Record<VisualNodeType, string> = {
  text: 'Padrão',
  generative: 'Resposta Generativa',
  options: 'Opções',
  webhook: 'Chamadas de API',
  agent: 'Agente IA',
}

export type NewNodeType = VisualNodeType

const resourceGroups = [
  { title: 'Biblioteca', items: [{ label: 'Módulos', icon: '▦' }, { label: 'Templates', icon: '▤' }] },
  { title: 'Dados', items: [{ label: 'Variáveis de contexto', icon: '{}' }] },
]

export function CanvasMenu({ canCreate, onCreate, local = false, onCreateModule, onShowModules, onShowVariables, onAddVariable, onCreateTemplate, onShowTemplates }: { canCreate: boolean; onCreate: (type: NewNodeType) => void; local?: boolean; onCreateModule?: () => void; onShowModules?: () => void; onShowVariables?: () => void; onAddVariable?: () => void; onCreateTemplate?: () => void; onShowTemplates?: () => void }) {
  if (local) return <aside className="canvas-menu canvas-menu-local" aria-label="Menu do diagrama">
    <section className="canvas-menu-section">
      <h3 className="canvas-menu-heading">Nós</h3>
      <div className="canvas-menu-list">
        {([['text', 'Padrão', 'T'], ['generative', 'Resposta Generativa', '✦'], ['options', 'Opções', '⊞'], ['webhook', 'Chamadas de API', 'api'], ['agent', 'Agente IA', 'agent']] as const).map(([type, label, icon]) => <button key={type} type="button" disabled={!canCreate} onClick={() => onCreate(type)}>
          <span className={`canvas-menu-icon canvas-menu-icon-${type}`} aria-hidden="true">{icon === 'api' ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></svg> : icon === 'agent' ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 4v4M9 13h.01M15 13h.01M9 16h6" /></svg> : icon}</span><span className="canvas-menu-resource-label">{label}</span>
        </button>)}
      </div>
    </section>
    <section className="canvas-menu-section"><h3 className="canvas-menu-heading">Módulos</h3><div className="canvas-menu-list">
      <button type="button" disabled={!canCreate} onClick={onCreateModule}><span className="canvas-menu-icon canvas-menu-icon-module" aria-hidden="true">◦</span><span className="canvas-menu-resource-label">Criar Módulo</span></button>
      <button type="button" onClick={onShowModules}><span className="canvas-menu-icon canvas-menu-icon-module" aria-hidden="true">☰</span><span className="canvas-menu-resource-label">Ver Módulos Existentes</span></button>
    </div></section>
    <section className="canvas-menu-section"><h3 className="canvas-menu-heading">Templates</h3><div className="canvas-menu-list">
      <button type="button" disabled={!canCreate} onClick={onCreateTemplate}><span className="canvas-menu-icon canvas-menu-icon-template" aria-hidden="true">⬡</span><span className="canvas-menu-resource-label">Criar Template</span></button>
      <button type="button" onClick={onShowTemplates}><span className="canvas-menu-icon canvas-menu-icon-template" aria-hidden="true">☰</span><span className="canvas-menu-resource-label">Ver Templates Existentes</span></button>
    </div></section>
    <section className="canvas-menu-section"><h3 className="canvas-menu-heading">Variáveis de contexto</h3><div className="canvas-menu-list">
      <button type="button" onClick={onShowVariables}><span className="canvas-menu-icon canvas-menu-icon-variable" aria-hidden="true">$$</span><span className="canvas-menu-resource-label">Ver Variáveis</span></button>
      <button type="button" disabled={!canCreate} onClick={onAddVariable}><span className="canvas-menu-icon canvas-menu-icon-variable" aria-hidden="true">+</span><span className="canvas-menu-resource-label">Adicionar Variável</span></button>
    </div></section>
  </aside>
  return <aside className="canvas-menu" aria-label="Menu do diagrama">
    <section className="canvas-menu-section" aria-labelledby="canvas-add-node">
      <h3 id="canvas-add-node" className="canvas-menu-heading">Nós</h3>
      <div className="canvas-menu-list">
        {(['text', 'options'] as const).map(type => <button key={type} type="button" aria-label={visualLabels[type]} disabled={!canCreate} onClick={() => onCreate(type)}>
          <span className={`canvas-menu-icon canvas-menu-icon-${type}`} aria-hidden="true">{type === 'text' ? 'T' : '☷'}</span>
          <span className="canvas-menu-resource-label">{visualLabels[type]}</span>
          <span className="canvas-menu-add" aria-hidden="true">+</span>
        </button>)}
      </div>

    </section>
    {resourceGroups.map(group => <section className="canvas-menu-section" key={group.title}>
      <h3 className="canvas-menu-heading">{group.title}</h3>
      <div className="canvas-menu-list">{group.items.map(item => <div className="canvas-menu-resource" key={item.label}>
        <span className="canvas-menu-resource-icon" aria-hidden="true">{item.icon}</span>
        <span className="canvas-menu-resource-label">{item.label}</span><span className="canvas-menu-badge">Em breve</span>
      </div>)}</div>
    </section>)}
  </aside>
}
