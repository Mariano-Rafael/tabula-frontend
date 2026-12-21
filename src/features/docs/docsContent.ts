export interface DocSnippet {
  label: string
  language: string
  code: string
}

export interface DocCallout {
  tone: 'tip' | 'info' | 'warn'
  title: string
  text: string
}

export interface DocCardItem {
  badge?: string
  title: string
  description: string
}

export interface DocSection {
  id: string
  group: 'Conceitos' | 'Construção' | 'IA & NLU' | 'Publicação & Análise'
  title: string
  eyebrow: string
  summary: string
  keywords: string[]
  paragraphs?: string[]
  cards?: DocCardItem[]
  steps?: { title: string; detail: string }[]
  table?: { headers: string[]; rows: string[][] }
  snippets?: DocSnippet[]
  callout?: DocCallout
}

export const DOC_SECTIONS: DocSection[] = [
  {
    id: 'primeiros-passos',
    group: 'Conceitos',
    title: 'Primeiros passos',
    eyebrow: 'VISÃO GERAL',
    summary: 'Entenda como o Tabula organiza portfólios, projetos, fluxos e versões para criar assistentes híbridos (regras + NLU + IA).',
    keywords: ['inicio', 'começar', 'portfolio', 'projeto', 'fluxo', 'versao', 'rascunho', 'duplicar', 'limpa'],
    cards: [
      { badge: '1', title: 'Portfólio', description: 'Agrupa projetos de uma mesma empresa, cliente ou área de negócio, com controle de membros e permissões.' },
      { badge: '2', title: 'Projeto', description: 'Centraliza os fluxos, a biblioteca NLU (intenções e entidades), as configurações de IA, a Base de Conhecimento (RAG) e os Canais públicos.' },
      { badge: '3', title: 'Fluxo & Versões', description: 'Cada fluxo possui versões imutáveis e rascunhos editáveis. Você pode duplicar versões ou criar uma nova versão limpa sem perder histórico.' },
      { badge: '4', title: 'Teste & Publicação', description: 'Teste conversas diretamente no canvas com o Runtime local (NLU + IA reais) e publique em sites externos via Widget ou API.' },
    ],
    steps: [
      { title: 'Crie um Portfólio e um Projeto', detail: 'Acesse Portfólios, crie seu espaço e adicione um projeto para o assistente.' },
      { title: 'Cadastre Intenções e Entidades (opcional)', detail: 'Na aba NLU do projeto, adicione frases de exemplo para ensinar o assistente a entender os usuários.' },
      { title: 'Monte o fluxo no Editor Visual', detail: 'Adicione nós de mensagem, opções, chamadas de API ou Agente IA e conecte as transições.' },
      { title: 'Simule no Runtime e publique', detail: 'Use o botão Testar no editor para validar cada turno e depois gere um Canal público para incorporar no seu site.' },
    ],
  },
  {
    id: 'editor-visual',
    group: 'Construção',
    title: 'Editor Visual & Atalhos',
    eyebrow: 'CANVAS',
    summary: 'Domine os tipos de nós, conexões de fallback, notas adesivas, validação, auto-organização e atalhos de teclado do canvas.',
    keywords: ['editor', 'canvas', 'nos', 'atalhos', 'ctrl+z', 'ctrl+k', 'nota', 'adesiva', 'template', 'validar', 'auto-organizar', 'json', 'importar', 'exportar'],
    cards: [
      { badge: 'Padrão', title: 'Nó de Mensagem', description: 'Envia respostas fixas ou generativas, pode aguardar entrada do usuário e atribuir variáveis de contexto.' },
      { badge: 'Opções', title: 'Nó de Opções', description: 'Apresenta botões clicáveis ao usuário (funciona no chat de teste e no widget webchat embutível).' },
      { badge: '⚡ API', title: 'Chamadas de API', description: 'Executa requisições HTTP (GET, POST, PUT, PATCH, DELETE) e mapeia campos do JSON retornado para $variáveis.' },
      { badge: '🤖 IA', title: 'Nó Agente IA', description: 'Conduz múltiplos turnos com objetivo definido, consulta a Base de Conhecimento (RAG), captura variáveis autorizadas e segue saídas estruturadas.' },
    ],
    table: {
      headers: ['Atalho / Recurso', 'O que faz'],
      rows: [
        ['Ctrl + Z / Ctrl + Y', 'Desfaz e refaz alterações no canvas (posições, edições, conexões e importações).'],
        ['Ctrl + K', 'Abre a busca rápida para localizar qualquer nó por título, ID ou texto de nota adesiva.'],
        ['Delete / Backspace', 'Remove os nós ou conexões selecionados (com confirmação de segurança).'],
        ['Conexão de Fallback', 'Marque uma saída como fallback para capturar respostas quando nenhuma outra condição casar.'],
        ['Notas adesivas', 'Anexe lembretes e documentação interna diretamente em qualquer nó (visíveis no inspetor e pesquisáveis via Ctrl+K).'],
        ['Auto-organizar & Validar', 'Reorganiza o layout automaticamente e verifica erros estruturais antes de salvar ou publicar.'],
        ['Templates & JSON', 'Salve subfluxos como templates reutilizáveis ou importe/exporte o canvas em JSON nativo.'],
      ],
    },
  },
  {
    id: 'condicoes-variaveis',
    group: 'Construção',
    title: 'Condições & Variáveis',
    eyebrow: 'LÓGICA DO FLUXO',
    summary: 'Controle o roteamento entre nós usando intenções (#), entidades (@), variáveis de contexto ($) e expressões lógicas.',
    keywords: ['condicao', 'variavel', 'contexto', 'intencao', 'entidade', 'interpolacao', 'expressao', 'true', 'false', '$'],
    table: {
      headers: ['Expressão', 'Significado'],
      rows: [
        ['true', 'Condição sempre verdadeira (ideal para nó inicial ou transição direta).'],
        ['#segunda_via', 'Ativa quando a NLU reconhece a intenção #segunda_via acima do limiar de confiança.'],
        ['@forma_pagamento', 'Ativa quando a entidade @forma_pagamento foi extraída na mensagem do usuário.'],
        ['#pagar && @valor', 'Combina múltiplas condições usando && (E) e || (OU).'],
        ['$status == "aprovado"', 'Compara variáveis de contexto (suporta ==, !=, >, >=, <, <=).'],
        ['!$cpf', 'Verifica se a variável $cpf está vazia, falsa ou não definida.'],
      ],
    },
    snippets: [
      {
        label: 'Interpolação de variáveis na resposta ou payload',
        language: 'text',
        code: 'Olá, $nome! Seu pedido #$pedido_id está com status: $status_api.',
      },
    ],
    callout: {
      tone: 'tip',
      title: 'Variáveis globais sem duplicidade',
      text: 'Declare variáveis iniciais no painel de Variáveis do canvas. O editor valida automaticamente nomes duplicados e permite atribuir valores tanto em nós padrão quanto via mapeamento de Chamadas de API ou Agente IA.',
    },
  },
  {
    id: 'nlu',
    group: 'IA & NLU',
    title: 'NLU: Intenções & Entidades',
    eyebrow: 'COMPREENSÃO DE LINGUAGEM',
    summary: 'Ensine seu assistente a reconhecer o que o usuário quer usando embeddings ONNX locais, fallback híbrido por LLM e teste imediato de frases.',
    keywords: ['nlu', 'intencao', 'entidade', 'sinonimo', 'onnx', 'testar frase', 'confianca', 'fallback', 'treinar', 'json'],
    steps: [
      { title: 'Crie Intenções com exemplos variados', detail: 'Cadastre de 5 a 15 formas naturais diferentes de pedir a mesma coisa (ex.: #segunda_via → "perdi meu boleto", "quero a fatura atualizada").' },
      { title: 'Cadastre Entidades e sinônimos', detail: 'Extraia termos específicos automaticamente (ex.: @forma_pagamento com valores pix, boleto, cartao e seus sinônimos).' },
      { title: 'Use o Testador Rápido ("Testar frase")', detail: 'Digite uma frase real na tela de NLU para ver na hora o Top 3 de intenções com %, entidades extraídas e se o fallback de IA foi acionado.' },
      { title: 'Retroalimente em 1 clique pelo Dashboard', detail: 'No Dashboard, a lista de "Frases sem intenção" permite adicionar frases reais dos usuários direto em uma intenção com um clique.' },
    ],
    snippets: [
      {
        label: 'Formato JSON para importação de biblioteca NLU',
        language: 'json',
        code: `{
  "intents": [
    {
      "name": "segunda_via",
      "examples": [
        "preciso da segunda via do boleto",
        "pode me enviar minha fatura?"
      ]
    }
  ],
  "entities": [
    {
      "name": "forma_pagamento",
      "values": [
        { "value": "pix", "synonyms": ["chave pix", "pagamento instantaneo"] },
        { "value": "boleto", "synonyms": ["fatura", "codigo de barras"] }
      ]
    }
  ]
}`,
      },
    ],
  },
  {
    id: 'ia-rag',
    group: 'IA & NLU',
    title: 'IA Generativa & Base de Conhecimento (RAG)',
    eyebrow: 'INTELIGÊNCIA ARTIFICIAL',
    summary: 'Combine respostas controladas com geração via LLM fundamentada nos documentos oficiais do seu projeto.',
    keywords: ['ia', 'generativa', 'rag', 'base de conhecimento', 'system prompt', 'temperatura', 'tokens', 'documentos', 'faq'],
    cards: [
      { badge: 'Config. IA', title: 'System Prompt & Parâmetros Globais', description: 'Na aba IA & NLU do projeto, defina o tom de voz global, a confiança mínima da NLU, a temperatura padrão e o limite padrão de tokens.' },
      { badge: '✦ Nó', title: 'Resposta Padrão vs Generativa', description: 'Em cada nó do canvas, alterne entre resposta literal (Padrão) ou ✦ Generativa — podendo limitar tokens e escolher o nível (Preciso, Equilibrado ou Criativo).' },
      { badge: '📚 RAG', title: 'Base de Conhecimento', description: 'Cadastre FAQs, políticas ou faça upload de arquivos .txt / .md. O Tabula divide os textos em trechos e injeta automaticamente os mais relevantes na LLM.' },
      { badge: '🔍 Simulador', title: 'Teste de Busca RAG', description: 'Antes de ativar em produção, simule uma pergunta na aba Base de Conhecimento para conferir exatamente quais trechos são recuperados.' },
    ],
    callout: {
      tone: 'info',
      title: 'Ativar ou desativar documentos sem excluir',
      text: 'Cada documento da Base de Conhecimento possui um toggle "Ativo nas respostas generativas (RAG)", permitindo pausar uma política temporariamente sem apagá-la.',
    },
  },
  {
    id: 'agente-ia',
    group: 'IA & NLU',
    title: 'Nó Agente IA (Fluxo Híbrido)',
    eyebrow: 'AGENTE COM TRILHOS',
    summary: 'Use o Nó Agente IA para conversas multi-turno com objetivo claro, sem abrir mão do controle determinístico do fluxo.',
    keywords: ['agente', 'agent', 'multi-turno', 'trilhos', 'guardrail', 'saidas', 'variaveis autorizadas', 'maxTurns'],
    paragraphs: [
      'Diferente de um nó comum (que envia 1 resposta e já avalia a próxima transição), o Nó Agente IA conversa livremente com o cliente por vários turnos até atingir o objetivo configurado ou o limite máximo de turnos.',
      'Ele combina o melhor dos dois mundos: liberdade conversacional da LLM com trilhos rígidos — só pode preencher variáveis previamente autorizadas (whitelist), consulta sua Base de Conhecimento (RAG) se habilitado, e só pode sair do nó pelas saídas estruturadas que você conectou no canvas.',
    ],
    steps: [
      { title: 'Defina o Objetivo do Agente', detail: 'Explique em linguagem clara o que o agente deve resolver ou coletar (ex.: "Esclareça dúvidas sobre parcelamento usando o RAG e colete o CPF do cliente").' },
      { title: 'Configure Limite de Turnos e RAG', detail: 'Defina o máximo de trocas de mensagem antes de encaminhar automaticamente para a última saída (ex.: transferir para humano).' },
      { title: 'Autorize Variáveis de Captura', detail: 'Liste apenas as $variáveis que o agente tem permissão para gravar no contexto. Variáveis sensíveis (senhas, tokens) são automaticamente ocultadas do prompt.' },
      { title: 'Conecte as Saídas Estruturadas', detail: 'Crie saídas como "Concluído" e "Transferir humano" e ligue cada handle ao próximo nó do seu fluxo.' },
    ],
  },
  {
    id: 'chamadas-api',
    group: 'Construção',
    title: 'Chamadas de API (Webhooks)',
    eyebrow: 'INTEGRAÇÕES',
    summary: 'Consulte APIs externas durante a conversa e use os dados retornados nas respostas e condições seguintes.',
    keywords: ['webhook', 'api', 'http', 'get', 'post', 'payload', 'headers', 'ssrf', 'mapeamento', 'json'],
    steps: [
      { title: 'Escolha Método, URL e Headers', detail: 'Suporta GET, POST, PUT, PATCH e DELETE com headers personalizados.' },
      { title: 'Monte o Payload com $variáveis', detail: 'No corpo JSON, referencie variáveis do contexto (ex.: {"cpf": "$cpf"}). O runtime faz escape seguro automaticamente para evitar quebra de JSON.' },
      { title: 'Mapeie a Resposta para Variáveis', detail: 'Defina a variável de status HTTP (ex.: $api_status) e mapeie caminhos do JSON retornado (ex.: cliente.nome → $nome_cliente) para usar nos próximos nós.' },
    ],
    callout: {
      tone: 'warn',
      title: 'Proteções de segurança ativas em produção',
      text: 'Por segurança contra SSRF e sobrecarga, chamadas de API bloqueiam IPs privados/internos (localhost, 10.x, 172.16.x, 192.168.x, metadata e hostnames Docker), desabilitam redirecionamentos, aplicam timeout de 6s, limitam respostas a 256 KB e permitem até 5 chamadas por turno.',
    },
  },
  {
    id: 'canais-widget',
    group: 'Publicação & Análise',
    title: 'Canais Públicos & Widget Webchat',
    eyebrow: 'PUBLICAÇÃO',
    summary: 'Incorpore seu assistente em qualquer site com 1 tag <script> ou integre via API pública autenticada por token.',
    keywords: ['canal', 'widget', 'webchat', 'script', 'token', 'cors', 'api publica', 'curl', 'incorporar'],
    steps: [
      { title: 'Crie um Canal na aba Canais do projeto', detail: 'Escolha o fluxo, a versão publicada, o título/cor do chat e os domínios autorizados em CORS (Allowed Origins).' },
      { title: 'Copie o Token (exibido uma única vez)', detail: 'O token tbl_live_* é armazenado apenas como hash SHA-256 no banco. Você pode revogá-lo instantaneamente quando precisar.' },
      { title: 'Cole o snippet no HTML do seu site', detail: 'O widget renderiza dentro de Shadow DOM isolado (não conflita com o CSS do seu site) e suporta botões de opções, reinício de conversa e tema personalizado.' },
    ],
    snippets: [
      {
        label: 'Snippet HTML do Widget Webchat',
        language: 'html',
        code: `<script
  src="https://tabula-app.com.br/widget.js"
  data-token="tbl_live_SEU_TOKEN_AQUI"
  data-title="Assistente Virtual"
  data-color="#7c4dff"
  defer
></script>`,
      },
      {
        label: 'Uso direto via API REST (cURL)',
        language: 'bash',
        code: `# 1. Abrir sessão
curl -X POST https://tabula-app.com.br/api/v1/public/chat/sessions \\
  -H "X-Tabula-Token: tbl_live_SEU_TOKEN_AQUI"

# 2. Enviar mensagem
curl -X POST https://tabula-app.com.br/api/v1/public/chat/sessions/SESSION_ID/messages \\
  -H "X-Tabula-Token: tbl_live_SEU_TOKEN_AQUI" \\
  -H "Content-Type: application/json" \\
  -d '{"text": "Quero a segunda via do boleto"}'`,
      },
    ],
  },
  {
    id: 'dashboard-metricas',
    group: 'Publicação & Análise',
    title: 'Atendimentos, Dashboard & Exportação CSV',
    eyebrow: 'MÉTRICAS & MELHORIA CONTÍNUA',
    summary: 'Acompanhe o desempenho real das conversas, descubra gargalos de fallback, treine a NLU em 1 clique e exporte transcrições.',
    keywords: ['dashboard', 'metricas', 'atendimentos', 'fallback', 'csv', 'excel', 'transcricoes', 'treinar', 'grafana', 'observabilidade'],
    cards: [
      { badge: 'Histórico', title: 'Atendimentos & Transcrições', description: 'Filtre por portfólio, projeto, fluxo, origem (Runtime vs Simulação) e intervalo de data/hora. Clique em qualquer atendimento para inspecionar cada turno, intenção e confiança.' },
      { badge: 'Gargalos', title: 'Taxa de Fallback por Nó', description: 'Identifique exatamente em qual nó do fluxo os usuários mais ficam sem intenção reconhecida, priorizando melhorias onde mais impacta.' },
      { badge: '+ Treinar', title: 'Frases sem Intenção (1 clique)', description: 'Veja as frases reais que caíram em fallback ordenadas por recorrência, com sugestão da NLU, e envie direto para a intenção desejada sem sair do Dashboard.' },
      { badge: 'CSV', title: 'Exportação para Excel', description: 'Baixe todas as transcrições do filtro ativo em CSV UTF-8 com separador ";" (pronto para Excel em pt-BR e protegido contra CSV Formula Injection).' },
    ],
    callout: {
      tone: 'tip',
      title: 'Observabilidade de infraestrutura',
      text: 'Para administradores, a stack Prometheus + Grafana + Loki monitora saúde da API, CPU/Heap da JVM, latência de NLU/LLM/Webhooks e logs em tempo real dos containers.',
    },
  },
]
