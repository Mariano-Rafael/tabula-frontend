(function () {
  if (window.__TABULA_WIDGET_LOADED__) return;
  window.__TABULA_WIDGET_LOADED__ = true;

  var script = document.currentScript || document.querySelector('script[data-token]');
  if (!script) return;
  var token = (script.getAttribute('data-token') || '').trim();
  if (!token) return;

  function sanitizeColor(value) {
    return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value.trim()) ? value.trim() : '#7c4dff';
  }

  function sanitizeApiBase(raw) {
    if (!raw) return '';
    if (raw.charAt(0) === '/') return raw;
    try {
      var parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.origin + parsed.pathname;
    } catch (_) { /* fall back to script origin */ }
    return '';
  }

  var apiBase = sanitizeApiBase((script.getAttribute('data-api-base') || '').trim());
  if (!apiBase) {
    try {
      apiBase = new URL(script.src, window.location.href).origin + '/api/v1/public/chat';
    } catch (_) {
      apiBase = '/api/v1/public/chat';
    }
  }
  apiBase = apiBase.replace(/\/+$/, '');

  var state = {
    open: false,
    busy: false,
    sessionId: null,
    finished: false,
    title: script.getAttribute('data-title') || 'Assistente Virtual',
    color: sanitizeColor(script.getAttribute('data-color')),
    messages: [],
    options: []
  };

  var host = document.createElement('div');
  host.id = 'tabula-webchat-root';
  document.body.appendChild(host);
  var shadow = host.attachShadow({ mode: 'open' });

  var style = document.createElement('style');
  style.textContent = [
    ':host{all:initial;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}',
    '.tw-wrap{position:fixed;right:20px;bottom:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:12px;}',
    '.tw-fab{width:58px;height:58px;border-radius:999px;border:2px solid #241f3a;box-shadow:0 8px 24px rgba(22,40,77,.24);color:#fff;cursor:pointer;display:grid;place-items:center;transition:transform .16s ease;}',
    '.tw-fab:hover{transform:translateY(-2px);}',
    '.tw-panel{width:min(368px,calc(100vw - 28px));height:min(520px,calc(100vh - 104px));display:none;flex-direction:column;border:2px solid #241f3a;border-radius:18px;background:#fff;box-shadow:0 16px 40px rgba(22,40,77,.22);overflow:hidden;}',
    '.tw-panel.is-open{display:flex;}',
    '.tw-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 15px;color:#fff;}',
    '.tw-head strong{font-size:15px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.tw-head-actions{display:flex;gap:6px;}',
    '.tw-icon-btn{border:0;border-radius:8px;background:rgba(255,255,255,.18);color:#fff;padding:5px 9px;font-size:12px;font-weight:700;cursor:pointer;}',
    '.tw-icon-btn:hover{background:rgba(255,255,255,.3);}',
    '.tw-body{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#faf8fe;}',
    '.tw-msg{max-width:84%;padding:10px 13px;border-radius:14px;font-size:13.5px;line-height:1.45;white-space:pre-wrap;word-break:break-word;}',
    '.tw-msg.bot{align-self:flex-start;background:#fff;color:#241f3a;border:1px solid #e3dcf0;}',
    '.tw-msg.user{align-self:flex-end;color:#fff;}',
    '.tw-msg.sys{align-self:center;background:#fef3c7;color:#92400e;font-size:12px;text-align:center;}',
    '.tw-opts{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px;}',
    '.tw-opt{padding:7px 12px;border:1.5px solid #241f3a;border-radius:999px;background:#fff;color:#241f3a;font-size:12.5px;font-weight:700;cursor:pointer;}',
    '.tw-opt:hover{background:#f3effa;}',
    '.tw-foot{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #e7e2ee;background:#fff;}',
    '.tw-foot input{flex:1;min-width:0;padding:9px 12px;border:1.5px solid #d5cce6;border-radius:10px;font-size:13.5px;color:#241f3a;outline:none;}',
    '.tw-foot input:focus{border-color:#7c4dff;}',
    '.tw-foot button{padding:9px 14px;border:0;border-radius:10px;color:#fff;font-size:13px;font-weight:700;cursor:pointer;}',
    '.tw-foot button:disabled{opacity:.5;cursor:not-allowed;}'
  ].join('');
  shadow.appendChild(style);

  var wrap = document.createElement('div');
  wrap.className = 'tw-wrap';
  shadow.appendChild(wrap);

  var panel = document.createElement('section');
  panel.className = 'tw-panel';
  panel.setAttribute('aria-label', 'Chat de atendimento');
  wrap.appendChild(panel);

  var head = document.createElement('header');
  head.className = 'tw-head';
  var titleEl = document.createElement('strong');
  var headActions = document.createElement('div');
  headActions.className = 'tw-head-actions';
  var resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'tw-icon-btn';
  resetBtn.textContent = 'Reiniciar';
  var closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'tw-icon-btn';
  closeBtn.setAttribute('aria-label', 'Fechar chat');
  closeBtn.textContent = '×';
  headActions.appendChild(resetBtn);
  headActions.appendChild(closeBtn);
  head.appendChild(titleEl);
  head.appendChild(headActions);
  panel.appendChild(head);

  var body = document.createElement('div');
  body.className = 'tw-body';
  panel.appendChild(body);

  var foot = document.createElement('form');
  foot.className = 'tw-foot';
  var input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 2000;
  input.placeholder = 'Digite sua mensagem...';
  var sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.textContent = 'Enviar';
  foot.appendChild(input);
  foot.appendChild(sendBtn);
  panel.appendChild(foot);

  var fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'tw-fab';
  fab.setAttribute('aria-label', 'Abrir chat');
  fab.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/></svg>';
  wrap.appendChild(fab);

  function applyTheme() {
    fab.style.background = state.color;
    head.style.background = state.color;
    sendBtn.style.background = state.color;
    titleEl.textContent = state.title;
  }

  function render() {
    applyTheme();
    panel.classList.toggle('is-open', state.open);
    body.textContent = '';
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      var bubble = document.createElement('div');
      bubble.className = 'tw-msg ' + m.role;
      if (m.role === 'user') bubble.style.background = state.color;
      bubble.textContent = m.text;
      body.appendChild(bubble);
    }
    if (state.options.length > 0 && !state.busy && !state.finished) {
      var opts = document.createElement('div');
      opts.className = 'tw-opts';
      state.options.forEach(function (opt) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tw-opt';
        btn.textContent = opt.label;
        btn.addEventListener('click', function () { sendText(opt.label); });
        opts.appendChild(btn);
      });
      body.appendChild(opts);
    }
    if (state.busy) {
      var typing = document.createElement('div');
      typing.className = 'tw-msg bot';
      typing.textContent = 'Digitando...';
      body.appendChild(typing);
    }
    input.disabled = state.busy || state.finished || !state.sessionId;
    sendBtn.disabled = input.disabled;
    body.scrollTop = body.scrollHeight;
  }

  function api(path, options) {
    var headers = { 'X-Tabula-Token': token };
    if (options && options.body) headers['Content-Type'] = 'application/json';
    return fetch(apiBase + path, Object.assign({ headers: headers }, options || {}))
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      });
  }

  function startSession() {
    state.busy = true;
    state.finished = false;
    state.messages = [];
    state.options = [];
    render();
    api('/sessions', { method: 'POST' })
      .then(function (data) {
        state.sessionId = data.sessionId;
        if (data.widgetTitle) state.title = data.widgetTitle;
        if (data.widgetColor) state.color = sanitizeColor(data.widgetColor);
        (data.messages || []).forEach(function (t) { state.messages.push({ role: 'bot', text: t }); });
        state.options = data.options || [];
        state.finished = data.state !== 'WAITING';
      })
      .catch(function () {
        state.messages.push({ role: 'sys', text: 'Não foi possível iniciar o atendimento agora.' });
      })
      .finally(function () {
        state.busy = false;
        render();
        if (state.open && !input.disabled) input.focus();
      });
  }

  function sendText(text) {
    var trimmed = (text || '').trim();
    if (!trimmed || state.busy || state.finished || !state.sessionId) return;
    state.messages.push({ role: 'user', text: trimmed });
    state.options = [];
    state.busy = true;
    input.value = '';
    render();
    api('/sessions/' + encodeURIComponent(state.sessionId) + '/messages', {
      method: 'POST',
      body: JSON.stringify({ text: trimmed })
    })
      .then(function (data) {
        (data.messages || []).forEach(function (t) { state.messages.push({ role: 'bot', text: t }); });
        state.options = data.options || [];
        state.finished = data.state !== 'WAITING';
        if (state.finished) {
          state.messages.push({ role: 'sys', text: 'Atendimento encerrado. Clique em Reiniciar para começar novamente.' });
        }
      })
      .catch(function () {
        state.messages.push({ role: 'sys', text: 'Erro ao enviar mensagem. Tente novamente.' });
      })
      .finally(function () {
        state.busy = false;
        render();
        if (state.open && !input.disabled) input.focus();
      });
  }

  fab.addEventListener('click', function () {
    state.open = !state.open;
    if (state.open && !state.sessionId) startSession();
    else render();
  });
  closeBtn.addEventListener('click', function () { state.open = false; render(); });
  resetBtn.addEventListener('click', function () { startSession(); });
  foot.addEventListener('submit', function (e) { e.preventDefault(); sendText(input.value); });

  applyTheme();
  api('/config', { method: 'GET' })
    .then(function (cfg) {
      if (cfg.widgetTitle) state.title = cfg.widgetTitle;
      if (cfg.widgetColor) state.color = sanitizeColor(cfg.widgetColor);
      applyTheme();
    })
    .catch(function () { /* keep fallback title/color */ });
})();
