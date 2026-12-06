# AGENTS.md

Frontend React/TypeScript (SPA) do backend Java Tabula. Hierarquia de dados: **Portfólio → Projeto → Fluxo → Versões**. Interface e mensagens em pt-BR.

## Comandos

- `npm ci` — instala (Node ≥ 22.22; testado com Node 24)
- `npm run dev` — Vite em `http://localhost:5173` (porta fixa, `strictPort`); proxy `/api` → `http://localhost:8080`
- `npm run typecheck` — `tsc -b`
- `npm run build` — `tsc -b && vite build` (o typecheck roda junto)
- `npm test` — `vitest run` (executa uma vez; use `npx vitest` para watch)
- Teste único: `npx vitest run src/app/App.test.tsx` (ou `-t "padrão"`)

Não há script de lint/format nem ESLint/Prettier configurados. Os gates são typecheck + testes + build.

## Stack e estrutura

- React 19 + TypeScript (strict, `verbatimModuleSyntax`: use `import type`), Vite 8, React Router v8 (pacote `react-router`, roteador único em `src/app/App.tsx`).
- Tailwind CSS **v4** via plugin `@tailwindcss/vite` — não há `tailwind.config.js`; CSS em `src/styles.css`.
- shadcn/ui (estilo new-york) com aliases remapeados em `components.json`: componentes em `@/shared/ui`, utilitários em `@/shared/lib`. `@` → `src/`.
- Estado remoto via TanStack Query (`retry: false`, `refetchOnWindowFocus: false`). **Não há** lib de estado de cliente: o editor usa `useState`/instância do React Flow. `zustand` só aparece no lockfile como dependência transitiva do `@xyflow/react` — não o importe.
- Organização: features em `src/features/*`; cliente HTTP em `src/shared/api/client.ts`; rotas/providers em `src/app`.

Entrada: `src/main.tsx` → `App.tsx`. Rotas: `/login`, `/portfolios`, `/portfolios/:portfolioId`, `/projects/:projectId`, `/flows/:flowId` (EditorPage em lazy-load).

## API e autenticação

- Use sempre `request<T>()` de `src/shared/api/client.ts` (retorna `{ data, status, etag, location, retryAfter }`), nunca `fetch` direto.
- Base `/api/v1` (`VITE_API_BASE_URL` opcional). Cookies com `credentials: 'include'`; sessão via cookie HttpOnly — **não** usa JWT/Bearer.
- CSRF: buscar `/auth/csrf` antes de qualquer método não-GET; o nome do header é dinâmico (`headerName`). Token fica só em memória e é renovado após login; logout também exige CSRF.
- Respostas `application/problem+json` (ProblemDetail) podem vir em 2xx (ex.: 202) e em erros. Confira `content-type` e `problem.code`/`state` mesmo em status 2xx.
- 401 = sessão ausente/expirada (dispara a limpeza global); 403 = acesso/CSRF — **não** encerre a sessão em 403.
- ETags devem ser preservadas literalmente (com aspas: `"1"`, `"layout-1"`). Conflito 412: exiba e resolva; não repita automaticamente com uma revisão nova.
- Idempotência: uma chave por intenção, mantida no reenvio da mesma intenção. Sem retry automático de mutations que enviam mensagens ou aplicam conteúdo remoto.

## Testes

- Vitest + jsdom + Testing Library; setup em `src/test/setup.ts` faz polyfill de `HTMLDialogElement.showModal/close`.
- Testes usam **fixtures HTTP** via `vi.stubGlobal('fetch', ...)` (ver `src/app/App.test.tsx`); não usam mocks de componentes nem MSW.
- Testes colocalizados (`*.test.ts(x)` junto ao código). Harness de roteador para testes em `src/test/LegacyIntegrationApp.tsx`.
- Os testes não validam backend/banco — apenas exercitam as fixtures.

## Regras de domínio

- Permissões por portfólio (roles `OWNER`/`EDITOR`/`OPERATOR`/`VIEWER` + flag `admin`), verificadas no backend; descubra via paginação de `/portfolios/:id/members` (`src/features/portfolios/permissions.ts`).
- Arquivar fluxo/projeto/portfólio é irreversível pela UI; versões não têm endpoint de exclusão.
- Features/fluxos IBM ficam ocultos na UI (inclusive por URL), mas backend/dados não foram removidos.
- Editor: o JSON IBM preservado no backend é a fonte de verdade; o diagrama é parcial. `data.sourceId` é o ID IBM (`sourceRef` só vale na revisão de origem). Salvar layout envia só o contrato visual, nunca o objeto React Flow inteiro.
- Não invente endpoints: não existem listagem de usuários, recuperação de senha, descoberta IBM completa, save conjunto diagrama+layout ou publicação Live.

## Referência

`frontend-handoff/` (gitignorado, só local) contém o pacote de continuidade: `docs/contexto-do-projeto.md`, `docs/integracao-backend.md`, `docs/plano-inicial-frontend.md`, coleção `bruno/` e `reference/`. Controllers/DTOs do backend (quando acessíveis) prevalecem sobre essa fotografia.
