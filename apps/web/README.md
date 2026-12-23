# Lembra: front-end (PWA)

React 19 + Vite + Tailwind v4, instalável no iPhone e no Android. Fala com a API (`apps/api`) em `/api`, na mesma origem.

## Rodando

Com a API, o worker, o Postgres e o Redis no ar (passo a passo em [`../api/README.md`](../api/README.md)):

```bash
npm run dev -w apps/web     # http://localhost:5173; o Vite repassa /api para localhost:3000
npm run verify -w apps/web  # lint, tipos e testes
npm run build -w apps/web   # dist/ com sw.js e manifest.webmanifest
```

**Notificações no desktop:** no Chrome, `localhost` conta como contexto seguro, então Configurações > Ativar notificações funciona sem HTTPS. No celular o HTTPS é obrigatório (plano 4). O service worker só existe no build; para testar o push em desenvolvimento use `npm run build -w apps/web` e `npx vite preview`.

Os ícones PNG saem dos SVGs em `src/shared/assets` por `node scripts/generate-icons.mjs` (rode só ao mudar os SVGs).

## Estrutura

```
src/app/            providers, rotas, cliente de dados e cache offline (persistence/)
src/features/       auth, reminders, notifications, settings (cada uma: container, presentation, types, api, hooks, utils, index.ts)
src/shared/         componentes, hooks, cliente HTTP, config, estilos (tokens em styles/index.css)
src/sw.ts, src/sw/  service worker: push, ações da notificação, app shell
```

Padrão do Manual de Arquitetura v3: container sem HTML, presentation sem estado, tipos com prefixo `I`, variáveis de ambiente só em `shared/config`, requisições por `useRequestHandler` ou pelos hooks do TanStack Query. Uma feature só importa de outra pelo `index.ts`.

## Decisões

- **Sessão por cookie.** Os cookies `access` e `refresh` são `httpOnly` (o JS não os lê); o `csrf` é legível e vai no cabeçalho `x-csrf-token` nas requisições que não são GET. Nada de token em `localStorage`.
- **Refresh em voo único.** Vários 401 ao mesmo tempo geram um só refresh (promessa compartilhada e trava `navigator.locks` entre abas). Se o refresh também der 401, a sessão acaba e os dados locais são apagados.
- **Token de ação.** O push traz um token assinado de 24 h que só adia 10 min ou conclui. O service worker o usa em `POST /actions`, sem cookie, para os botões da notificação funcionarem com o app fechado.
- **Cache offline por usuário.** Os lembretes já carregados ficam no IndexedDB (7 dias), numa chave por usuário, e são apagados no logout ou quando a sessão expira. O último usuário também fica guardado (id, e-mail, fuso; sem token) para abrir offline.
- **Texto em claro neste aparelho.** O cache guarda títulos e notas **sem cifrar** no IndexedDB do navegador, porque o navegador não tem onde guardar uma chave que o próprio app não leia. Em aparelho compartilhado, quem tiver acesso ao perfil do navegador e à conta do sistema pode ler o que estava em cache. Por isso Sair apaga cache, sessão salva e assinatura de push; em aparelho alheio, use sempre Sair.
- **iPhone.** Push só existe com o app instalado na Tela de Início (iOS 16.4+). Fora disso o app mostra o guia de instalação e nunca chama `Notification.requestPermission`; a permissão só é pedida por toque do usuário.
- **Duas visões do dia.** A tela inicial mostra a régua do dia (a distância entre os lembretes é o tempo entre eles; vertical no celular, horizontal a partir de 900 px) ou os períodos (manhã, tarde e noite). A escolha fica no aparelho (`localStorage`, chave `lembra:day-view`), não na conta.
- **Prévia da repetição.** O formulário calcula os próximos avisos, o total e o último sem ir à API. `utils/occurrences.ts` repete a regra de `apps/api/src/reminders/recurrence.ts`, e `occurrences.test.ts` roda os mesmos casos (`recurrence-cases.json`): mudou a regra lá, o teste quebra aqui. Quem decide é sempre a API.
- **Data e hora.** Seletor próprio (`shared/components/date-time-field`), sempre no fuso do lembrete e navegável pelo teclado.
- **Aba sempre atual.** O service worker avisa as abas abertas quando chega um push ou quando uma ação da notificação dá certo, e a lista se atualiza.
- **Tema.** Claro e escuro pelo sistema; os contrastes AA são conferidos por `contrast.test.ts` (muda-se o token, nunca o limite do teste).
