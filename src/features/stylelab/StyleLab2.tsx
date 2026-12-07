import './stylelab2.css'

const palette = [
  { name: 'Violeta', hex: '#6C5CE7' },
  { name: 'Magenta', hex: '#D9468F' },
  { name: 'Coral', hex: '#EB7575' },
  { name: 'Verde', hex: '#2FBF8F' },
  { name: 'Ciano', hex: '#12B5CB' },
  { name: 'Âmbar', hex: '#F5A623' },
  { name: 'Azul', hex: '#3E7BFA' },
  { name: 'Navy', hex: '#16284D' },
]

export function StyleLab2() {
  return <div className="b2">
    <div className="b2-shell">
      <div className="b2-top">
        <span className="b2-top-brand"><span className="b2-top-mark">T</span> Tabula · Estúdio de estilos</span>
        <span className="b2-top-badge">V2 — equilibrado · <a href="/style">ver V1 cartunesco</a></span>
      </div>

      <header className="b2-hero">
        <span className="b2-eyebrow">Direção equilibrada</span>
        <h1 className="b2-title">Premium que <span className="grad">sorri</span></h1>
        <p className="b2-subtitle">A base confiável do estilo atual (navy, branco quente, hierarquia limpa) com uma dose controlada de personalidade: acentos violeta→magenta→coral, cantos arredondados, sombras suaves e tipografia moderna. Sem contornos grossos nem sombras duras.</p>
      </header>

      <section className="b2-section">
        <div className="b2-section-head"><h2 className="b2-section-title">Paleta</h2><span className="b2-section-hint">navy como âncora + acentos saturados pontuais</span></div>
        <div className="b2-swatches">
          {palette.map(color => <div className="b2-swatch" key={color.hex}>
            <div className="b2-swatch-fill" style={{ background: color.hex }} />
            <div className="b2-swatch-meta"><b>{color.name}</b><span>{color.hex}</span></div>
          </div>)}
        </div>
      </section>

      <section className="b2-section">
        <div className="b2-section-head"><h2 className="b2-section-title">Tipografia</h2><span className="b2-section-hint">Plus Jakarta Sans — sans moderna e geométrica</span></div>
        <div className="b2-type">
          <div className="b2-type-card"><div className="sample">Aa Bb 123</div><div className="label">Display · 800 · −3% tracking</div></div>
          <div className="b2-type-card"><div className="sample">Portfólio → Fluxo</div><div className="label">Títulos de cartão · 800</div></div>
        </div>
      </section>

      <section className="b2-section">
        <div className="b2-section-head"><h2 className="b2-section-title">Botões e etiquetas</h2><span className="b2-section-hint">gradiente assinatura + bordas sutis</span></div>
        <div className="b2-row">
          <button className="b2-btn primary">✦ Novo fluxo</button>
          <button className="b2-btn navy">Salvar</button>
          <button className="b2-btn ghost">Analisar sentimento</button>
          <button className="b2-btn ghost">Ajustar diagrama</button>
        </div>
        <div className="b2-row" style={{ marginTop: 14 }}>
          <span className="b2-tag positive"><span className="dot" />Positivo · 89%</span>
          <span className="b2-tag negative"><span className="dot" />Negativo · 74%</span>
          <span className="b2-tag neutral"><span className="dot" />Neutro · 51%</span>
          <span className="b2-tag mixed"><span className="dot" />Misto</span>
        </div>
      </section>

      <section className="b2-section">
        <div className="b2-section-head"><h2 className="b2-section-title">Cartões</h2><span className="b2-section-hint">cantos arredondados + sombra em camadas</span></div>
        <div className="b2-cards">
          <div className="b2-card">
            <div className="b2-card-top"><span className="b2-card-icon coral">▣</span><div><div className="b2-card-kicker">Portfólio</div><h3>Operações</h3></div></div>
            <p>Fluxos de atendimento ao cliente e suporte.</p>
            <div className="b2-card-foot"><span>12 fluxos</span><span aria-hidden="true">→</span></div>
          </div>
          <div className="b2-card">
            <div className="b2-card-top"><span className="b2-card-icon purple">✦</span><div><div className="b2-card-kicker">Fluxo</div><h3>Boas-vindas</h3></div></div>
            <p>Resposta generativa de abertura com opções.</p>
            <div className="b2-card-foot"><span>LOCAL</span><span aria-hidden="true">→</span></div>
          </div>
          <div className="b2-card">
            <div className="b2-card-top"><span className="b2-card-icon cyan">◉</span><div><div className="b2-card-kicker">Fluxo</div><h3>Pós-atendimento</h3></div></div>
            <p>Pesquisa de satisfação com botões.</p>
            <div className="b2-card-foot"><span>DIALOG</span><span aria-hidden="true">→</span></div>
          </div>
        </div>
      </section>

      <section className="b2-section">
        <div className="b2-section-head"><h2 className="b2-section-title">Canvas</h2><span className="b2-section-hint">nós limpos com barra de destaque colorida</span></div>
        <div className="b2-canvas">
          <div className="b2-node">
            <div className="b2-node-head"><span className="glyph">T</span> Texto Padrão <span className="type">Padrão</span></div>
            <div className="b2-node-body"><div className="b2-node-response"><span>Resposta</span>Olá! Como posso ajudar?</div></div>
          </div>
          <div className="b2-node generative">
            <div className="b2-node-head"><span className="glyph">✦</span> Resposta Generativa <span className="type">Generativa</span></div>
            <div className="b2-node-body"><div className="b2-node-response"><span>Resposta</span>Gerada pela IA com base no contexto.</div></div>
          </div>
          <div className="b2-node options">
            <div className="b2-node-head"><span className="glyph">◉</span> Opções (Botões) <span className="type">Opções</span></div>
            <div className="b2-node-body"><div className="b2-node-options"><div className="b2-node-option">Falar com atendente</div><div className="b2-node-option">Consultar pedido</div><div className="b2-node-option">Encerrar</div></div></div>
          </div>
        </div>
      </section>

      <section className="b2-section">
        <div className="b2-section-head"><h2 className="b2-section-title">Formulário</h2><span className="b2-section-hint">entrada com foco em anel de acento</span></div>
        <div className="b2-form">
          <div className="b2-field"><label htmlFor="b2-name">Nome do fluxo</label><input id="b2-name" className="b2-input" placeholder="Ex.: Boas-vindas" /></div>
          <label className="b2-toggle"><input type="checkbox" defaultChecked /><span className="knob" /> Resposta generativa</label>
        </div>
      </section>

      <footer className="b2-foot">
        Versão "equilibrada" — referência em <a href="/style/2">/style/2</a>. Compare com o <a href="/style">V1 cartunesco</a> e com o produto atual. Não afeta a navegação real.
      </footer>
    </div>
  </div>
}
