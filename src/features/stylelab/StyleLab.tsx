import './stylelab.css'

const palette = [
  { name: 'Roxo', hex: '#7C4DFF' },
  { name: 'Magenta', hex: '#F03E8E' },
  { name: 'Coral', hex: '#FF6B6B' },
  { name: 'Âmbar', hex: '#FFB020' },
  { name: 'Ciano', hex: '#00C2E0' },
  { name: 'Verde', hex: '#00C896' },
  { name: 'Azul', hex: '#4D7CFF' },
  { name: 'Tinta', hex: '#241B3F' },
]

export function StyleLab() {
  return <div className="lab">
    <div className="lab-shell">
      <div className="lab-top">
        <span className="lab-top-brand"><span className="lab-top-mark">T</span> Tabula · Estúdio de estilos</span>
        <span className="lab-top-badge">Experimento — fora da navegação real</span>
      </div>

      <header className="lab-hero">
        <span className="lab-eyebrow">Nova direção visual</span>
        <h1 className="lab-title">Um Tabula mais <span className="grad">brincalhão</span> e vibrante</h1>
        <p className="lab-subtitle">Referência cartunesca estilo JetBrains/IntelliJ: cantos arredondados, contornos grossos, sombras duras de "adesivo", gradientes vivos e tipografia redonda. Mesma estrutura do produto, outra personalidade.</p>
      </header>

      <section className="lab-section">
        <div className="lab-section-head"><h2 className="lab-section-title">Paleta</h2><span className="lab-section-hint">acentos saturados sobre creme-lavanda</span></div>
        <div className="lab-swatches">
          {palette.map(color => <div className="lab-swatch" key={color.hex}>
            <div className="lab-swatch-fill" style={{ background: color.hex }} />
            <div className="lab-swatch-meta"><b>{color.name}</b><span>{color.hex}</span></div>
          </div>)}
        </div>
      </section>

      <section className="lab-section">
        <div className="lab-section-head"><h2 className="lab-section-title">Tipografia</h2><span className="lab-section-hint">Baloo 2 (display) + Nunito (texto)</span></div>
        <div className="lab-type">
          <div className="lab-type-card display"><div className="sample">Aa Bb 123</div><div className="label">Display — Baloo 2 · 800</div></div>
          <div className="lab-type-card"><div className="sample">Portfólio → Fluxo</div><div className="label">Texto — Nunito · 800</div></div>
        </div>
      </section>

      <section className="lab-section">
        <div className="lab-section-head"><h2 className="lab-section-title">Botões e etiquetas</h2><span className="lab-section-hint">contorno de tinta + sombra dura</span></div>
        <div className="lab-row">
          <button className="lab-btn primary">✦ Novo fluxo</button>
          <button className="lab-btn coral">Arquivar</button>
          <button className="lab-btn soft">Analisar sentimento</button>
          <button className="lab-btn ghost">Ajustar diagrama</button>
        </div>
        <div className="lab-row" style={{ marginTop: 16 }}>
          <span className="lab-tag positive"><span className="dot" />Positivo · 89%</span>
          <span className="lab-tag negative"><span className="dot" />Negativo · 74%</span>
          <span className="lab-tag neutral"><span className="dot" />Neutro · 51%</span>
          <span className="lab-tag mixed"><span className="dot" />Misto</span>
        </div>
      </section>

      <section className="lab-section">
        <div className="lab-section-head"><h2 className="lab-section-title">Cartões</h2><span className="lab-section-hint">portfólio e fluxo</span></div>
        <div className="lab-cards">
          <div className="lab-card">
            <div className="lab-card-top"><span className="lab-card-icon coral">▣</span><div><div className="lab-card-kicker">Portfólio</div><h3>Operações</h3></div></div>
            <p>Fluxos de atendimento ao cliente e suporte.</p>
            <div className="lab-card-foot"><span>12 fluxos</span><span aria-hidden="true">→</span></div>
          </div>
          <div className="lab-card">
            <div className="lab-card-top"><span className="lab-card-icon purple">✦</span><div><div className="lab-card-kicker">Fluxo</div><h3>Boas-vindas</h3></div></div>
            <p>Resposta generativa de abertura com opções.</p>
            <div className="lab-card-foot"><span>LOCAL</span><span aria-hidden="true">→</span></div>
          </div>
          <div className="lab-card">
            <div className="lab-card-top"><span className="lab-card-icon cyan">◉</span><div><div className="lab-card-kicker">Fluxo</div><h3>Pós-atendimento</h3></div></div>
            <p>Pesquisa de satisfação com botões.</p>
            <div className="lab-card-foot"><span>DIALOG</span><span aria-hidden="true">→</span></div>
          </div>
        </div>
      </section>

      <section className="lab-section">
        <div className="lab-section-head"><h2 className="lab-section-title">Canvas</h2><span className="lab-section-hint">nós em estilo "adesivo"</span></div>
        <div className="lab-canvas">
          <div className="lab-node">
            <div className="lab-node-head"><span className="glyph">T</span> Texto Padrão</div>
            <div className="lab-node-body"><div className="lab-node-response"><span>Resposta</span>Olá! Como posso ajudar?</div></div>
          </div>
          <div className="lab-node generative">
            <div className="lab-node-head"><span className="glyph">✦</span> Resposta Generativa</div>
            <div className="lab-node-body"><div className="lab-node-response"><span>Resposta</span>Gerada pela IA com base no contexto.</div></div>
          </div>
          <div className="lab-node options">
            <div className="lab-node-head"><span className="glyph">◉</span> Opções (Botões)</div>
            <div className="lab-node-body"><div className="lab-node-options"><div className="lab-node-option">Falar com atendente</div><div className="lab-node-option">Consultar pedido</div><div className="lab-node-option">Encerrar</div></div></div>
          </div>
        </div>
      </section>

      <section className="lab-section">
        <div className="lab-section-head"><h2 className="lab-section-title">Formulário</h2><span className="lab-section-hint">entrada e alternância</span></div>
        <div className="lab-form">
          <div className="lab-field"><label htmlFor="lab-name">Nome do fluxo</label><input id="lab-name" className="lab-input" placeholder="Ex.: Boas-vindas" /></div>
          <label className="lab-toggle"><input type="checkbox" defaultChecked /><span className="knob" /> Resposta generativa</label>
        </div>
      </section>

      <footer className="lab-foot">
        Página de referência para testar estilos — acessível em <a href="/style">/style</a>. Não substitui a navegação real do produto; é um playground visual para decidirmos a direção.
      </footer>
    </div>
  </div>
}
