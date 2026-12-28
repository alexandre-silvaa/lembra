# API e worker do Lembra

Fastify + Postgres 16 + Redis 7, em TypeScript. O pacote tem dois processos que compartilham o código:

- **API** (`src/server.ts`): cadastro, sessão, lembretes e assinaturas de push.
- **Worker** (`src/worker.ts`): a cada 5 segundos envia os lembretes vencidos por Web Push.

## Rodando localmente

```bash
npm ci
docker compose -f docker-compose.dev.yml up -d postgres redis
```

### 1. Variáveis de ambiente

Defina no ambiente (ou num `.env` que **não** vai para o Git; o `.gitignore` já o exclui):

| Variável | Para quê | Como gerar |
|---|---|---|
| `DATABASE_URL` | conexão da API, com o papel `lembra_app` | `postgres://lembra_app:<senha>@localhost:5432/lembra` |
| `WORKER_DATABASE_URL` | conexão do worker, com o papel `lembra_worker` | `postgres://lembra_worker:<senha>@localhost:5432/lembra` |
| `REDIS_URL` | limite de requisições | `redis://localhost:6379` |
| `MASTER_KEY` | chave-mestra que protege a chave de dados de cada usuário (base64 de 32 bytes) | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `JWT_SECRET` | assinatura do token de acesso (32 caracteres ou mais) | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `WEB_ORIGIN` | origem do front-end, a única liberada no CORS | `https://lembra.exemplo.com` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | chaves do Web Push | `npx web-push generate-vapid-keys` |
| `VAPID_SUBJECT` | contato enviado aos serviços de push | `mailto:contato@exemplo.com` |
| `PORT` | porta da API (padrão 3000) | |
| `TRUST_PROXY` | veja a nota abaixo (padrão: desligado) | |
| `NODE_ENV` | `development`, `test` ou `production` (cookies `Secure` fora de teste) | |

Cada processo só exige o que usa. **A API não precisa, e em produção não deve receber,** `WORKER_DATABASE_URL`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`. O worker não precisa de `DATABASE_URL`, `REDIS_URL`, `WEB_ORIGIN`, `PORT` e `TRUST_PROXY`.

Só para preparar o banco (comando do passo 2):

| Variável | Para quê |
|---|---|
| `MIGRATION_DATABASE_URL` | conexão de um usuário **administrador** (ex.: o `postgres` do contêiner) |
| `APP_DB_PASSWORD`, `WORKER_DB_PASSWORD` | senhas dos papéis `lembra_app` e `lembra_worker` (16 caracteres ou mais) |

> **`TRUST_PROXY`:** atrás de um proxy (o Caddy, na VM), informe o IP ou a rede dele (ou `true`, se só o proxy alcança a API). Com a API exposta direto, deixe desligado: senão qualquer cliente forja `X-Forwarded-For` e burla o limite por IP.

> **`MASTER_KEY` perdida = textos de lembretes irrecuperáveis.** Guarde uma cópia fora do servidor. Não há rotação de chave-mestra nesta versão.

### 2. Preparar o banco

Cria o banco `lembra` (uma vez), aplica as migrações e dá login aos dois papéis:

```bash
docker compose -f docker-compose.dev.yml exec postgres createdb -U postgres lembra
MIGRATION_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lembra \
APP_DB_PASSWORD=... WORKER_DB_PASSWORD=... \
npm run db:provision -w apps/api
```

É idempotente: pode rodar de novo a cada atualização. O usuário administrador precisa ignorar a RLS (superusuário ou `BYPASSRLS`, como o `postgres` da imagem oficial), porque a função `claim_push_subscription` é `SECURITY DEFINER`.

### 3. Subir

```bash
npm run dev -w apps/api      # API em http://localhost:3000
npm run worker -w apps/api   # worker, em outro terminal
```

## Testes

```bash
npm run verify        # lint + typecheck + testes
npm run test:docker   # os testes dentro de um contêiner
```

Os testes usam Postgres e Redis reais (`TEST_DATABASE_ADMIN_URL` e `TEST_REDIS_URL`, com padrões para o Compose de desenvolvimento). Cada arquivo cria o próprio banco e apaga no fim. No Windows com Controle de Aplicativo ativo, que bloqueia binários não assinados, use `npm run test:docker`.

## Imagem Docker

Uma imagem para os dois processos (usuário sem root, sem ferramentas de build):

```bash
npm run docker:build                                   # na raiz do repositório
docker run --env-file <arquivo-fora-do-git> -p 3000:3000 lembra-api                              # API
docker run --env-file <arquivo-fora-do-git> lembra-api node dist/worker.js                       # worker
docker run --env-file <arquivo-fora-do-git> lembra-api node dist/db/provision-cli.js             # preparar o banco
```

A API e o worker encerram com limpeza ao receber `SIGTERM`.

## Rotas

Tudo em JSON. Rotas "com sessão" exigem o cookie `access`; as que alteram dados exigem também o cabeçalho `x-csrf-token` igual ao cookie `csrf`.

| Método e rota | Sessão | O que faz |
|---|---|---|
| `GET /health` | não | `{ "status": "ok" }` |
| `POST /auth/register` | não | cria a conta e abre a sessão (`201`) |
| `POST /auth/login` | não | abre a sessão |
| `POST /auth/refresh` | só CSRF | renova a sessão (rotação do refresh) |
| `POST /auth/logout` | só CSRF | encerra a sessão e apaga os cookies (`204`). Corpo opcional `{ endpoint }`: desassocia esse aparelho de push do usuário que sai (aparelho compartilhado) |
| `GET /me` | sim | `{ id, email, timezone }` |
| `POST /reminders` | sim | cria `{ title, note?, dueAt, timezone, recurrence? }` (ver "Repetição") |
| `GET /reminders?status=pending\|history&cursor=&limit=` | sim | lista paginada: `pending` traz `pending` e `sent`; `history` traz `done`, `failed` e `cancelled` |
| `GET /reminders/:id` · `PATCH` · `DELETE` | sim | lê, altera (mudar `dueAt` reagenda) e apaga. A recorrência é da série: mudá-la numa ocorrência vale para a próxima pendente (título e nota também), e `recurrence: null` encerra a série. Apagar um aviso ativo que se repete também encerra a série |
| `POST /reminders/:id/complete` | sim | conclui (uma série recorrente continua) |
| `POST /reminders/:id/snooze` | sim | `{ minutes: 1..1440 }`: volta a `pending` mais tarde |
| `GET /push/vapid-public-key` | sim | `{ publicKey }` |
| `POST /push/subscriptions` · `DELETE` | sim | registra e remove um aparelho (máximo de 10 por usuário) |

### Repetição

`recurrence` é `null` (não repete) ou uma destas formas:

```jsonc
{ "freq": "daily" } // ou "weekly", "monthly"
// a cada 6 horas, por 7 dias (28 avisos), só entre 8:00 e 22:00
{ "freq": "interval", "everyMinutes": 360, "window": { "start": "08:00", "end": "22:00" }, "end": { "type": "days", "days": 7 } }
```

- `everyMinutes`: 15 a 1440. `window` é opcional, no fuso do lembrete, e não atravessa a meia-noite; a contagem recomeça todo dia no início da faixa.
- `end` vale para todas as formas: `{ type: 'days', days: 1..365 }`, `{ type: 'date', date: 'YYYY-MM-DD' }` (o dia inteiro conta, até 366 dias depois) ou `null` (nunca). No `PATCH`, omitir `end` mantém o término atual.
- A resposta traz o término resolvido em `recurrence.until` (instante exclusivo).
- No intervalo, enviar um aviso marca o anterior não concluído como `cancelled`.

Erros: `401` sem sessão válida, `403` sem CSRF, `404` para recurso inexistente **ou de outro usuário**, `422 { message, issues: [{ path, code }] }` para dados inválidos (sem repetir o valor enviado), `429` com `Retry-After`, `503` se o Redis cair numa rota de `/auth`.

Limites principais: título até 200 e nota até 2000 caracteres (um emoji vale um); `dueAt` até 1 minuto no passado; corpo até 100 KB; senha de 10 a 256 caracteres, com maiúscula, minúscula, número e caractere especial (só no cadastro).

## Segurança

- **Senhas:** argon2id. A resposta de login é idêntica para e-mail inexistente, senha errada e conta bloqueada, e o tempo é igualado com um hash descartável. Cinco falhas bloqueiam a conta por 15 minutos.
- **Sessão:** token de acesso de 15 minutos e refresh de 30 dias, ambos em cookies `httpOnly` + `SameSite=Strict` (+ `Secure` fora de teste). O refresh é aleatório, de 256 bits, e só o hash SHA-256 fica no banco. A cada uso ele é trocado; reaproveitar um token já trocado indica roubo e derruba a família inteira. Exceção: a mesma troca repetida em até 20 segundos, com o sucessor ainda sem uso (duas abas ao mesmo tempo, resposta perdida na rede), recebe outro refresh na mesma família em vez de derrubar a sessão.
- **CSRF:** cabeçalho `x-csrf-token` igual ao cookie `csrf` em toda requisição que altera dados. A API só aceita `application/json`.
- **Limite de requisições** (janela deslizante no Redis, 429 com `Retry-After`): 120/min por IP em tudo; 60/min por usuário autenticado; login 5/min por IP e 10/hora por e-mail; cadastro 3/hora por IP; refresh 30/min por IP. Em `/auth/*`, se o Redis cair a resposta é `503` (falha fechada); nas demais rotas o limite é ignorado e o erro é registrado.
- **Isolamento:** Row Level Security no Postgres para lembretes e assinaturas. A API é o papel `lembra_app` e define o usuário em cada transação; o worker é o papel `lembra_worker`, com privilégios mínimos (não apaga lembretes). Os testes provam que um usuário não lê nem altera dados de outro.
- **Criptografia:** título e nota com AES-256-GCM. Cada usuário tem uma chave de dados própria, guardada envelopada pela `MASTER_KEY`, que só existe no ambiente. Não é ponta a ponta: o servidor decifra para enviar o push. Um vazamento só do banco não expõe os textos.
- **Push:** o endereço da assinatura precisa ser `https` e de um serviço de push conhecido (FCM, Mozilla, Apple, Windows). Sem isso o worker faria POST em qualquer URL que um usuário informasse (SSRF). Para liberar outro serviço, edite `ALLOWED_PUSH_HOSTS` em `src/push/routes.ts`.
- **Navegador compartilhado:** assinar com um endereço que já era de outro usuário transfere a assinatura para quem assinou agora (função `claim_push_subscription`); senão os lembretes do primeiro chegariam ao segundo.
- **HTTP:** `helmet`, CORS só para `WEB_ORIGIN` (com credenciais), corpo limitado a 100 KB, erros `500` genéricos sem stack.
- **Logs e auditoria:** o pino redige `cookie`, `authorization`, senha, título e nota; o worker só registra ids e contagens. A tabela `audit_log` recebe cadastro, login (sucesso e falha), bloqueio de conta, logout, reuso de refresh e `429`, sem senha, e-mail ou token. A API só consegue gravar nela, nunca ler.
- **Dependências:** `npm audit --audit-level=high` no CI.

## Worker

Em cada ciclo, um lembrete por vez, cada um na própria transação: seleciona um `pending` vencido com `FOR UPDATE SKIP LOCKED`, decifra o título, envia a todos os aparelhos do usuário e grava o resultado antes do `COMMIT`. Dois workers nunca pegam o mesmo lembrete.

- Pelo menos um aparelho recebeu: `sent`. Se for recorrente, a próxima ocorrência já é criada.
- Falha temporária (429, 5xx, rede): nova tentativa com recuo de `30 s × 2^tentativa`, no máximo 1 hora; na 6ª falha vira `failed` (`delivery_failed`).
- Aparelho que não existe mais (404/410): a assinatura é apagada; sem nenhuma restante, `failed` (`no_subscription`).
- Um lembrete ilegível (`decrypt_failed`) ou com agenda inválida (`invalid_schedule`) vira `failed` e não trava a fila.
- Worker parado por horas: ao voltar, envia o lembrete atrasado **uma vez**; a próxima ocorrência de uma série é sempre a primeira depois de agora.

Se o banco recusar o resultado depois de um envio bem-sucedido, a falha é contada (com o mesmo recuo) e, esgotadas as tentativas, o lembrete vira `failed` com `post_send_error`; ele não é reenviado a cada ciclo.

Limites conhecidos:

- O envio acontece dentro da transação. Se o processo cair entre o envio e o `COMMIT`, o lembrete pode ser enviado de novo (nunca se perde).
- O bloqueio da conta (5 falhas, 15 minutos) e o limite de 10 logins por hora por e-mail podem ser disparados por qualquer pessoa que conheça o e-mail: é o custo de proteger contra adivinhação de senha sem verificação de e-mail.
- O token de acesso continua válido por até 15 minutos depois do logout ou da detecção de reuso.
- As ações "Adiar" e "Concluir" da notificação exigem cookie e CSRF, que o service worker não tem com o app fechado. O plano 2 precisa de um token de ação assinado de uso único; hoje elas só funcionam com o app aberto.

## Ações da notificação (`POST /actions`)

Os botões "Adiar 10 min" e "Concluir" da notificação rodam no service worker, que com o app fechado não tem cookie nem token CSRF. Por isso cada push leva um `actionToken` e a rota `POST /actions` (corpo `{ token, action: 'snooze' | 'complete' }`) dispensa cookie e CSRF.

- O token é um JWT HS256 de **24 h**, assinado com uma chave derivada do `JWT_SECRET` (`HMAC-SHA256(JWT_SECRET, 'lembra-action-v1')`). Um token de acesso não vale aqui, nem o contrário.
- Autoriza **só** adiar (10 minutos) e concluir, **só** naquele lembrete.
- Não é de uso único: `complete` repetido continua `200` (idempotente) e `snooze` repetido apenas adia de novo.
- Respostas: `200` com o lembrete; `401` (token inválido, adulterado ou vencido); `404` lembrete inexistente; `409` ao adiar um concluído; `422` ação inválida. Limite de 30 por minuto por IP.
- O token viaja dentro do push, que é cifrado até o navegador, e não aparece em log.
- `ReminderDto` ganhou `notifyAt` (quando o aviso dispara; muda ao adiar).
