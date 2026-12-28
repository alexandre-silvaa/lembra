# Lembra: design

Nome de trabalho: **lembra**. Um PWA de lembretes pessoais, com cadastro aberto e
notificações push, hospedado de graça numa VM da Oracle Cloud.

## Intenção e porquê

Pessoas criam lembretes para si mesmas e recebem uma notificação no aparelho na
hora certa, **mesmo com o app fechado**. É um projeto de portfólio: o destaque é
mostrar engenharia de segurança de ponta a ponta (limite de requisições,
criptografia de dados, autenticação robusta, isolamento entre usuários) num produto
pequeno, completo e no ar.

Isto substitui a ideia anterior de plataforma de agendamento multi-tenant. Fica
mais simples no domínio e mais profundo na segurança.

## Objetivos

- Cadastro e login abertos. Cada usuário vê só os próprios lembretes.
- Criar, editar, concluir, adiar e excluir lembretes (título, data/hora, nota opcional).
- Recorrência: diária, semanal e mensal. Horários exibidos no fuso do usuário.
- Notificação push (Web Push) na hora certa, com ações "adiar" e "concluir".
- PWA instalável, com a lista legível offline.
- Segurança (ver seção própria), com testes que provam cada garantia.
- No ar, com HTTPS, de graça, e um README que explica as decisões.

## Não-objetivos

- Criptografia ponta a ponta (o servidor consegue ler o conteúdo; ver decisões).
- E-mail: sem verificação de e-mail e sem recuperação de senha no MVP.
- Compartilhar lembretes entre pessoas, equipes, painel de administração.
- App nativo. Internacionalização além do português do Brasil.

## Anti-objetivos (falha mesmo que "funcione")

- Notificação enviada em duplicidade, ou lembrete perdido sem registro.
- Qualquer usuário conseguir ler ou alterar dados de outro.
- Segredo, senha, token ou texto de lembrete aparecendo em log.
- Uma dependência externa fora do ar derrubar o disparo dos lembretes.

## Restrições

- **Custo zero:** VM da Oracle Cloud (Always Free). Os limites exatos são incertos
  (relatos de 2026 apontam 2 OCPU e 12 GB; ainda sobra para este app). Existe risco de
  recuperação de instância ociosa e de falta de capacidade ao criar a VM.
- **HTTPS obrigatório** (push exige). Precisa de um nome de domínio; subdomínio
  gratuito é suficiente.
- **Aparelhos (definido pelo dono): iPhone e Android.** No iPhone, notificações só
  funcionam com o app adicionado à tela de início (iOS 16.4+), então o app precisa
  guiar a instalação e só pedir a permissão de notificação depois disso. Testar em
  aparelhos reais nos dois sistemas.
- A VM é operada pelo dono: o Claude entrega `docker-compose`, `Caddyfile`, scripts
  e um passo a passo, mas não executa comandos de sistema nela.
- Stack do dono: Node/TS, React, Docker, Postgres; gerenciador de pacotes npm.

## Abordagens consideradas

| | Como | Troca |
|---|---|---|
| **A. VM Oracle + Docker Compose (escolhida)** | Caddy, API, worker, Postgres e Redis na mesma VM. | Worker 24h sem atraso, Redis real, controle total e mais segurança para demonstrar. Em troca, a administração (atualizações, backup, firewall) é do dono, e há risco de limites e capacidade da Oracle. |
| B. Render grátis + Supabase | API em serviço que dorme; um cron externo chama um endpoint a cada minuto. | Sem administrar servidor, mas o disparo depende de um serviço externo, há cold start e o Supabase grátis pausa por inatividade. |
| C. Supabase completo | Supabase Auth, RLS, `pg_cron` e Edge Functions. | O mais rápido, mas a segurança viria pronta e sobraria pouco para o dono implementar e mostrar. |

Escolha: **A**, por entregar o disparo confiável e dar espaço para implementar a segurança.

## Decisões

**Do dono:** vários usuários com cadastro; PWA com push; implementar limite de
requisições por endpoint e criptografia de dados; hospedar na VM da Oracle.

**Minhas (para o dono corrigir):**

- **Stack:** monorepo com npm workspaces (`apps/api`, `apps/web`). Web: React + Vite +
  `vite-plugin-pwa`. API: Node/TS com Fastify. Banco: Postgres 16. Cache e limites: Redis.
  Push: biblioteca `web-push` com chaves VAPID. Validação: zod. Proxy e TLS: Caddy.
- **Disparo:** um worker (processo separado) consulta a cada poucos segundos os lembretes
  vencidos com `SELECT ... FOR UPDATE SKIP LOCKED`, marca como enviado na mesma
  transação e tenta de novo com recuo exponencial se o push falhar.
- **Criptografia:** no servidor, em repouso. Título e nota dos lembretes são cifrados
  com AES-256-GCM, com chave de dados por usuário envelopada por uma chave-mestra que
  vem de variável de ambiente (nunca no banco nem no repositório).
- **Autenticação:** argon2id; bloqueio temporário após falhas; sessão com cookie
  `httpOnly` + `SameSite`, token de acesso curto e refresh com rotação; proteção CSRF.
- **Limite de requisições:** por IP e por usuário, janela deslizante no Redis, limites
  bem mais rígidos em cadastro e login; resposta `429` com `Retry-After`.
- **Isolamento:** Row Level Security no Postgres; a API define o usuário em cada
  transação. Teste automatizado prova que um usuário não lê dados de outro.
- **Outras defesas:** `helmet`, CORS restrito, log de eventos de segurança (sem dados
  sensíveis), varredura de dependências e testes no CI do GitHub Actions.
- **Tempo:** horários em UTC no banco, fuso do usuário guardado por lembrete.
- **Qualidade:** Vitest (unitário e integração com Postgres e Redis reais em container),
  testes dos limites e do isolamento, lint e typecheck no CI.

## Front-end: Manual de Arquitetura v3 + organização por features (como o pomo.orbit), com ajustes

Referências: `Downloads/docs/MANUAL_ARQUITETURA_v3.md` e a organização por features do
`pomo.orbit` (`C:/dev/pessoal/pomo-space`). Vale tudo o que não está listado em
"Ajustes" abaixo, exceto a estrutura `shared/` + `modules/`, que dá lugar às
features. Do manual continuam valendo: padrão container → presentation → types (+ `schema.ts` em formulários), nomes com prefixo
`I`, pastas em kebab-case, props `readonly`, aliases `@/`, variáveis só via
`shared/config`, formulários com Yup + yupResolver + React Hook Form, Axios nos
services, Tailwind v4 com todos os tokens em `shared/styles/index.css` (`@theme`),
acessibilidade (`eslint-plugin-jsx-a11y`) e Vitest em todo fluxo.

### Estrutura (features no lugar de `modules/`)

```
src/
├── App.tsx              # Providers + Outlet, sem regra de negócio
├── main.tsx             # Monta a aplicação
├── app/
│   ├── providers.tsx    # QueryClient, sessão
│   └── routes.tsx       # grupo público (auth) e grupo protegido (exige sessão)
├── features/
│   ├── auth/            # sessão (context, provider, use-session) + telas login/ e cadastro/
│   ├── reminders/       # lista, formulário (criar e editar), histórico; api, hooks de
│   │                    # query, utils de recorrência e fuso
│   ├── notifications/   # assinatura de push, guia de instalação (iPhone), permissão
│   └── settings/        # configurações e sair
├── shared/
│   ├── assets/  components/  config/  hooks/  styles/  utils/
│   └── services/        # só o cliente HTTP (Axios) e os interceptores
└── test/                # setup do Vitest
```

Dentro de cada feature (uma tela por subpasta quando a feature tem mais de uma):
`container.tsx`, `presentation.tsx`, `types.ts`, `schema.ts` (só com formulário),
`components/`, `hooks/`, `utils/`, `api.ts` (chamadas HTTP da feature), testes ao lado
do código e `index.ts` como API pública.

**Regras de features** (herdadas do pomo.orbit, somadas às do manual):

- Uma feature só importa de outra pelo `index.ts`, nunca por arquivos internos.
- Só vai para `shared/` o que é usado por duas ou mais features.
- Os testes ficam ao lado do código (`*.test.ts(x)`).
- Telas muito parecidas reaproveitam o container: `reminders` usa o mesmo para criar
  e editar.
- A divisão do manual em `auth` e `protected` passa a viver nas rotas
  (`app/routes.tsx`): o grupo público leva `auth`, o protegido leva as demais.

### Ajustes ao manual (propostos, a aprovar)

1. **React Query (TanStack Query) no lugar do miolo de `useRequestHandler` e
   `usePaginatedRequest`.** Leituras com `useQuery`, escritas com `useMutation`
   (atualização otimista em concluir e adiar), expostas por hooks da feature
   (ex.: `reminders/hooks/use-reminders.ts`). O tratamento central de loading, erro e notificação continua
   único: o `QueryClient` global chama `executeOnServerError` e o `notify`. O contrato
   de `usePaginatedRequest` (`items`, `loadNextPage`, `totalItems`...) é mantido, com
   `useInfiniteQuery` por baixo, para o histórico. A lista de lembretes pendentes é
   "fetch único", como o manual já prevê. Cache persistido (`persist-client`) dá a
   leitura offline.
2. **Sessão por cookie `httpOnly`, não por token legível.** O manual guarda o token em
   cookie via `js-cookie` e manda `Bearer`. Aqui o servidor emite cookies `httpOnly`
   (o JavaScript não os lê), então não há `Bearer` nem `js-cookie` para o token: o
   Axios usa `withCredentials` e envia o cabeçalho anti-CSRF. O refresh dispara no
   status `401`, não pela comparação do texto "Token expirado". Compatível com a
   seção 16 do manual.
3. **Camada PWA e push** (o manual não cobre): `src/sw.ts` (service worker, via
   `vite-plugin-pwa` em `injectManifest`), manifesto na configuração do Vite,
   feature `notifications` (assinatura na API em `api.ts`, hooks `use-push-notifications` e
   `use-install-prompt`). A chave pública VAPID entra por `config`. No iPhone, a tela de
   configurações guia a instalação antes de pedir a permissão.
4. **Sem `hocs` de permissão nem níveis de usuário:** há um único papel. As rotas
   continuam divididas em `auth` e `protected`.
5. **Tokens de design sem Figma:** as cores, fontes e espaços iniciais serão propostos
   no `index.css` para o dono revisar. Se houver Figma, ele vira a fonte da verdade.
6. **Yup no front, zod na API:** as duas validações cobrem a mesma regra; o servidor
   nunca confia na do cliente (manual, seção 16).
7. **Features no lugar de `modules/`** (modelo do pomo.orbit), mantendo o padrão
   container → presentation → types dentro de cada tela. Arquivos de apoio em
   kebab-case (`use-session.ts`), como no pomo.orbit.
8. **Services por domínio ficam dentro da feature** (`api.ts`), não em
   `shared/services`, que guarda só o cliente HTTP e os interceptores. Assim cada
   feature carrega tudo o que é só dela. Hooks em `shared/hooks` ficam restritos ao
   que for usado por mais de uma feature.
9. **React 19 com React Compiler e Vite**, como no pomo.orbit; fontes locais via
   `@fontsource`.
10. **Entrega estática pelo Caddy** na VM, com fallback para `index.html`, no lugar do
    `vercel.json` do pomo.orbit.

## Direção visual

Sem Figma: este é o ponto de partida, e qualquer mudança de design entra primeiro no
`shared/styles/index.css`.

**Conceito: o nó no lenço.** "Dar um nó no lenço" é a expressão brasileira para não
esquecer algo, e o nome do app já diz isso. O elemento marcante é **o fio**: uma linha
vertical à esquerda da lista, em que cada lembrete pendente é um nó. O fio mostra a
ordem no tempo; o nó mostra o estado (amarrado: pendente; desfeito: concluído).
Concluir um lembrete desata o nó, uma animação curta que responde ao toque. Todo o
resto é quieto: sem cartões repetidos, sem sombras decorativas, sem animação de entrada.

**Paleta** (tokens semânticos no `@theme`; claro, com variante escura):

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `primary` (anil) | `#1E2A78` | `#8FA0FF` | fio, nós, ações principais; é o tom do tecido tingido |
| `background` (linho frio) | `#F4F5F9` | `#0E1230` | fundo da tela |
| `surface` | `#FFFFFF` | `#171C42` | folhas e diálogos |
| `text` / `text-muted` | `#171A2E` / `#5B6078` | `#ECEEF8` / `#A3A8C7` | texto |
| `accent` (açafrão) | `#F2A900` | `#F2A900` | só "vence agora"; texto sobre ele usa `text` escuro |
| `success` / `error` | `#1F7A4D` / `#C62E4A` | ajustar no escuro | confirmações e erros |

Contraste mínimo AA em todos os pares de texto; o açafrão nunca é cor de texto.

**Tipografia** (duas famílias bem diferentes, via `@fontsource`):
Gabarito (600 a 800) para horários e títulos de tela, e Instrument Sans (400 a 600)
para o resto. Horários com numerais tabulares. Escala: 14, 16, 20, 28 e 56 px (o
horário do próximo lembrete). Texto em frase normal, sem caixa alta, sem rótulos
decorativos sobre os títulos, sem setas nos botões.

**Layout:** mobile primeiro, alinhado à esquerda, com a ação principal ao alcance do
polegar. O fio fica a 24 px da borda.

```
┌────────────────────────────┐
│ lembra                  ⚙  │
│                            │
│ Próximo                    │
│ 14:30                      │   56 px, Gabarito 800
│ Ligar para o dentista      │
│ daqui a 42 minutos         │
│                            │
│ Hoje                       │
│  ●  16:00  Buscar encomenda│   ● nó amarrado no fio
│  │                         │
│  ●  19:30  Treino       ↻  │   ↻ repete
│  │                         │
│ Amanhã                     │
│  ○  08:00  Remédio      ↻  │   ○ nó desfeito (concluído)
│                            │
│                    [ + ]   │   Novo lembrete
└────────────────────────────┘
```

**Movimento:** só em resposta a uma ação (desatar o nó, abrir a folha de adiar).
`prefers-reduced-motion` é respeitado.

**Textos** (português do Brasil, verbos simples, sem desculpas):

- Vazio: "Nenhum lembrete por aqui. Toque em + para criar o primeiro."
- Notificação: título do lembrete; corpo "Agora, às 14:30"; ações "Adiar 10 min" e "Concluir".
- Erro: "Não foi possível salvar. Verifique a conexão e tente de novo."
- Instalação no iPhone (é uma sequência, então vai numerada): 1. Toque em Compartilhar.
  2. Toque em Adicionar à Tela de Início. 3. Abra o lembra pelo ícone e ative as
  notificações.
- Concluir pela tela pede confirmação (não dá para desfazer) e, se a repetição continua, diz isso.
  Pela notificação, conclui direto.
- Uma ação mantém o mesmo nome no fluxo: "Concluir" no botão e "Concluído" no aviso.

**Ícone do PWA:** um nó simples em branco sobre anil, desenhado em SVG, com margem de
segurança para ícone adaptável (maskable).

## Deixado para quem for construir

Visual das telas; números exatos dos limites de requisição; política de nova tentativa;
casos de borda de recorrência (fim de mês, horário de verão); esquema detalhado das
tabelas; texto do passo a passo de implantação na VM e do backup cifrado do banco.
