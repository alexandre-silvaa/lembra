# Lembra: API e worker (plano 1 de 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar a API segura (cadastro, sessão, lembretes cifrados, assinaturas de push) e o worker que envia as notificações na hora certa, tudo testado contra Postgres e Redis reais.

**Architecture:** Monorepo npm workspaces; este plano cria `apps/api`. Fastify expõe a API; o Postgres guarda os dados com RLS por usuário e campos sensíveis cifrados (AES-256-GCM, chave de dados por usuário envelopada pela chave-mestra); o Redis aplica o limite de requisições; um worker separado consulta os lembretes vencidos com `FOR UPDATE SKIP LOCKED` e envia Web Push.

**Tech Stack:** Node 22 + TypeScript, Fastify, `pg` + `node-pg-migrate`, ioredis, zod, argon2, luxon, web-push, pino, Vitest, ESLint, npm. Postgres 16 e Redis 7 em Docker.

**Spec:** `docs/superpowers/specs/2026-12-14-lembra-design.md`. Os planos seguintes são: 2) front-end PWA (`apps/web`) e 3) implantação na VM da Oracle (Caddy, Compose de produção, backup, runbook).

## Global Constraints

Do design (valem para todas as tarefas):

- Gerenciador de pacotes **npm**; Node/TS; API em **Fastify**; banco **Postgres 16**; **Redis** para limites; validação com **zod**; push com a biblioteca **`web-push`** e chaves **VAPID**.
- Senhas com **argon2id**. Sessão em cookies **`httpOnly` + `SameSite`**, token de acesso curto, **refresh com rotação**, proteção **CSRF**.
- Limite de requisições **por IP e por usuário**, janela deslizante no Redis, limites **mais rígidos em cadastro e login**; resposta **`429` com `Retry-After`**.
- **Row Level Security** no Postgres; a API define o usuário em cada transação; teste prova que um usuário não lê dados de outro.
- Título e nota do lembrete cifrados com **AES-256-GCM**, chave de dados por usuário **envelopada** por chave-mestra vinda de **variável de ambiente** (nunca no banco nem no repositório).
- `helmet`, **CORS restrito**, log de eventos de segurança **sem dados sensíveis**, varredura de dependências no CI.
- Horários em **UTC** no banco; **fuso por lembrete**. Recorrência: diária, semanal, mensal.
- Disparo por worker separado com **`SELECT ... FOR UPDATE SKIP LOCKED`**, marcando como enviado na mesma transação, **nova tentativa com recuo exponencial**.
- Anti-objetivos: **nenhuma notificação duplicada nem perdida sem registro**; **nenhum vazamento entre usuários**; **segredo, senha, token ou texto de lembrete nunca em log**; falha do Redis ou de serviço externo não derruba o disparo.
- Testes com **Vitest** usando Postgres e Redis reais; lint e typecheck no CI (GitHub Actions).
- Commits em **Conventional Commits, em português**, sem menção ao Claude; antes de cada commit rodar `npm run verify` (lint + typecheck + testes). Nunca ler nem exibir `.env`.

Valores escolhidos por este plano (ajustáveis, não vêm do design): acesso 15 min; refresh 30 dias; senha com no mínimo 10 caracteres; bloqueio após 5 falhas por 15 min; título até 200 e nota até 2000 caracteres; no máximo 6 tentativas de envio, recuo `30 s * 2^tentativa` limitado a 1 h.

**Atenção (Windows):** uma política de Controle de Aplicativo bloqueia binários não assinados (ex.: `esbuild`). Se `npm test` falhar com "bloqueou este arquivo", rodar no container: `npm run test:docker`.

## Review Focus

Entradas e falhas que o design implica e nenhuma tarefa de comportamento principal cobriria; cada uma tem seu teste na tarefa indicada.

1. **E-mail com maiúsculas ou espaços** (`" Ana@X.com"` e `ana@x.com`) vira a mesma conta, e o segundo cadastro é recusado. (Tarefa 4)
2. **Lembrete atrasado:** worker parado por horas envia o lembrete **uma vez** quando voltar, sem pular nem repetir; criar lembrete com horário no passado é recusado com `422`. (Tarefas 8 e 10)
3. **Horário que não existe** (ex.: 02:30 no dia em que o relógio adianta) dispara no próximo instante válido, e dia 31 mensal não pula meses. (Tarefa 7)
4. **Texto grande ou com emoji:** título de 201 caracteres e nota de 2001 dão `422`; emojis contam como caracteres e voltam idênticos após cifrar e decifrar. (Tarefa 8)
5. **Refresh reaproveitado** depois de logout, ou duas vezes, é recusado e derruba a família inteira de tokens; requisição que altera dados sem o cabeçalho CSRF recebe `403`. (Tarefa 5)

---

### Tarefa 1: Monorepo, API mínima e CI

**Files:**
- Create: `package.json` (workspaces `apps/*`), `tsconfig.base.json`, `eslint.config.js`, `.gitignore`, `.env.example`, `docker-compose.dev.yml`, `.github/workflows/ci.yml`
- Create: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`
- Create: `apps/api/src/config.ts`, `apps/api/src/app.ts`, `apps/api/src/server.ts`
- Test: `apps/api/src/config.test.ts`, `apps/api/src/app.test.ts`

**Interfaces:**
- Produces: `loadConfig(env: NodeJS.ProcessEnv): Config` (lança `ZodError` se inválida) com os campos `nodeEnv`, `port`, `databaseUrl`, `workerDatabaseUrl`, `redisUrl`, `masterKey: Buffer` (32 bytes, vem de `MASTER_KEY` em base64), `jwtSecret`, `webOrigin`, `trustProxy: boolean | string`, `vapid: { publicKey; privateKey; subject }`.
- Produces: `buildApp(deps: AppDeps): Promise<FastifyInstance>` com `AppDeps = { config: Config; pool: Pool; redis: Redis }`.
- Produces: scripts raiz `lint`, `typecheck`, `test`, `test:docker`, `verify` (= lint + typecheck + test).

- [ ] **Step 1: Escrever os testes que falham**

```ts
// config.test.ts
it('rejeita MASTER_KEY que não decodifica para 32 bytes', () => {
  expect(() => loadConfig({ ...validEnv, MASTER_KEY: 'curta' })).toThrow();
});
it('rejeita variável obrigatória ausente', () => {
  const { DATABASE_URL, ...rest } = validEnv;
  expect(() => loadConfig(rest)).toThrow();
});
it('decodifica MASTER_KEY em Buffer de 32 bytes', () => {
  expect(loadConfig(validEnv).masterKey).toHaveLength(32);
});
// app.test.ts
it('GET /health responde 200 {status:"ok"}', async () => {
  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'ok' });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api`
Expected: FAIL (módulos `config` e `app` não existem).

- [ ] **Step 3: Implementar**

Criar a estrutura do monorepo, `loadConfig` (validação zod, `MASTER_KEY` base64 → 32 bytes) e `buildApp` com `GET /health`. `docker-compose.dev.yml` sobe `postgres:16` e `redis:7` (portas locais) e um serviço `test` que roda `npm test` na rede do compose. `.env.example` só com nomes e comentários. `.gitignore` bloqueia `.env*` exceto `.env.example`. CI: serviços Postgres e Redis, passos lint, typecheck, test e `npm audit --audit-level=high`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS (lint, typecheck e 4 testes).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: cria monorepo, API mínima, configuração validada e CI"
```

---

### Tarefa 2: Banco, migrações e RLS

**Files:**
- Create: `apps/api/migrations/` (SQL via `node-pg-migrate`), `apps/api/src/db/pool.ts`, `apps/api/src/db/test-db.ts`
- Test: `apps/api/src/db/rls.test.ts`

**Interfaces:**
- Produces: `createPool(url: string): Pool`; `withUser<T>(pool: Pool, userId: string, fn: (c: PoolClient) => Promise<T>): Promise<T>` (abre transação, executa `set_config('app.user_id', userId, true)`); `withTx<T>(pool, fn)`.
- Produces: `setupTestDb(): Promise<{ appPool: Pool; workerPool: Pool; adminPool: Pool; close(): Promise<void> }>` (banco novo por arquivo de teste, migrações aplicadas).
- Produces (esquema): `users(id uuid pk, email citext unique, password_hash, data_key_enc bytea, timezone text, failed_attempts int, locked_until timestamptz, created_at)`; `refresh_tokens(id, user_id, family_id, token_hash unique, expires_at, revoked_at, replaced_by)`; `reminders(id, user_id, series_id, title_enc bytea, note_enc bytea null, due_at timestamptz, timezone text, recurrence jsonb null, status text check in ('pending','sent','done','failed','cancelled'), notify_at timestamptz, attempts int, sent_at timestamptz null, failure_reason text null)`; `push_subscriptions(id, user_id, endpoint unique, p256dh, auth)`; `audit_log(id, user_id null, event, ip, meta jsonb, created_at)`.
- Produces (papéis): `lembra_app` (sem `BYPASSRLS`, sujeito às políticas) e `lembra_worker` (política própria que permite ler e atualizar `reminders`, ler `users` e `push_subscriptions` de todos). `FORCE ROW LEVEL SECURITY` em `reminders`, `push_subscriptions` e `refresh_tokens`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('usuário A não enxerga lembretes do usuário B', async () => {
  await withUser(appPool, userB, (c) => insertReminder(c, userB));
  const rows = await withUser(appPool, userA, (c) => c.query('select * from reminders'));
  expect(rows.rowCount).toBe(0);
});
it('sem usuário definido a consulta não retorna nada', async () => {
  const r = await appPool.query('select * from reminders');
  expect(r.rowCount).toBe(0);
});
it('usuário A não consegue inserir lembrete em nome de B', async () => {
  await expect(withUser(appPool, userA, (c) => insertReminder(c, userB))).rejects.toThrow();
});
it('o worker lê lembretes de todos os usuários', async () => {
  const r = await workerPool.query('select * from reminders');
  expect(r.rowCount).toBe(2);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/db/rls.test.ts`
Expected: FAIL (migrações e `withUser` não existem).

- [ ] **Step 3: Implementar** as migrações do esquema acima, as políticas RLS (`user_id = current_setting('app.user_id', true)::uuid`), os papéis, `createPool`, `withUser`, `withTx` e `setupTestDb`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona esquema do banco com RLS por usuário e papéis app e worker"
```

---

### Tarefa 3: Criptografia de campos

**Files:**
- Create: `apps/api/src/crypto/field.ts`
- Test: `apps/api/src/crypto/field.test.ts`

**Interfaces:**
- Produces: `generateDataKey(): Buffer` (32 bytes); `wrapKey(master: Buffer, dataKey: Buffer): Buffer`; `unwrapKey(master: Buffer, wrapped: Buffer): Buffer`; `encryptField(key: Buffer, plaintext: string): Buffer`; `decryptField(key: Buffer, blob: Buffer): string`. Formato do blob: `versão(1) | iv(12) | tag(16) | texto cifrado`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('cifra e decifra (inclui acentos e emoji)', () => {
  const k = generateDataKey();
  expect(decryptField(k, encryptField(k, 'Café ☕ 😀'))).toBe('Café ☕ 😀');
});
it('o mesmo texto gera blobs diferentes (IV aleatório)', () => {
  const k = generateDataKey();
  expect(encryptField(k, 'a').equals(encryptField(k, 'a'))).toBe(false);
});
it('o blob não contém o texto original', () => {
  const k = generateDataKey();
  expect(encryptField(k, 'segredo-visivel').toString('utf8')).not.toContain('segredo-visivel');
});
it('blob adulterado lança erro', () => {
  const k = generateDataKey(); const b = encryptField(k, 'x'); b[b.length - 1] ^= 1;
  expect(() => decryptField(k, b)).toThrow();
});
it('chave errada lança erro', () => {
  expect(() => decryptField(generateDataKey(), encryptField(generateDataKey(), 'x'))).toThrow();
});
it('wrap/unwrap devolve a mesma chave e falha com outra mestra', () => {
  const m = generateDataKey(); const d = generateDataKey();
  expect(unwrapKey(m, wrapKey(m, d)).equals(d)).toBe(true);
  expect(() => unwrapKey(generateDataKey(), wrapKey(m, d))).toThrow();
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/crypto`
Expected: FAIL.

- [ ] **Step 3: Implementar** com `node:crypto` (`aes-256-gcm`); `wrapKey` e `unwrapKey` usam o mesmo formato de `encryptField` sobre os bytes da chave.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona criptografia de campos AES-256-GCM com chave envelopada"
```

---

### Tarefa 4: Usuários, senha e bloqueio por tentativas

**Files:**
- Create: `apps/api/src/auth/passwords.ts`, `apps/api/src/auth/users.ts`
- Test: `apps/api/src/auth/users.test.ts`

**Interfaces:**
- Consumes: `generateDataKey`, `wrapKey` (Tarefa 3); `setupTestDb` (Tarefa 2).
- Produces: `hashPassword(plain: string): Promise<string>` (argon2id); `verifyPassword(hash: string, plain: string): Promise<boolean>`.
- Produces: `normalizeEmail(email: string): string` (trim + minúsculas).
- Produces: `registerUser(pool: Pool, masterKey: Buffer, input: { email: string; password: string; timezone: string }): Promise<{ id: string }>`; lança `EmailTakenError`, `WeakPasswordError` (menos de 10 caracteres) e `InvalidTimezoneError`.
- Produces: `authenticate(pool: Pool, input: { email: string; password: string }, now: Date): Promise<{ id: string }>`; lança `InvalidCredentialsError` para e-mail desconhecido, senha errada **e** conta bloqueada (mesma mensagem). 5 falhas bloqueiam por 15 min; sucesso zera o contador. Para e-mail desconhecido, executa um hash de mentira para igualar o tempo.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('guarda hash argon2id e uma chave de dados envelopada', async () => {
  const { id } = await registerUser(pool, master, valid);
  const row = (await pool.query('select password_hash, data_key_enc from users where id=$1', [id])).rows[0];
  expect(row.password_hash).toMatch(/^\$argon2id\$/);
  expect(unwrapKey(master, row.data_key_enc)).toHaveLength(32);
});
it('" Ana@X.com" e "ana@x.com" são a mesma conta', async () => {
  await registerUser(pool, master, { ...valid, email: ' Ana@X.com' });
  await expect(registerUser(pool, master, { ...valid, email: 'ana@x.com' })).rejects.toBeInstanceOf(EmailTakenError);
});
it('recusa senha com 9 caracteres e fuso inexistente', async () => {
  await expect(registerUser(pool, master, { ...valid, password: '123456789' })).rejects.toBeInstanceOf(WeakPasswordError);
  await expect(registerUser(pool, master, { ...valid, timezone: 'Marte/Olimpo' })).rejects.toBeInstanceOf(InvalidTimezoneError);
});
it('e-mail desconhecido e senha errada dão o mesmo erro', async () => {
  const a = await authenticate(pool, { email: 'x@x.com', password: 'qualquer-coisa-1' }, now).catch((e) => e);
  const b = await authenticate(pool, { email: valid.email, password: 'errada-errada-1' }, now).catch((e) => e);
  expect(a).toBeInstanceOf(InvalidCredentialsError); expect(b.message).toBe(a.message);
});
it('5 falhas bloqueiam; mesmo a senha certa é recusada até passar 15 min', async () => {
  for (let i = 0; i < 5; i++) await authenticate(pool, bad, now).catch(() => {});
  await expect(authenticate(pool, good, now)).rejects.toBeInstanceOf(InvalidCredentialsError);
  await expect(authenticate(pool, good, plusMinutes(now, 16))).resolves.toHaveProperty('id');
});
it('sucesso zera o contador de falhas', async () => { /* 4 falhas, 1 sucesso, 4 falhas: sem bloqueio */ });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/auth/users.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** os módulos acima; a validação de fuso usa `Intl.supportedValuesOf('timeZone')` ou luxon.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona cadastro e autenticação com argon2id e bloqueio por tentativas"
```

---

### Tarefa 5: Sessão, CSRF e rotas de autenticação

**Files:**
- Create: `apps/api/src/auth/sessions.ts`, `apps/api/src/auth/plugin.ts`, `apps/api/src/auth/routes.ts`
- Modify: `apps/api/src/app.ts` (registra o plugin e as rotas)
- Test: `apps/api/src/auth/sessions.test.ts`, `apps/api/src/auth/routes.test.ts`

**Interfaces:**
- Consumes: `registerUser`, `authenticate` (Tarefa 4); `createPool`, `setupTestDb` (Tarefa 2).
- Produces: `issueSession(pool: Pool, cfg: Config, userId: string, now: Date): Promise<{ access: string; refresh: string; csrf: string }>`; `rotateRefresh(pool: Pool, cfg: Config, refreshToken: string, now: Date): Promise<{ userId: string; tokens: { access: string; refresh: string; csrf: string } }>` (lança `InvalidRefreshError`; reaproveitar um refresh já trocado **revoga a família inteira**); `revokeFamilyByToken(pool, refreshToken): Promise<void>`. O refresh é aleatório, de 256 bits, guardado só como hash SHA-256.
- Produces: decorator `app.requireAuth` (preHandler que valida o cookie `access` e define `request.userId: string`) e o hook CSRF: métodos `POST`, `PUT`, `PATCH` e `DELETE` autenticados exigem o cabeçalho `x-csrf-token` igual ao cookie `csrf` (senão `403`).
- Produces (rotas): `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /me` (`{ id, email, timezone }`). Cookies: `access` e `refresh` com `httpOnly`, `Secure` fora de testes, `SameSite=Strict`; `csrf` legível pelo JS. Erro de credencial: `401 { message: "E-mail ou senha incorretos." }`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
// sessions.test.ts
it('refresh válido troca por um novo e invalida o anterior', async () => { /* rotateRefresh OK; o antigo, ao reutilizar, lança */ });
it('reaproveitar um refresh já trocado revoga toda a família', async () => {
  const s1 = await issueSession(pool, cfg, uid, now);
  const s2 = await rotateRefresh(pool, cfg, s1.refresh, now);
  await expect(rotateRefresh(pool, cfg, s1.refresh, now)).rejects.toBeInstanceOf(InvalidRefreshError);
  await expect(rotateRefresh(pool, cfg, s2.tokens.refresh, now)).rejects.toBeInstanceOf(InvalidRefreshError);
});
it('refresh expirado (31 dias) é recusado', async () => { /* ... */ });
it('o banco guarda só o hash do refresh', async () => { /* token em claro não aparece em refresh_tokens */ });
// routes.test.ts
it('login define cookies httpOnly e devolve 200', async () => {
  const res = await login(app);
  expect(res.cookies.find((c) => c.name === 'access')).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  expect(res.cookies.find((c) => c.name === 'csrf')?.httpOnly).toBeFalsy();
});
it('POST autenticado sem x-csrf-token recebe 403', async () => { /* logout sem o cabeçalho */ });
it('GET /me sem cookie recebe 401', async () => { /* ... */ });
it('depois do logout o refresh antigo recebe 401', async () => { /* ... */ });
it('login com senha errada e com e-mail inexistente dão a mesma resposta 401', async () => { /* ... */ });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/auth`
Expected: FAIL.

- [ ] **Step 3: Implementar** com `@fastify/cookie` e `@fastify/jwt` (HS256, `jwtSecret`, acesso por 15 min, refresh por 30 dias). A rotação marca o refresh antigo com `revoked_at` e `replaced_by`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona sessão por cookies, rotação de refresh e proteção CSRF"
```

---

### Tarefa 6: Limite de requisições

**Files:**
- Create: `apps/api/src/security/rate-limit.ts`, `apps/api/src/security/rate-limit-plugin.ts`
- Modify: `apps/api/src/app.ts`, `apps/api/src/auth/routes.ts` (limites por rota)
- Test: `apps/api/src/security/rate-limit.test.ts`, `apps/api/src/security/rate-limit-plugin.test.ts`

**Interfaces:**
- Produces: `createSlidingWindowLimiter(redis: Redis): { consume(key: string, limit: number, windowMs: number, now?: number): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> }` (janela deslizante em script Lua atômico).
- Produces: plugin que lê `config: { rateLimit: { limit: number; windowMs: number; by: 'ip' | 'user' | 'ip+email'; failClosed?: boolean } }` por rota e responde `429` com `Retry-After` e `{ message: "Muitas tentativas. Tente de novo em N segundos." }`.
- Limites padrão: global 120/min por IP; autenticadas 60/min por usuário; `POST /auth/login` 5/min por IP e 10/hora por e-mail; `POST /auth/register` 3/hora por IP; `POST /auth/refresh` 30/min por IP. Em `/auth/*` o Redis fora do ar responde `503` (falha fechada); nas demais rotas o limite é ignorado e o erro é registrado (falha aberta).
- `trustProxy` vem de `Config`: só confia em `X-Forwarded-For` quando configurado.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('permite até o limite e bloqueia a próxima chamada com retryAfterSec > 0', async () => {
  for (let i = 0; i < 3; i++) expect((await lim.consume('k', 3, 60_000)).allowed).toBe(true);
  const r = await lim.consume('k', 3, 60_000);
  expect(r.allowed).toBe(false); expect(r.retryAfterSec).toBeGreaterThan(0);
});
it('a janela desliza: após o tempo a chave volta a permitir', async () => { /* usa o parâmetro now */ });
it('chaves diferentes não interferem entre si', async () => { /* ... */ });
it('login: a 6ª tentativa no mesmo minuto recebe 429 com Retry-After', async () => { /* ... */ });
it('cabeçalho X-Forwarded-For falso não burla o limite quando trustProxy está desligado', async () => { /* ... */ });
it('Redis fora do ar: /auth/login recebe 503; /health continua 200', async () => { /* redis.disconnect() */ });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/security/rate-limit`
Expected: FAIL.

- [ ] **Step 3: Implementar** com `ioredis` e `defineCommand` para o script Lua (sorted set por chave, remoção dos itens fora da janela, `PEXPIRE`).

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona limite de requisições por IP e usuário com janela deslizante no Redis"
```

---

### Tarefa 7: Recorrência e fuso horário

**Files:**
- Create: `apps/api/src/reminders/recurrence.ts`
- Test: `apps/api/src/reminders/recurrence.test.ts`

**Interfaces:**
- Produces: `type Recurrence = { freq: 'daily' | 'weekly' | 'monthly'; anchorDay?: number }`; `recurrenceSchema` (zod); `nextOccurrence(previousDue: Date, timezone: string, recurrence: Recurrence): Date` (função pura, usa luxon; mantém o horário local; no mensal usa `anchorDay` limitado ao último dia do mês).

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('diária: mantém o horário local depois do horário de verão', () => {
  // 08:00 em America/New_York no dia 08/03/2026 (antes de adiantar) -> 09/03 08:00 local
  expect(nextOccurrence(utc('2026-03-08T13:00:00Z'), 'America/New_York', { freq: 'daily' }).toISOString()).toBe('2026-03-09T12:00:00.000Z');
});
it('horário inexistente (02:30 no dia em que adianta) vai para o próximo instante válido', () => {
  expect(nextOccurrence(utc('2026-03-07T07:30:00Z'), 'America/New_York', { freq: 'daily' }).toISOString()).toBe('2026-03-08T07:30:00.000Z');
});
it('semanal: soma 7 dias locais', () => { /* ... */ });
it('mensal dia 31: jan 31 -> fev 28 -> mar 31 (usa anchorDay)', () => { /* ... */ });
it('mensal dia 29 em ano bissexto e não bissexto', () => { /* ... */ });
it('rejeita frequência desconhecida no schema', () => { expect(recurrenceSchema.safeParse({ freq: 'hourly' }).success).toBe(false); });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/reminders/recurrence.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** `nextOccurrence` convertendo para o fuso com luxon, somando na hora local e voltando para UTC; o resultado nunca pode ser igual ou anterior a `previousDue`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona cálculo de recorrência com fuso horário e horário de verão"
```

---

### Tarefa 8: Lembretes (CRUD cifrado e isolado)

**Files:**
- Create: `apps/api/src/reminders/repository.ts`, `apps/api/src/reminders/routes.ts`, `apps/api/src/reminders/schemas.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/reminders/routes.test.ts`

**Interfaces:**
- Consumes: `withUser` (T2), `encryptField`, `decryptField`, `unwrapKey` (T3), `requireAuth` e CSRF (T5), `Recurrence`, `nextOccurrence` (T7).
- Produces: `type ReminderDto = { id: string; title: string; note: string | null; dueAt: string; timezone: string; recurrence: Recurrence | null; status: 'pending' | 'sent' | 'done' | 'failed' | 'cancelled' }` (`dueAt` em ISO UTC).
- Produces (rotas, todas autenticadas): `POST /reminders` (`{ title, note?, dueAt, timezone, recurrence? }`), `GET /reminders?status=pending|history&cursor=&limit=` (histórico paginado por cursor), `GET /reminders/:id`, `PATCH /reminders/:id`, `DELETE /reminders/:id`, `POST /reminders/:id/complete`, `POST /reminders/:id/snooze` (`{ minutes: 1..1440 }`, volta a `pending` com `notify_at = agora + minutos`).
- Regras: `title` 1 a 200 e `note` até 2000 caracteres (contados por caractere, não por byte); `dueAt` mais de 1 minuto no passado dá `422 { message: "Escolha um horário que ainda não passou." }`; `timezone` válido; recurso de outro usuário dá `404`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('cria e lista um lembrete; título e nota voltam idênticos (com emoji)', async () => { /* ... */ });
it('no banco o título e a nota estão cifrados', async () => {
  const raw = await adminPool.query('select title_enc, note_enc from reminders');
  expect(raw.rows[0].title_enc.toString('utf8')).not.toContain('Dentista');
});
it('usuário B recebe 404 ao ler, alterar, concluir, adiar ou apagar o lembrete de A', async () => { /* 5 chamadas */ });
it('título com 201 caracteres e nota com 2001 dão 422; 200 e 2000 passam', async () => { /* ... */ });
it('dueAt no passado dá 422 com a mensagem em português', async () => { /* ... */ });
it('POST /reminders sem CSRF dá 403 e sem sessão dá 401', async () => { /* ... */ });
it('snooze de 10 minutos define notify_at ≈ agora + 10 min e status pending', async () => { /* ... */ });
it('histórico devolve os concluídos por cursor, 20 por página', async () => { /* 25 itens: 20 + 5 */ });
it('o log de requisição não contém o título nem a nota', async () => { /* captura do pino */ });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/reminders/routes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**: o repositório abre `withUser`, obtém a chave de dados do usuário (`users.data_key_enc` + `unwrapKey`) e cifra e decifra `title` e `note`. Validação com zod. `notify_at = due_at` na criação.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona lembretes com campos cifrados e isolamento por usuário"
```

---

### Tarefa 9: Assinaturas de push

**Files:**
- Create: `apps/api/src/push/routes.ts`, `apps/api/src/push/sender.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/push/routes.test.ts`, `apps/api/src/push/sender.test.ts`

**Interfaces:**
- Produces: `type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } }`; `type PushPayload = { reminderId: string; title: string; body: string; actions: { action: 'snooze' | 'complete'; title: string }[] }`.
- Produces: `interface PushSender { send(sub: { endpoint: string; p256dh: string; auth: string }, payload: PushPayload): Promise<'ok' | 'gone' | 'retry'> }`; `createWebPushSender(vapid: Config['vapid']): PushSender` (`web-push`: status 404 e 410 viram `'gone'`; 429, 5xx e erro de rede viram `'retry'`).
- Produces (rotas autenticadas): `GET /push/vapid-public-key` (`{ publicKey }`), `POST /push/subscriptions` (idempotente por `endpoint`), `DELETE /push/subscriptions` (`{ endpoint }`). O `endpoint` precisa ser `https://`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('registrar a mesma assinatura duas vezes mantém uma só linha', async () => { /* ... */ });
it('recusa endpoint http:// com 422', async () => { /* ... */ });
it('usuário A não remove a assinatura de B (404)', async () => { /* ... */ });
it('GET /push/vapid-public-key devolve a chave pública, nunca a privada', async () => { /* ... */ });
it('sender: 410 vira gone, 503 vira retry, 201 vira ok (web-push simulado)', async () => { /* ... */ });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/push`
Expected: FAIL.

- [ ] **Step 3: Implementar** as rotas com `withUser` e o `createWebPushSender`, injetando `web-push` para poder simulá-lo no teste.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona assinaturas de push e o envio por Web Push"
```

---

### Tarefa 10: Worker de disparo

**Files:**
- Create: `apps/api/src/worker/process-due.ts`, `apps/api/src/worker/loop.ts`, `apps/api/src/worker.ts`
- Test: `apps/api/src/worker/process-due.test.ts`

**Interfaces:**
- Consumes: papel `lembra_worker` (T2), `unwrapKey`, `decryptField` (T3), `nextOccurrence` (T7), `PushSender` (T9).
- Produces: `processDueReminders(deps: { pool: Pool; masterKey: Buffer; sender: PushSender; now: () => Date; batchSize?: number; maxAttempts?: number }): Promise<{ sent: number; retried: number; failed: number }>`. Em uma transação: seleciona `pending` com `notify_at <= now` e `attempts < maxAttempts` com `FOR UPDATE SKIP LOCKED`; decifra o título; envia a todas as assinaturas do usuário; se ao menos uma der `'ok'` → `status='sent'`, `sent_at=now` e, se for recorrente, insere a próxima ocorrência (mesmo `series_id`) na mesma transação; só `'retry'` → `attempts+1` e `notify_at = now + min(30s * 2^attempts, 1h)`; ao passar de `maxAttempts` → `status='failed'` e `failure_reason='delivery_failed'`; `'gone'` apaga a assinatura; usuário sem assinaturas → `status='failed'`, `failure_reason='no_subscription'`.
- Produces: `startWorker(deps, opts: { intervalMs: number; signal: AbortSignal }): Promise<void>` (laço a cada 5 s, encerra com o sinal) e o ponto de entrada `src/worker.ts`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('envia um lembrete vencido uma vez e marca como sent', async () => { /* sender falso conta chamadas */ });
it('dois processadores simultâneos enviam exatamente uma vez', async () => {
  await Promise.all([processDueReminders(deps), processDueReminders(deps)]);
  expect(sender.calls).toHaveLength(1);
});
it('lembrete atrasado em 2 horas é enviado uma vez, sem pular', async () => { /* ... */ });
it('lembrete ainda não vencido não é enviado', async () => { /* ... */ });
it('retry: attempts sobe e notify_at recua 30 s, depois 60 s', async () => { /* ... */ });
it('após 6 falhas vira failed com failure_reason delivery_failed', async () => { /* ... */ });
it('gone apaga a assinatura e, sem outras, marca no_subscription', async () => { /* ... */ });
it('recorrente cria a próxima ocorrência na mesma transação (sem duplicar se reprocessado)', async () => { /* ... */ });
it('se o sender lança exceção, o lembrete não fica preso e não é duplicado', async () => { /* ... */ });
it('o título decifrado vai no payload e não aparece em nenhum log', async () => { /* ... */ });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/worker`
Expected: FAIL.

- [ ] **Step 3: Implementar** `processDueReminders` com `pg` (transação por lembrete para que uma falha não desfaça os demais) e o laço com `AbortSignal`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona worker que dispara lembretes sem duplicar e com nova tentativa"
```

---

### Tarefa 11: Cabeçalhos, CORS, erros e log seguro

**Files:**
- Create: `apps/api/src/security/hardening.ts`, `apps/api/src/security/audit.ts`
- Modify: `apps/api/src/app.ts`, `apps/api/src/auth/routes.ts` (eventos de auditoria)
- Test: `apps/api/src/security/hardening.test.ts`, `apps/api/src/security/audit.test.ts`

**Interfaces:**
- Produces: `recordAudit(pool: Pool, e: { event: AuditEvent; userId?: string; ip?: string; meta?: Record<string, string | number | boolean> }): Promise<void>`; `type AuditEvent = 'register' | 'login_success' | 'login_failure' | 'account_locked' | 'logout' | 'refresh_reuse_detected' | 'rate_limited'`.
- Produces: `registerHardening(app, config)`: `@fastify/helmet`, CORS só para `config.webOrigin` com credenciais, limite de corpo de 100 KB, manipulador de erros que devolve `{ message }` genérico em `500` e `{ message, issues }` em `422`, e redação do pino para `req.headers.cookie`, `req.headers.authorization` e os campos `password`, `title`, `note`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
it('respostas trazem os cabeçalhos do helmet', async () => { /* x-content-type-options etc. */ });
it('origem diferente de webOrigin não recebe cabeçalhos CORS', async () => { /* ... */ });
it('corpo acima de 100 KB dá 413', async () => { /* ... */ });
it('erro interno devolve mensagem genérica, sem stack', async () => { /* rota que lança */ });
it('login, cadastro e falhas geram linhas de auditoria sem senha nem e-mail em claro no meta', async () => { /* ... */ });
it('nenhum log capturado durante cadastro, login e criação de lembrete contém a senha, o cookie ou o título', async () => { /* ... */ });
it('reuso de refresh e bloqueio de conta geram refresh_reuse_detected e account_locked', async () => { /* ... */ });
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/security/hardening.test.ts src/security/audit.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar** e ligar `recordAudit` nos pontos de login, cadastro, logout, bloqueio, reuso de refresh e `429`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npm run verify`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona cabeçalhos de segurança, CORS restrito, auditoria e log sem dados sensíveis"
```

---

### Tarefa 12: Fluxo completo, imagem e documentação

**Files:**
- Create: `apps/api/src/e2e/flow.test.ts`, `apps/api/Dockerfile`, `apps/api/README.md`
- Modify: `apps/api/src/server.ts` (liga banco, Redis, rotas e encerramento limpo), `README.md` (raiz)

**Interfaces:**
- Consumes: tudo das tarefas 1 a 11.
- Produces: imagem do `apps/api` (multi-stage, usuário sem root) com dois comandos: `node dist/server.js` e `node dist/worker.js`; README com como rodar, variáveis (`.env.example`), rotas e as decisões de segurança.

- [ ] **Step 1: Escrever o teste que falha**

```ts
it('cadastro → login → criar lembrete → worker envia → histórico → isolamento', async () => {
  // registra A e B; A faz login e cria um lembrete vencido; processDueReminders com sender falso;
  // o sender recebe o título decifrado de A; GET /reminders?status=history de A lista o lembrete;
  // B não vê nada; sem cookie tudo dá 401.
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npm test -w apps/api -- src/e2e`
Expected: FAIL.

- [ ] **Step 3: Implementar** o `server.ts` final (encerra `app`, `pool` e `redis` em `SIGTERM`), o `Dockerfile` e os READMEs.

- [ ] **Step 4: Rodar tudo e construir a imagem**

Run: `npm run verify && docker build -t lembra-api -f apps/api/Dockerfile .`
Expected: PASS e imagem construída.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: adiciona teste de fluxo completo, imagem Docker e documentação da API"
```
