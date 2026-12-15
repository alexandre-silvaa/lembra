# Lembra: front-end PWA (plano 2 de 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar o app instalável (`apps/web`) com cadastro, login, lembretes (criar, editar, concluir, adiar, excluir, recorrência, histórico), leitura offline e notificações push com as ações "Adiar 10 min" e "Concluir" funcionando com o app fechado.

**Architecture:** React 19 + Vite com organização por features (`auth`, `reminders`, `notifications`, `settings`) sobre o padrão container → presentation → types do Manual v3. Leituras e escritas passam pelo TanStack Query (cache persistido em IndexedDB dá a leitura offline); a sessão é por cookies `httpOnly` com cabeçalho CSRF e refresh em voo único; o service worker (`injectManifest`) recebe o push e executa as ações da notificação com um token de ação assinado pela API, sem cookie. A tarefa 1 acrescenta esse token à API.

**Tech Stack:** React 19 (React Compiler), Vite, TypeScript, Tailwind v4 (`@theme`), React Router, TanStack Query (+ persist-client), Axios, React Hook Form + Yup, luxon, js-cookie, idb-keyval, vite-plugin-pwa (`injectManifest`) + workbox, `@fontsource-variable/gabarito` e `instrument-sans`, Vitest + Testing Library + MSW, ESLint (`jsx-a11y`). Versões: copiar as do `C:/dev/pessoal/pomo-space/package.json` para React, Vite, Tailwind, Vitest, TypeScript-ESLint e os plugins de React; as demais, as atuais.

**Spec:** `docs/superpowers/specs/2026-12-14-lembra-design.md` (seções "Front-end" e "Direção visual"). Manual: `C:/Users/Alexandre/Downloads/docs/MANUAL_ARQUITETURA_v3.md`. API pronta: `docs/superpowers/plans/2026-12-14-lembra-api.md` e `apps/api/README.md`. O plano seguinte é o 3 (implantação na VM da Oracle).

## Global Constraints

Do spec e do Manual v3 (valem para todas as tarefas):

- **Features no lugar de `modules/`.** Cada tela tem `container.tsx`, `presentation.tsx`, `types.ts` (+ `schema.ts` se houver formulário), com `components/`, `hooks/`, `utils/`, `api.ts` e `index.ts` (API pública) na feature. Uma feature só importa de outra pelo `index.ts`. Só vai para `shared/` o que duas ou mais features usam. Testes ao lado do código (`*.test.ts(x)`).
- Container sem HTML; presentation sem estado nem regra de negócio; props `readonly`; tipos com prefixo `I`; pastas em kebab-case; aliases `@/`; `App.tsx` só com Providers + `Outlet`; `main.tsx` só monta.
- Variáveis de ambiente **só** via `shared/config` (nunca `import.meta.env` fora dele); nada sensível no bundle.
- Formulários com **Yup + yupResolver + React Hook Form**. A API continua validando tudo (zod).
- Requisições na tela passam por `performRequestWithHandlers` (`useRequestHandler`) ou, nas leituras e escritas de lembretes, pelos hooks do TanStack Query cujo `QueryClient` global chama `executeOnServerError` e `notify`. Nunca tratar erro de request ad hoc no container.
- **Estilo:** Tailwind v4, **todos os tokens no `shared/styles/index.css` (`@theme`)**; nenhum hex, fonte ou tamanho solto em componente; focus visível (`:focus-visible`); `prefers-reduced-motion` respeitado; `eslint-plugin-jsx-a11y` ligado; contraste mínimo AA.
- **Sessão:** cookies `httpOnly` emitidos pela API (o JS não os lê). Axios com `withCredentials`; cabeçalho `x-csrf-token` (valor do cookie `csrf`, legível) em toda requisição que não é GET; refresh disparado por **401**; nada de token em `localStorage`.
- API em `/api` (mesma origem): em desenvolvimento o Vite faz proxy de `/api/*` para `http://localhost:3000` removendo o prefixo; em produção o Caddy (plano 3) faz o mesmo. A API não tem prefixo.
- **Textos** em português do Brasil, frase normal, verbos simples, sem caixa alta, sem setas nos botões, sem rótulos decorativos. Vazio: "Nenhum lembrete por aqui. Toque em + para criar o primeiro." Erro de rede: "Não foi possível salvar. Verifique a conexão e tente de novo." Notificação: título do lembrete, corpo "Agora, às 14:30", ações "Adiar 10 min" e "Concluir". Instalação no iPhone, numerada: 1. Toque em Compartilhar. 2. Toque em Adicionar à Tela de Início. 3. Abra o lembra pelo ícone e ative as notificações. A mesma ação mantém o nome no fluxo ("Concluir" no botão, "Concluído" no aviso).
- **Visual** (spec, "o nó no lenço"): tokens `primary #1E2A78`/`#8FA0FF`, `background #F4F5F9`/`#0E1230`, `surface #FFFFFF`/`#171C42`, `text #171A2E`/`#ECEEF8`, `text-muted #5B6078`/`#A3A8C7`, `accent #F2A900` (só "vence agora", nunca cor de texto), `success #1F7A4D`, `error #C62E4A` (claro e escuro; ajustar o escuro para AA). Fontes: Gabarito (600 a 800) em horários e títulos de tela, Instrument Sans (400 a 600) no resto; numerais tabulares nos horários. Escala 14, 16, 20, 28 e 56 px. Mobile primeiro, alinhado à esquerda, fio a 24 px da borda, ação principal ao alcance do polegar. Movimento só em resposta a ação (desatar o nó, abrir a folha de adiar). Sem cartões repetidos, sem sombras decorativas, sem animação de entrada.
- Commits em **Conventional Commits, em português**, sem menção ao Claude; antes de cada commit rodar `npm run verify` (agora inclui a web). Nunca ler nem exibir `.env`.

Decisão do plano que difere do spec: a chave pública VAPID vem de `GET /push/vapid-public-key` (já existe na API, exige sessão), não de `config`; assim a chave nunca fica desalinhada do servidor e não entra no bundle.

Valores escolhidos por este plano (ajustáveis): token de ação vale 24 h e só faz "adiar 10 min" e "concluir"; refresh em voo único com trava entre abas; cache offline de 7 dias, só de lembretes, separado por usuário e apagado no logout; histórico de 20 em 20.

**Atenção (Windows):** uma política de Controle de Aplicativo bloqueia binários não assinados. Vite 8 e Tailwind v4 usam binários nativos; se `npm test -w apps/web` ou `npm run build -w apps/web` falhar com "bloqueou este arquivo", acrescentar um serviço `test-web` ao `docker-compose.dev.yml` (mesmo padrão do `test`) e o script raiz `test:web:docker`, e rodar por ele. **Não iniciar o Docker Desktop**: pedir ao dono.

## Review Focus

Entradas e falhas que o spec implica e nenhuma tarefa de comportamento principal cobriria; cada uma tem seu teste na tarefa indicada.

1. **Várias requisições recebem 401 ao mesmo tempo** (token de acesso vencido, ou duas abas abertas): sai **um** refresh só, todas repetem com sucesso, e um refresh que também falha com 401 encerra a sessão e limpa os dados locais, sem laço infinito. (Tarefa 3)
2. **Fuso e horário que não existe:** o horário aparece no fuso do lembrete, não no do aparelho; 02:30 no dia em que o relógio adianta vira o próximo instante válido; "Hoje" e "Amanhã" seguem o fuso do lembrete. (Tarefa 6)
3. **Texto com emoji e nos limites:** título de 200 caracteres (emoji conta um) é aceito e 201 é recusado antes de ir à API, igual à API; horário no passado é recusado com a mensagem da API; dupla submissão do formulário cria um lembrete só. (Tarefa 8)
4. **iPhone:** num navegador comum (fora da tela de início) o app mostra o guia de instalação e **nunca** chama `Notification.requestPermission`; a permissão só é pedida por toque do usuário, com o app instalado. Permissão negada mostra como reativar. (Tarefa 10)
5. **Aparelho compartilhado:** ao sair, o aparelho deixa de receber os lembretes de quem saiu (assinatura removida na API e no navegador), o cache local é apagado, e quem entra depois não vê nada do anterior, nem offline. (Tarefas 5, 9 e 10)

---

### Task 1: API, token de ação para as ações da notificação

**Files:**
- Create: `apps/api/src/reminders/action-token.ts`, `apps/api/src/reminders/action-token.test.ts`
- Modify: `apps/api/src/reminders/routes.ts` (rota `POST /actions`), `apps/api/src/reminders/routes.test.ts`, `apps/api/src/push/sender.ts` (`PushPayload.actionToken`), `apps/api/src/worker/process-due.ts` (+ `ProcessDeps.actionSecret`), `apps/api/src/worker.ts`, `apps/api/src/worker/process-due.test.ts`, `apps/api/src/security/hardening.test.ts` (token fora do log), `apps/api/README.md`

**Por quê:** as rotas `snooze` e `complete` exigem cookie e CSRF, que o service worker não tem com o app fechado. O push (cifrado de ponta a ponta até o navegador) carrega um token curto que só autoriza essas duas ações naquele lembrete.

**Interfaces:**
- Produces: `signActionToken(secret: string, claims: { userId: string; reminderId: string }, now: Date): string`; `verifyActionToken(secret: string, token: string, now: Date): { userId: string; reminderId: string }` (lança `InvalidActionTokenError`); `ACTION_TOKEN_TTL_HOURS = 24`; `ACTION_SNOOZE_MINUTES = 10`.
- Produces: `POST /actions` com corpo `{ token: string; action: 'snooze' | 'complete' }`, **sem cookie e sem CSRF**: `200` com o lembrete (`ReminderDto`); `401 { message: 'Ação expirada. Abra o lembra.' }` para token inválido, adulterado ou vencido; `404` lembrete inexistente; `409` ao adiar um concluído (mesma regra de `snooze`); `422` ação inválida. Limite por IP: 30/min (`by: 'ip'`, sem `failClosed`).
- Produces: `PushPayload` ganha `actionToken: string`; `ProcessDeps` ganha `actionSecret: string`.
- Consumes: `snoozeReminder`, `completeReminder`, `withUser` e `isUuid` existentes; `config.jwtSecret`.

- [ ] **Step 1: Escrever os testes que falham**

`action-token.test.ts`: (a) `verify(sign(...))` devolve `userId` e `reminderId`; (b) token com 1 caractere alterado, de outro segredo, e **um token de acesso da própria API** lançam `InvalidActionTokenError` (o token de ação usa chave derivada `HMAC-SHA256(jwtSecret, 'lembra-action-v1')` e o de acesso não vale aqui, nem o contrário); (c) vence em 24 h: válido em `now + 23 h 59 min`, inválido em `now + 24 h 1 min`.
`routes.test.ts` ("POST /actions"): (d) com token válido e **sem cookies nem cabeçalho CSRF**, `snooze` devolve `200`, `status: 'pending'` e `notify_at ≈ agora + 10 min`; `complete` devolve `200` com `status: 'done'`; (e) token de um lembrete não mexe em outro, e o de outro usuário não enxerga o lembrete (`404`); (f) token adulterado e vencido dão `401`; ação `'delete'` dá `422`; (g) `complete` repetido continua `200` (idempotente); (h) um token de ação **não** autentica `GET /me` nem outra rota (vai em cookie `access`: `401`).
`process-due.test.ts`: (i) o payload enviado traz `actionToken` que `verifyActionToken` aceita com `userId` e `reminderId` do lembrete.
`hardening.test.ts`: (j) depois de `POST /actions`, nenhuma linha de log contém o token.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/reminders src/worker src/security`
Expected: FAIL (módulo `action-token.js` e rota inexistentes).

- [ ] **Step 3: Implementar**

`action-token.ts` com `fast-jwt` (HS256, como a sessão), `sub` = userId, `rid` = reminderId, `exp` = 24 h, `typ: 'action'` conferido na verificação. Rota `POST /actions` sem `requireAuth` e sem `requireCsrf`: verifica o token, executa `withUser`-via-repositório (`snoozeReminder(ctx, userId, reminderId, ACTION_SNOOZE_MINUTES, now)` ou `completeReminder`) e responde como acima. O worker assina o token ao montar o payload (uma por envio). Documentar no README: o token vale 24 h, só faz essas duas ações naquele lembrete, não é de uso único (complete é idempotente; snooze repetido só adia de novo).

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS, nenhum teste antigo quebrado.

- [ ] **Step 5: Commit**

```bash
git add apps/api
git commit -m "feat: adiciona token de ação para adiar e concluir pela notificação"
```

---

### Task 2: Esqueleto do `apps/web`, tokens de design e CI

**Files:**
- Create: `apps/web/{package.json,tsconfig.json,tsconfig.app.json,tsconfig.node.json,vite.config.ts,eslint.config.js,index.html,.env.example}`
- Create: `apps/web/src/{main.tsx,App.tsx,vite-env.d.ts}`, `apps/web/src/test/setup.ts`, `apps/web/src/test/server.ts` (MSW), `apps/web/src/shared/config/index.ts`, `apps/web/src/shared/styles/index.css`
- Modify: `package.json` (raiz: `verify` inclui a web; `build` inclui a web), `eslint.config.js` (raiz continua ignorando `apps/web`), `.github/workflows/ci.yml` (job `web`: lint, typecheck, test, build), `.gitignore`
- Test: `apps/web/src/shared/config/index.test.ts`, `apps/web/src/App.test.tsx`

**Interfaces:**
- Produces: workspace `@lembra/web` com scripts `dev`, `build` (`tsc -b && vite build`), `lint`, `typecheck`, `test`, `verify` (= lint + typecheck + test); alias `@/` → `src/`; `config` em `shared/config`: `{ API: { BASE_URL: string }, APP: { VERSION: string } }`, sendo `BASE_URL` = `VITE_API_URL` com padrão `/api`.
- Produces: Vitest com `jsdom`, `globals`, `setupFiles` que registra `@testing-library/jest-dom`, `fake-indexeddb/auto`, o servidor MSW (`onUnhandledRequest: 'error'`) e limpa cookies e storage a cada teste.
- Produces: `index.css` com `@theme` completo (cores claras e escuras via `prefers-color-scheme`, fontes, escala, raios, espaçamento do fio) e utilitários de movimento reduzido.

- [ ] **Step 1: Escrever os testes que falham**

`config/index.test.ts`: `config.API.BASE_URL` é `/api` sem a variável e respeita `VITE_API_URL` quando definida (usar `vi.stubEnv` + `vi.resetModules`). `App.test.tsx`: renderizar `<App />` dentro de `MemoryRouter` mostra o marcador de rota (`Outlet`) sem erro.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web`
Expected: FAIL (projeto ainda não existe).

- [ ] **Step 3: Implementar**

Criar o workspace espelhando `pomo-space` (`vite.config.ts` com `react`, `reactCompilerPreset`, `tailwindcss`, alias `@`, bloco `test`; ESLint flat com `jsx-a11y`). `vite.config.ts` também define `server.proxy['/api']` → `http://localhost:3000` com `rewrite` removendo `/api`. `index.html` em `pt-BR`, com `<meta name="theme-color">` e sem script inline (CSP do plano 3 proíbe). `index.css` traz **todos** os tokens da seção "Visual" acima, fontes importadas de `@fontsource-variable`, `:focus-visible` com anel em `primary`, `numeric tabular` para horários e `@media (prefers-reduced-motion: reduce)` zerando transições. CI: job `web` com Node 22, `npm ci`, `npm run verify -w apps/web`, `npm run build -w apps/web`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS (API + web).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: cria o workspace web com Vite, Tailwind, tokens de design e CI"
```

---

### Task 3: Cliente HTTP, CSRF, refresh em voo único e tratamento de erro

**Files:**
- Create: `apps/web/src/shared/services/http.ts`, `.../http.test.ts`, `.../session-events.ts`
- Create: `apps/web/src/shared/utils/execute-on-server-error.ts` (+ teste), `apps/web/src/shared/@types/api.ts`
- Test: `apps/web/src/shared/services/http.test.ts`

**Interfaces:**
- Produces: `http: AxiosInstance` (`baseURL = config.API.BASE_URL`, `withCredentials: true`).
- Produces: `onSessionExpired(listener: () => void): () => void` e `emitSessionExpired(): void` em `session-events.ts` (a feature `auth` assina; o http não importa feature).
- Produces: `executeOnServerError(error: unknown, task: (res: { statusCode: number; message: string; issues?: { path: string; code: string }[] }, err: AxiosError) => void): void`; mensagens: sem resposta (rede) → "Não foi possível conectar. Verifique a conexão e tente de novo."; `429` → "Muitas tentativas. Tente de novo em N segundos." (de `Retry-After`); `5xx` → "Algo deu errado do nosso lado. Tente de novo."; demais usam `message` da API.
- Produces: tipos da API em `@types/api.ts`: `IReminderApi { id; title; note: string|null; dueAt: string; timezone: string; recurrence: { freq: 'daily'|'weekly'|'monthly' } | null; status: 'pending'|'sent'|'done'|'failed'|'cancelled' }`, `IUserApi { id; email; timezone }`, `IPageApi<T> { items: T[]; nextCursor: string | null }`.

- [ ] **Step 1: Escrever os testes que falham** (MSW + Axios real)

(a) Requisição `POST` envia `x-csrf-token` igual ao cookie `csrf`; `GET` não precisa. (b) **Review Focus 1:** com o access vencido, 3 `GET /reminders` simultâneos recebem 401; o MSW conta **1** chamada a `POST /auth/refresh` e as 3 voltam `200` na repetição. (c) o refresh devolve 401: nenhuma repetição em laço (cada requisição tenta no máximo uma vez), `emitSessionExpired` é chamado uma vez e as 3 promessas rejeitam. (d) 401 em `/auth/login` e `/auth/refresh` **não** dispara refresh (credencial errada é só erro). (e) duas "abas" (dois módulos http isolados com `navigator.locks` simulado) disputando: a segunda, ao obter a trava e ver `localStorage['lembra:refreshed-at']` com menos de 10 s, **não** chama o refresh e repete a requisição. (f) `executeOnServerError` cobre rede, 429 com `Retry-After: 30`, 500, 422 e 401.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/shared`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`http.ts`: interceptor de requisição lê o CSRF com `js-cookie` (`Cookies.get('csrf')`); interceptor de resposta: em `401`, se a URL não for `/auth/login`, `/auth/register`, `/auth/refresh` e a requisição ainda não foi repetida (`_retried`), chama `refreshOnce()` e repete. `refreshOnce()` guarda a promessa em voo no módulo (uma só para todas as requisições); com `navigator.locks` disponível, envolve o `POST /auth/refresh` em `navigator.locks.request('lembra-refresh', ...)` e, dentro da trava, pula o refresh se `lembra:refreshed-at` tiver menos de 10 s (a API ainda tolera a corrida por 20 s). Sucesso grava `lembra:refreshed-at`. Falha com 401 chama `emitSessionExpired()` e rejeita.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona cliente HTTP com CSRF e refresh em voo único"
```

---

### Task 4: Providers, notificação, carregamento e componentes compartilhados

**Files:**
- Create: `apps/web/src/shared/context/layout/{layout-context.tsx,use-layout.ts}` (+ teste), `apps/web/src/shared/hooks/{use-request-handler.ts,index.ts}` (+ teste)
- Create: `apps/web/src/shared/components/{button,text-field,text-area,select,sheet,toast-region,screen-loader}/…` (cada um com `index.tsx`, `types.ts`, `*.test.tsx`)
- Create: `apps/web/src/app/{providers.tsx,query-client.ts}` (+ teste de `query-client`)
- Modify: `apps/web/src/App.tsx`

**Interfaces:**
- Produces: `useLayout(): { loading: boolean; setLoading(v: boolean): void; notify(n: { kind: 'success'|'error'|'info'; message: string }): void }`; `<ToastRegion />` (região `role="status"`, `aria-live="polite"`, some sozinha em 5 s; erros usam `role="alert"`).
- Produces: `useRequestHandler(): { performRequestWithHandlers(h: { onRequest?: () => Promise<void>; onError?: (err: unknown) => Promise<void>; onFinish?: () => Promise<void>; setCustomLoader?: (s: boolean) => void; showErrorMessage?: boolean }): Promise<void> }` (contrato do manual, `showErrorMessage` padrão `true`, erro passa por `executeOnServerError` + `notify`).
- Produces: `createQueryClient(notify): QueryClient` com `QueryCache` e `MutationCache` cujo `onError` chama `executeOnServerError` + `notify` (menos para 401 de sessão, que o http já trata); `retry: false` para 4xx e 1 vez para o resto; `staleTime: 30_000`.
- Produces componentes (props `readonly`): `Button { variant: 'primary'|'quiet'|'danger'; loading?; …button props }`; `TextField { label; error?; …input props }` (label ligado por `htmlFor`, erro por `aria-describedby`, `aria-invalid`); `TextArea` idem com contador opcional; `Select { label; options }`; `Sheet { open; title; onClose; children }` (diálogo modal: `role="dialog"`, `aria-modal`, foco preso, Esc fecha, devolve o foco ao abrir/fechar); `ScreenLoader`.

- [ ] **Step 1: Escrever os testes que falham**

`use-request-handler`: sucesso chama `onRequest` e `onFinish`; erro de rede chama `notify` com a mensagem de `executeOnServerError` e ainda chama `onFinish`; `showErrorMessage: false` não notifica; `setCustomLoader` recebe `true` depois `false`. `query-client`: uma mutation que falha com 500 dispara `notify` uma vez; 401 não notifica. Componentes: `TextField` expõe o label e liga o erro com `aria-describedby`; `Button loading` fica `disabled` com `aria-busy`; `Sheet` abre com foco no primeiro controle, Tab não sai dele, Esc chama `onClose`; `ToastRegion` anuncia sucesso e o erro tem `role="alert"`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/shared src/app`
Expected: FAIL.

- [ ] **Step 3: Implementar**

Seguir o contrato acima; componentes só com classes Tailwind dos tokens. `Providers` compõe `LayoutProvider` + `QueryClientProvider` (a sessão entra na tarefa 5, o cache persistido na 9). `App.tsx` = `<Providers><Outlet /><ToastRegion /></Providers>`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona providers, notificações, request handler e componentes base"
```

---

### Task 5: Feature `auth`: sessão, entrar, cadastrar, sair e rotas

**Files:**
- Create: `apps/web/src/features/auth/{index.ts,api.ts,api.test.ts}`
- Create: `apps/web/src/features/auth/session/{session-context.tsx,session-provider.tsx,use-session.ts,types.ts,session.test.tsx}`
- Create: `apps/web/src/features/auth/login/{container.tsx,presentation.tsx,types.ts,schema.ts,login.test.tsx}`
- Create: `apps/web/src/features/auth/cadastro/{container.tsx,presentation.tsx,types.ts,schema.ts,cadastro.test.tsx}`
- Create: `apps/web/src/app/routes.tsx` (+ teste), `apps/web/src/shared/utils/detect-timezone.ts`
- Modify: `apps/web/src/app/providers.tsx`, `apps/web/src/main.tsx`

**Interfaces:**
- Produces (`auth/api.ts`): `authApi.register(b: { email; password; timezone }): Promise<IUserApi>`, `login(b: { email; password }): Promise<IUserApi>`... a API de login devolve o usuário (conferir `apps/api/src/auth/routes.ts`; se devolver só `{ id }`, chamar `me()` em seguida), `me(): Promise<IUserApi>`, `logout(b?: { endpoint?: string }): Promise<void>`.
- Produces (`use-session`): `useSession(): { status: 'loading'|'authenticated'|'anonymous'; user: IUserApi | null; login(b): Promise<void>; register(b): Promise<void>; logout(): Promise<void> }`. Na montagem chama `me()`; `401` → `anonymous`. Assina `onSessionExpired` e vira `anonymous` limpando o `QueryClient`. `logout()` aceita um hook de limpeza registrado por outras features (`registerLogoutTask(fn)`), preenchido nas tarefas 9 e 10.
- Produces: `detectTimezone(): string` = `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- Produces (`routes.tsx`): grupo público `/entrar`, `/cadastro`; grupo protegido `/`, `/novo`, `/lembretes/:id/editar`, `/historico`, `/configuracoes` (rotas das telas ainda não criadas apontam para um placeholder nesta tarefa); anônimo em rota protegida vai para `/entrar`; autenticado em `/entrar` vai para `/`; enquanto `loading`, mostra `ScreenLoader`.
- Schemas Yup: `loginSchema { email: required + e-mail; password: required }`; `cadastroSchema { email; password: min 10, max 256; confirmPassword: igual }` com as mensagens "Informe um e-mail válido.", "A senha precisa de pelo menos 10 caracteres.", "As senhas não conferem.".

- [ ] **Step 1: Escrever os testes que falham**

`session.test`: com `GET /me` `200` o status vira `authenticated`; com `401`, `anonymous`; `onSessionExpired` leva a `anonymous`; **Review Focus 5 (parte web):** `logout()` chama `POST /auth/logout` com o corpo `{ endpoint }` quando há assinatura, executa as tarefas de limpeza registradas, esvazia o `QueryClient`, e **mesmo se a API falhar (rede)** a sessão local acaba como `anonymous`. `login.test`/`cadastro.test`: envio válido chama a API e navega para `/`; senha de 9 caracteres e confirmação diferente mostram o erro no campo; `409` mostra "Este e-mail já tem cadastro." (usar a `message` da API); `429` mostra o tempo de espera; botão fica `loading` e **um duplo clique envia uma vez**. `routes.test`: as quatro regras de redirecionamento acima.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/features/auth src/app`
Expected: FAIL.

- [ ] **Step 3: Implementar**

Container → presentation → types por tela; telas: título "Entrar" / "Criar conta", campos com label, link para a outra tela, senha com `autocomplete` correto (`current-password`/`new-password`), `inputMode`/`autocomplete="email"`. O cadastro envia `timezone: detectTimezone()`. Telas só alinhadas à esquerda, sem cartão ao redor.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona sessão, telas de entrar e cadastro e rotas públicas e protegidas"
```

---

### Task 6: Feature `reminders`, domínio: API, horários e hooks do TanStack Query

**Files:**
- Create: `apps/web/src/features/reminders/{index.ts,types.ts,api.ts,api.test.ts}`
- Create: `apps/web/src/features/reminders/utils/{time.ts,time.test.ts,group.ts,group.test.ts,recurrence.ts}`
- Create: `apps/web/src/features/reminders/hooks/{keys.ts,use-reminders.ts,use-history.ts,use-reminder-mutations.ts}` (+ `*.test.tsx`)
- Create: `apps/web/src/shared/hooks/use-paginated-request.ts` (+ teste)

**Interfaces:**
- Produces (`api.ts`): `remindersApi.list(p: { status: 'pending'|'history'; cursor?: string; limit?: number }): Promise<IPageApi<IReminderApi>>`, `get(id)`, `create(b: ICreateReminder)`, `update(id, b: Partial<ICreateReminder>)` (nota `null` apaga), `remove(id)`, `complete(id)`, `snooze(id, minutes)`; `ICreateReminder = { title; note?: string|null; dueAt: string; timezone: string; recurrence?: { freq } | null }`.
- Produces (`time.ts`, luxon): `localInputToIso(local: string /* 'YYYY-MM-DDTHH:mm' */, zone: string): string` (hora inexistente avança para o próximo instante válido); `isoToLocalInput(iso: string, zone: string): string`; `formatTime(iso, zone): string` ('14:30'); `formatDayLabel(iso, zone, now: Date): 'Hoje' | 'Amanhã' | string` (outros: 'sex., 18 dez.'); `formatRelative(iso, now: Date): string` ('daqui a 42 minutos', 'há 5 minutos'); `isPastBeyondTolerance(iso: string, now: Date): boolean` (60 s, igual à API).
- Produces (`group.ts`): `groupByDay(items: IReminderApi[], now: Date): { label: string; items: IReminderApi[] }[]` (ordem do tempo; usa o fuso de cada lembrete) e `pickNext(items, now): IReminderApi | null` (primeiro `pending` ainda não vencido; se nenhum, o `pending` mais atrasado).
- Produces (hooks): `useReminders(): UseQueryResult<IReminderApi[]>` (chave `['reminders', userId, 'pending']`; junta as páginas até `nextCursor` nulo, teto de 500); `useHistory(): { items; loadNextPage; hasMore; loading }` implementado sobre `usePaginatedRequest`, que expõe o contrato do manual (`items`, `loading`, `totalItems?`, `loadNextPage`, `reset`, `loadFirstPage`) com `useInfiniteQuery` por baixo (chave `['reminders', userId, 'history']`, páginas de 20); `useReminderMutations(): { create, update, complete, snooze, remove }` (cada uma é um `useMutation`; `complete`, `snooze` e `remove` fazem **atualização otimista** na lista `pending` com retorno ao estado anterior em erro, e todas invalidam `['reminders', userId]` ao terminar).
- Consumes: `useSession().user.id`, `http`, `IReminderApi`.

- [ ] **Step 1: Escrever os testes que falham**

`time.test` (**Review Focus 2**): `localInputToIso('2027-03-14T02:30', 'America/New_York')` é o instante de `03:30` local (o 02:30 não existe); `formatTime('2026-12-16T11:00:00Z', 'America/Sao_Paulo')` é `08:00` independente do fuso do aparelho (rodar o teste com `TZ=Asia/Tokyo` via `vi.stubEnv`/`process.env.TZ` e ver que não muda); `isoToLocalInput` desfaz `localInputToIso` (ida e volta); `formatDayLabel` devolve `Hoje` quando é hoje **no fuso do lembrete** (um instante que já é amanhã em Tóquio e ainda hoje em São Paulo); `formatRelative` em pt-BR (`daqui a 42 minutos`, `há 5 minutos`); `isPastBeyondTolerance` falso a 59 s e verdadeiro a 61 s. `group.test`: ordem, rótulos, `pickNext` com todos atrasados e com lista vazia. `api.test` (MSW): cada método usa o verbo, o caminho e o corpo certos; `list` repassa `cursor`. `use-reminders.test`: `complete` otimista remove o item da lista antes da resposta e **volta** se a API responder 500 (e `notify` é chamado); `snooze` troca o horário; `create` invalida e a lista recarrega; a chave inclui o `userId` (outro usuário não reaproveita o cache). `use-history.test`: `loadNextPage` busca a próxima página com o cursor e acumula; `hasMore` falso quando `nextCursor` é nulo. `use-paginated-request.test`: contrato (`items`, `loadNextPage`, `reset`).

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/features/reminders src/shared/hooks`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`time.ts` usa `DateTime.fromFormat(local, "yyyy-MM-dd'T'HH:mm", { zone })` (luxon já avança horário inexistente) e `Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })`. Nenhuma função lê o fuso do aparelho. Hooks só chamam `remindersApi`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona domínio de lembretes no front com horários por fuso e cache otimista"
```

---

### Task 7: Tela inicial: o fio, o próximo lembrete e a lista

**Files:**
- Create: `apps/web/src/features/reminders/home/{container.tsx,presentation.tsx,types.ts,home.test.tsx}`
- Create: `apps/web/src/features/reminders/home/components/{next-reminder.tsx,thread.tsx,reminder-row.tsx,knot.tsx,empty-state.tsx}` (+ testes)
- Create: `apps/web/src/shared/assets/knot.svg`
- Modify: `apps/web/src/app/routes.tsx` (rota `/` → `HomeContainer`), `apps/web/src/shared/styles/index.css` (classes do fio e da animação, só com tokens)

**Interfaces:**
- Produces: `HomeContainer` (usa `useReminders`, `useReminderMutations`, `useSession`) e `IHomePresentation { readonly next: IReminderView | null; readonly groups: { label: string; rows: IReminderView[] }[]; readonly loading: boolean; readonly error: boolean; readonly online: boolean; readonly onComplete(id: string): void; readonly onOpen(id: string): void; readonly onCreate(): void; readonly onRetry(): void }`, com `IReminderView { id; time: string; title: string; relative?: string; repeats: boolean; state: 'pending'|'overdue'|'sent' }` (a tradução `IReminderApi → IReminderView` é do container, em `utils`).
- Layout conforme o esboço do spec: "Próximo" com horário em 56 px, título e "daqui a 42 minutos"; grupos "Hoje"/"Amanhã"/data; cada linha tem um nó no fio (`state: 'pending'` amarrado, `'sent'` amarrado com marca "Avisado", `'overdue'` com `accent` e o texto "Atrasado"), horário, título e `↻` (ícone SVG com `aria-label="Repete"`) quando repete; botão "Concluir" por linha (alvo de toque de 44 px); `Novo lembrete` flutuante no canto inferior direito; ícone de configurações no topo com `aria-label="Configurações"` e link "Histórico".
- Estados: carregando (esqueleto sem animação); erro com "Não foi possível carregar os lembretes." e botão "Tentar de novo"; vazio com o texto do spec; **offline** (`navigator.onLine === false`) com a faixa "Sem conexão. Mostrando o que está salvo neste aparelho." e criação/edição desativadas com a mesma explicação.

- [ ] **Step 1: Escrever os testes que falham**

Com MSW devolvendo 3 lembretes (hoje, hoje, amanhã; um recorrente; um com `status: 'sent'`): a presentation mostra "Próximo" com o horário do `pickNext` e os grupos "Hoje" e "Amanhã" na ordem; o recorrente tem "Repete"; o `sent` mostra "Avisado"; o atrasado mostra "Atrasado". Tocar "Concluir" chama a API, o item some **antes** da resposta (otimista), o nó recebe a classe de animação `desatando` e o aviso "Concluído" aparece (`notify`); com `prefers-reduced-motion` a classe de animação não é aplicada. Lista vazia mostra o texto exato do spec. Erro 500 mostra o erro e "Tentar de novo" refaz a chamada. Offline: faixa visível e botão "Novo lembrete" desabilitado. Lista com título de 200 emojis não quebra o layout (a linha trunca com reticências e o título completo está em `title`/`aria-label`).

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/features/reminders/home`
Expected: FAIL.

- [ ] **Step 3: Implementar**

Container → presentation; componentes locais estendem `IHomePresentation`. O fio é uma linha vertical (`border-l` com token `primary`) a 24 px da borda; o nó é um SVG pequeno em `knot.tsx` com dois estados; a animação de desatar é uma transição CSS curta de `transform`/`opacity` em `index.css`, desligada em `prefers-reduced-motion`. Sem sombras, sem cartões.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona tela inicial com o fio de lembretes e o próximo lembrete"
```

---

### Task 8: Criar, editar, adiar, excluir e histórico

**Files:**
- Create: `apps/web/src/features/reminders/form/{container.tsx,presentation.tsx,types.ts,schema.ts,schema.test.ts,form.test.tsx}`
- Create: `apps/web/src/features/reminders/form/components/{recurrence-field.tsx,snooze-sheet.tsx,delete-confirm.tsx}` (+ testes)
- Create: `apps/web/src/features/reminders/history/{container.tsx,presentation.tsx,types.ts,history.test.tsx}`
- Modify: `apps/web/src/app/routes.tsx` (`/novo`, `/lembretes/:id/editar`, `/historico`), `apps/web/src/features/reminders/index.ts`, `apps/web/src/features/reminders/home/{container.tsx,presentation.tsx,types.ts,components/reminder-row.tsx}` (botão "Adiar" na linha, que abre a `SnoozeSheet`) e `home.test.tsx`

**Interfaces:**
- Produces (`schema.ts`): `reminderFormSchema` com `title` (trim, obrigatório, até 200 **pontos de código**, mensagem "O título pode ter até 200 caracteres."), `note` (até 2000, vazio vira ausente), `when` (`'YYYY-MM-DDTHH:mm'`, obrigatório), `timezone` (IANA válida), `recurrence` (`'none'|'daily'|'weekly'|'monthly'`); teste `when` não passou segundo `isPastBeyondTolerance` com a mensagem "Escolha um horário que ainda não passou." (a mesma da API). `charCount = (s: string) => [...s].length` em `shared/utils`.
- Produces: `FormContainer` usado em `/novo` e `/lembretes/:id/editar` (mesmo container, `id` opcional; no modo edição carrega com `get(id)` e preenche); `IFormPresentation { readonly values; readonly errors; readonly submitting: boolean; readonly editing: boolean; readonly onSubmit(): void; readonly onCancel(): void; readonly onDelete?(): void; readonly register; readonly titleCount: number; readonly noteCount: number }`.
- Produces: `SnoozeSheet { open; onPick(minutes: number): void; onClose }` com 10 min, 30 min, 1 h, "Amanhã às 9:00" (calcula os minutos até o próximo 09:00 no fuso do lembrete; máx. 1440) e acionado pela linha da tela inicial com o botão "Adiar" (acrescentar na linha, ao lado de "Concluir"); `DeleteConfirm` (diálogo "Excluir este lembrete? Não dá para desfazer." com "Excluir" e "Cancelar"; em série recorrente a frase acrescenta "A repetição também termina.").
- Produces: `HistoryContainer` (`useHistory`, botão "Carregar mais" quando `hasMore`, estados vazio "Nada no histórico ainda." e erro), com cada item mostrando status "Concluído" ou "Não enviado" (`failed`).
- Valores iniciais do formulário: `timezone` = `user.timezone`; `when` = próxima hora cheia; fuso editável por `Select` (lista de `Intl.supportedValuesOf('timeZone')`) mostrado em "Fuso: America/Sao_Paulo" com "Alterar".

- [ ] **Step 1: Escrever os testes que falham**

`schema.test` (**Review Focus 3**): título de 200 emojis (`'🦷'.repeat(200)`) é válido e `'🦷'.repeat(201)` e `'a'.repeat(201)` dão a mensagem; título só com espaços inválido; nota de 2001 inválida; `when` 30 s no passado válido e 2 min no passado inválido; fuso inválido recusado. `form.test`: criar envia `dueAt` convertido pelo fuso escolhido (`localInputToIso`), `recurrence: null` quando "Não repete"; **duplo clique em "Salvar" envia uma só vez** (MSW conta 1 `POST`) e o botão fica em `loading`; sucesso volta para `/` com o aviso "Lembrete criado."; erro `422` da API (`PAST_MESSAGE`) aparece no campo de horário; erro de rede mostra "Não foi possível salvar. Verifique a conexão e tente de novo." e **mantém o que foi digitado**; no modo edição o formulário vem preenchido (incluindo a recorrência) e `PATCH` envia **só os campos alterados**; "Excluir" abre o diálogo e só chama `DELETE` depois de confirmar. `snooze-sheet.test`: cada opção chama `onPick` com os minutos certos; a opção "Amanhã às 9:00" nunca passa de 1440 e é a próxima 09:00 do fuso do lembrete. `history.test`: carrega a primeira página, "Carregar mais" acrescenta a segunda, some quando acaba.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/features/reminders`
Expected: FAIL.

- [ ] **Step 3: Implementar**

React Hook Form + `yupResolver(reminderFormSchema)`; contador "37/200" ligado ao campo por `aria-describedby`; a presentation não calcula nada. A conversão `when + timezone → ISO` é do container (`localInputToIso`). Campo de data/hora com `<input type="datetime-local">` (teclado nativo no celular).

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona criar, editar, adiar, excluir e histórico de lembretes"
```

---

### Task 9: PWA: manifesto, ícone, service worker, push, ações e leitura offline

**Files:**
- Create: `apps/web/src/sw.ts`, `apps/web/src/sw/{handlers.ts,handlers.test.ts,types.ts}`
- Create: `apps/web/src/shared/assets/{icon.svg,icon-maskable.svg}`, `apps/web/public/icons/` (192, 512, maskable 512 e `apple-touch-icon` 180, gerados do SVG por `@vite-pwa/assets-generator`; commitar os PNGs gerados)
- Create: `apps/web/src/app/persistence/{persister.ts,persister.test.ts,persisted-provider.tsx}`
- Modify: `apps/web/vite.config.ts` (`VitePWA({ strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts', manifest: {...} })`), `apps/web/index.html` (`apple-touch-icon`, `apple-mobile-web-app-capable`), `apps/web/src/app/providers.tsx` (trocar `QueryClientProvider` por `PersistQueryClientProvider`), `apps/web/src/features/auth/session/session-provider.tsx` (registrar a limpeza do cache)

**Interfaces:**
- Manifesto: `name: 'lembra'`, `short_name: 'lembra'`, `lang: 'pt-BR'`, `display: 'standalone'`, `start_url: '/'`, `scope: '/'`, `theme_color` e `background_color` dos tokens, ícones 192/512 + maskable. O nome do ícone (um nó branco sobre anil, com margem de segurança de 20 % para o maskable) é um SVG desenhado à mão em `icon.svg`.
- Produces (`sw/handlers.ts`, funções puras com dependências injetadas para teste): `handlePush(data: unknown, deps: { show(title: string, options: NotificationOptions): Promise<void> }): Promise<void>` (descarta payload malformado sem lançar; usa `tag: reminderId` para a mesma notificação não aparecer duas vezes; `actions` do payload; `data: { reminderId, actionToken }`); `handleNotificationClick(e: { action: string; data: { reminderId?: string; actionToken?: string } }, deps: { fetch: typeof fetch; apiBase: string; focusOrOpen(url: string): Promise<void>; show(title, options): Promise<void> }): Promise<void>`.
- Comportamento do clique: `action === 'snooze' | 'complete'` com `actionToken` → `POST {apiBase}/actions` com `{ token, action }`, **sem credenciais**; `200` (ou `409` ao adiar um concluído) → fecha em silêncio; `401` → mostra "Ação expirada. Abra o lembra." e abre o app; erro de rede → mostra "Não foi possível adiar. Abra o lembra." (ou "concluir") e abre o app; clique no corpo da notificação → `focusOrOpen('/')`. Só abre URLs da própria origem.
- Cache de dados (`persister.ts`): `createPersister(userId): Persister` sobre `idb-keyval` com chave `lembra-cache:<userId>`; `shouldDehydrateQuery` só para `queryKey[0] === 'reminders'` com `status === 'success'`; `maxAge` 7 dias; `buster = config.APP.VERSION`; `clearPersistedCache(): Promise<void>` apaga **todas** as chaves `lembra-cache:*`.
- O service worker: `precacheAndRoute(self.__WB_MANIFEST)`, `NavigationRoute` com fallback para `index.html` (exceto `/api/`), **sem cache de `/api/*`** (rede direta), `self.skipWaiting` somente após a mensagem `SKIP_WAITING` (o app mostra "Nova versão disponível. Atualizar" e recarrega).

- [ ] **Step 1: Escrever os testes que falham**

`handlers.test`: (a) push válido mostra a notificação com `title`, `body`, `tag` = `reminderId`, as duas `actions` e `data` com o token; (b) payload `null`, texto solto e JSON sem `title` não lançam e não mostram nada; (c) clique em `complete` faz **um** `fetch` para `/api/actions` com `{ token, action: 'complete' }`, `credentials: 'omit'` e sem cabeçalho de cookie; (d) `snooze` idem, e `409` não mostra erro; (e) `401` e erro de rede mostram a mensagem certa ("Não foi possível adiar. Abra o lembra." / "...concluir...") e chamam `focusOrOpen('/')`; (f) clique no corpo chama `focusOrOpen('/')`; (g) sem `actionToken` na ação não faz `fetch`. `persister.test` (`fake-indexeddb`): grava só queries `reminders` com sucesso; **Review Focus 5:** o cache do usuário A não é lido ao abrir como usuário B, e `clearPersistedCache` apaga os dois; cache com `buster` diferente é descartado. `session.test` (tarefa 5, estender): `logout()` chama `clearPersistedCache` e, depois dele, ler o IndexedDB não devolve lembretes.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/sw src/app/persistence src/features/auth`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`sw.ts` só liga os handlers aos eventos (`push`, `notificationclick`, `message`); toda a lógica está em `handlers.ts`. `apiBase` e `config` vêm de `shared/config` (o SW é compilado pelo Vite, então `import.meta.env` resolve via `config`). Verificar `npm run build -w apps/web` gera `dist/sw.js`, `dist/manifest.webmanifest` e os ícones; conferir que `dist/sw.js` não contém segredos.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify && npm run build -w apps/web`
Expected: PASS; `dist/` com `sw.js` e `manifest.webmanifest`.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona PWA com service worker, ações da notificação e leitura offline"
```

---

### Task 10: Feature `notifications` e tela de configurações

**Files:**
- Create: `apps/web/src/features/notifications/{index.ts,api.ts,api.test.ts}`
- Create: `apps/web/src/features/notifications/utils/{platform.ts,platform.test.ts,vapid.ts,vapid.test.ts}`
- Create: `apps/web/src/features/notifications/hooks/{use-push-notifications.ts,use-install-prompt.ts}` (+ testes)
- Create: `apps/web/src/features/settings/{index.ts,types.ts,container.tsx,presentation.tsx,settings.test.tsx}`
- Create: `apps/web/src/features/settings/components/{notifications-section.tsx,install-section.tsx,account-section.tsx}` (+ testes)
- Modify: `apps/web/src/app/routes.tsx` (`/configuracoes`), `apps/web/src/features/auth/session/session-provider.tsx` (registrar a limpeza de push no logout)

**Interfaces:**
- Produces (`api.ts`): `notificationsApi.vapidPublicKey(): Promise<string>`, `subscribe(s: PushSubscriptionJSON)` (`POST /push/subscriptions` com `{ endpoint, keys }`), `unsubscribe(endpoint: string)`.
- Produces (`platform.ts`): `isIos(ua?: string): boolean`, `isStandalone(): boolean` (`matchMedia('(display-mode: standalone)')` ou `navigator.standalone`), `supportsPush(): boolean` (`serviceWorker`, `PushManager`, `Notification`).
- Produces (`vapid.ts`): `urlBase64ToUint8Array(base64: string): Uint8Array`.
- Produces (`use-push-notifications`): `usePushNotifications(): { status: 'unsupported'|'needs-install'|'ready'|'denied'|'subscribed'; busy: boolean; enable(): Promise<void>; disable(): Promise<void>; currentEndpoint(): Promise<string | null> }`. Regras: `unsupported` se não há suporte; **`needs-install` quando é iOS e não está instalado** (fora do modo `standalone`); `denied` se `Notification.permission === 'denied'`; `subscribed` se já há `PushSubscription`; senão `ready`. `enable()` só pode ser chamado por toque do usuário: chama `Notification.requestPermission()`, busca a chave com `vapidPublicKey()`, `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`, envia com `subscribe(...)`; se o envio falhar, desfaz a assinatura local e avisa "Não foi possível ativar. Tente de novo.". `disable()` remove na API e no navegador. Registra a tarefa de logout (`registerLogoutTask`) que faz `unsubscribe` local e entrega o `endpoint` ao logout da tarefa 5.
- Produces (`use-install-prompt`): `{ canInstall: boolean; install(): Promise<void>; installed: boolean }` com `beforeinstallprompt` (Android/desktop).
- Tela de configurações (`/configuracoes`): seção "Notificações" (estado + botão "Ativar notificações" / "Desativar"; `denied` mostra "As notificações estão bloqueadas. Reative nas configurações do navegador para este site."; `unsupported` mostra "Este navegador não recebe notificações."); seção "Instalar" (Android: botão "Instalar o lembra" quando `canInstall`; iPhone: a lista numerada de 3 passos do spec; já instalado: "O lembra está instalado."); seção "Conta" com o e-mail e o botão "Sair".

- [ ] **Step 1: Escrever os testes que falham**

`platform.test`: UA de iPhone/iPad é `isIos`; `navigator.standalone === true` e `display-mode` contam como instalado. `use-push-notifications.test` (**Review Focus 4**): iPhone fora da tela de início → `needs-install`, e **`Notification.requestPermission` não é chamado** nem na montagem nem ao clicar (o botão nem aparece; aparece o guia); iPhone instalado + `enable()` pede a permissão **uma vez**, assina com a chave convertida e `POST /push/subscriptions` com `{ endpoint, keys }`; permissão negada vira `denied` e não assina; falha da API desfaz a assinatura local; `disable()` chama `DELETE` e `unsubscribe()`; **o hook nunca pede permissão sozinho** (`requestPermission` só dentro de `enable`). `settings.test`: o guia numerado do iPhone aparece com os 3 passos exatos; "Sair" chama `POST /auth/logout` com o `endpoint` da assinatura atual, remove a assinatura local (**Review Focus 5**) e volta para `/entrar`; o e-mail da conta aparece; `denied` mostra a instrução de reativar.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/features/notifications src/features/settings`
Expected: FAIL.

- [ ] **Step 3: Implementar**

Simular `Notification`, `PushManager` e o `ServiceWorkerRegistration` nos testes com objetos falsos injetados por um `getRegistration()` isolado em `utils` (sem isso o jsdom não tem service worker). Presentations sem estado; texto dos passos copiado do spec.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona notificações push, guia de instalação e configurações"
```

---

### Task 11: Tema escuro, acessibilidade, documentação e verificação final

**Files:**
- Create: `apps/web/README.md`, `docs/superpowers/plans/2026-12-15-lembra-web-device-checklist.md`
- Modify: `apps/web/src/shared/styles/index.css` (variante escura completa), `README.md` (raiz: estado, comandos, estrutura), `apps/web/.env.example`
- Test: `apps/web/src/shared/styles/contrast.test.ts`, `apps/web/src/app/a11y.test.tsx`

**Interfaces:**
- Produces: `contrastRatio(foreground: string, background: string): number` (utilitário só de teste em `src/test/contrast.ts`, fórmula WCAG).

- [ ] **Step 1: Escrever os testes que falham**

`contrast.test`: lê os tokens de `index.css` (claro e escuro) e exige razão ≥ 4,5 para `text`/`background`, `text`/`surface`, `text-muted`/`background`, `text-muted`/`surface`, `primary` (como fundo do botão) com o texto do botão, `error` e `success` sobre `background`; ≥ 3 para o anel de foco e o nó `primary` sobre `background`; e que `accent` **não** é usado como `color` de texto em nenhum arquivo `*.tsx` (busca por `text-accent`). `a11y.test`: cada tela (entrar, cadastro, início, formulário, histórico, configurações) renderiza com um `h1`, todo `input` tem label, todo botão tem nome acessível, a navegação por Tab percorre as ações na ordem visual, e o `Sheet` devolve o foco ao elemento que o abriu.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/web -- src/shared/styles src/app/a11y`
Expected: FAIL (tokens escuros incompletos ou ajustes de contraste pendentes).

- [ ] **Step 3: Implementar**

Completar e ajustar os tokens escuros até passar (mudar o token, nunca o limite do teste); ligar `color-scheme` e `<meta name="color-scheme">`. `README.md` do web: como rodar (`npm run dev -w apps/web` com a API e a infraestrutura de `docker-compose.dev.yml` no ar), como testar notificações no desktop (Chrome com `localhost` conta como contexto seguro), estrutura de features, decisões (sessão por cookie, refresh em voo único, token de ação, cache por usuário e apagado no logout, por que o cache offline guarda texto de lembretes em claro neste aparelho e o que isso significa em aparelho compartilhado). O checklist de aparelhos reais (iPhone com iOS 16.4+, Android/Chrome) cobre: instalar, ativar, receber o push com o app fechado, tocar "Adiar 10 min" e "Concluir" na notificação com o app fechado, modo avião (lista offline legível, criação desativada), sair e conferir que o aparelho não recebe mais, e HTTPS obrigatório (depende do plano 3).

- [ ] **Step 4: Verificação final**

Run: `npm run verify && npm run build -w apps/web && npm run docker:build`
Expected: PASS em tudo; `apps/web/dist` gerado. Conferir à mão: `dist/` sem `.env`, sem `VAPID_PRIVATE_KEY`, e `grep -r "localStorage" apps/web/src` só mostra `lembra:refreshed-at`.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona tema escuro, testes de acessibilidade, documentação e checklist de aparelhos"
```

---

## Fora deste plano

Entrega estática pelo Caddy, domínio, HTTPS, CSP de produção, backup e o passo a passo da VM (plano 3). O teste em aparelhos reais depende de HTTPS e só fecha depois do plano 3; o checklist da tarefa 11 fica pronto para isso.
