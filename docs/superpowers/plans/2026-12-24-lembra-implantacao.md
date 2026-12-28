# Lembra: implantação na VM (plano 4 de 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Colocar o lembra no ar com HTTPS, com backup cifrado fora da máquina, publicação e retorno de versão por um comando, e notificação testada em iPhone e Android.

**Architecture:** O GitHub Actions constrói duas imagens arm64 (`lembra-api` e `lembra-web`) e as publica no GHCR com a tag do commit; a VM só baixa imagens prontas. Na VM, um Caddy de borda, separado do lembra, cuida das portas 80 e 443 e do certificado e repassa cada domínio para o app certo. O lembra roda em um Compose próprio, com Postgres e Redis em rede sem saída para a internet.

**Tech Stack:** Docker Compose, Caddy 2, GitHub Actions + GHCR, Bash, `age` (cifra do backup), OCI Object Storage. Testes de implantação em `node:test`. Nenhuma dependência npm nova.

**Spec:** `docs/superpowers/specs/2026-12-14-lembra-design.md` (seções Restrições, Decisões e "Deixado para quem for construir")

## Decisões deste plano

| Decisão | Porquê |
|---|---|
| Caddy de borda fora do Compose do lembra | a VM vai receber outros apps; um app novo é um arquivo a mais, sem mexer no lembra |
| Imagens prontas do GHCR, e não build na VM | não gasta a máquina pequena, e voltar de versão é trocar a tag |
| O CI não tem acesso à VM; o dono roda o comando de publicar | uma conta do GitHub invadida não vira acesso ao servidor |
| Repositório público | é portfólio, e o runner arm64 é gratuito e ilimitado só em repositório público |
| Backup cifrado com chave pública; a privada nunca vai para a VM | quem invadir a VM não lê os backups antigos |
| Envio do backup por URL pré-autenticada que só grava | a VM não guarda credencial da Oracle e a URL não lê, não lista e não apaga |
| Segredos separados por processo (`api`, `worker`, `banco`, `backup`) | a API invadida não ganha a conexão do worker, que lê todos os usuários |
| Começar com DuckDNS; o domínio é uma variável | sem custo para testar; trocar antes de divulgar, porque push e instalação são presos ao endereço |

## Global Constraints

- Branch `plano-lembra-deploy`. Commits em Conventional Commits, em português, sem menção ao Claude. Antes de cada commit, `npm run verify` na raiz com saída 0.
- **Mudança em 24/12:** a A1 não teve vaga. A VM passa a ser a instância gratuita menor (1 GB de memória, amd64), com 2 GB de swap; as imagens saem para amd64 e arm64, e os limites de memória foram reduzidos.
- Custo zero: VM `VM.Standard.A1.Flex` com 1 OCPU e 6 GB, Ubuntu 24.04 arm64. Limites gratuitos: 2 OCPUs, 12 GB, 200 GB de disco, 20 GB de Object Storage, 50.000 requisições por mês.
- **Nada na VM é executado pelo Claude.** Ele entrega arquivos e o passo a passo; o dono roda e cola a saída, sem segredos.
- Nunca ler nem exibir `.env*` nem segredos. Os arquivos de segredo ficam em `segredos/`, fora do Git, com permissão 600. Nenhum script imprime valor de segredo.
- Título, nota, senha, token e cookie nunca entram em log, inclusive no do Caddy.
- Só as portas 80 e 443 (TCP) são publicadas. Postgres, Redis, API e `lembra-web` nunca usam `ports:`.
- Migrações só para a frente e compatíveis com a versão anterior: voltar de versão não desfaz migração.
- Push, criação de repositório, publicação de imagem e qualquer apagamento exigem o "sim" do dono na hora.
- Os scripts `.sh` são testados em Linux, como na VM: no Windows, os testes os executam num contêiner com acesso ao Docker, porque o Git Bash não tem `flock` nem permissões 600.
- Textos e mensagens dos scripts em português do Brasil.

## Review Focus

1. **Cabeçalho `X-Forwarded-For` forjado:** o limite por IP continua valendo para o IP real, mesmo com dois proxies no caminho. (Tarefa 3)
2. **Publicação que falha no meio (imagem inexistente, migração com erro, API que não sobe):** a versão anterior continua ou volta no ar, e o comando sai com erro. (Tarefa 4)
3. **Backup que "roda" mas não serve:** disco cheio, envio recusado ou URL vencida deixam falha visível, nunca um arquivo vazio tratado como bom. (Tarefa 5)
4. **VM reiniciada:** tudo volta sozinho, e lembretes vencidos durante a parada saem uma vez só. (Tarefas 3 e 9)
5. **Aba aberta durante uma publicação:** arquivo antigo que não existe mais responde 404, nunca o `index.html` com tipo errado. (Tarefa 2)

## Estrutura de arquivos

```
apps/web/Dockerfile                 build do front + Caddy servindo dist/
deploy/lembra/web.Caddyfile         estáticos, cabeçalhos, /api → API
deploy/lembra/compose.yml           web, api, worker, preparar, postgres, redis
deploy/lembra/site.caddy            entrada do lembra no Caddy de borda
deploy/lembra/scripts/              gerar-segredos, publicar, backup, restaurar, verificar (.sh)
deploy/lembra/sql/limpeza.sql       sessões vencidas e auditoria antiga
deploy/borda/{compose.yml,Caddyfile}
deploy/vm/preparar-vm.sh            Docker, atualizações automáticas, conferência do SSH
deploy/testes/*.test.mjs            sobe tudo localmente e confere
docs/implantacao.md                 passo a passo do dono
.github/workflows/{ci,imagens}.yml
```

Na VM: o repositório em `~/lembra`, e os dados em `/srv/lembra` (`segredos/`, `config`, `versao`, `versao-anterior`, `backups/`) e `/srv/borda` (`sites/`).

---

# Parte A: sem a VM

### Task 1: Configuração separada para a API e o worker

**Files:**
- Modify: `apps/api/src/config.ts`, `apps/api/src/server.ts`, `apps/api/src/worker.ts`, `apps/api/README.md`
- Test: `apps/api/src/config.test.ts`

**Interfaces:**
- Produces: `loadApiConfig(env): ApiConfig` e `loadWorkerConfig(env): WorkerConfig`. `ApiConfig` = `nodeEnv, port, databaseUrl, redisUrl, masterKey, jwtSecret, webOrigin, trustProxy, vapid: { publicKey }`. `WorkerConfig` = `databaseUrl` (de `WORKER_DATABASE_URL`), `masterKey, jwtSecret, vapid: { publicKey, privateKey, subject }`. `loadConfig` e `Config` deixam de existir.

- [ ] **Step 1:** Testes que falham: `loadApiConfig` aceita ambiente sem `WORKER_DATABASE_URL`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`, e o resultado não tem a chave privada nem a URL do worker mesmo quando elas existem; `loadWorkerConfig` aceita ambiente sem `DATABASE_URL`, `REDIS_URL` e `WEB_ORIGIN`; cada uma recusa a falta de cada variável obrigatória sua; o erro cita o nome da variável e nunca o valor.
- [ ] **Step 2:** `npm test -w apps/api -- src/config.test.ts`. Expected: FAIL, funções inexistentes.
- [ ] **Step 3:** Implementar com um esquema zod comum e dois derivados. Trocar os usos em `server.ts`, `worker.ts` e nos testes.
- [ ] **Step 4:** `npm run verify`. Expected: saída 0.
- [ ] **Step 5:** Commit: `refactor: separa a configuração da API e do worker`.

### Task 2: Imagem do front

**Files:**
- Create: `apps/web/Dockerfile`, `deploy/lembra/web.Caddyfile`, `deploy/testes/web.test.mjs`, `deploy/testes/docker.mjs`
- Modify: `.dockerignore`, `package.json` (`docker:build` constrói as duas; `test:deploy` roda `node --test deploy/testes/`)

**Interfaces:**
- Produces: imagem `lembra-web`, porta 8080, usuário sem root, argumento de build `VERSAO` (vira `VITE_APP_VERSION`, e com isso o cache offline é descartado a cada versão). Repassa `/api/*` sem o prefixo para `api:3000`.
- Produces: `deploy/testes/docker.mjs` com `docker(...args): Promise<string>` e `esperar(fn, ms)`.

- [ ] **Step 1:** Testes que falham, contra o contêiner com uma API de mentira na mesma rede:
  - `/`, `/novo` e `/lembretes/x/editar` devolvem o `index.html` com `cache-control: no-cache`;
  - `/sw.js` e `/manifest.webmanifest` vêm com `no-cache`; um arquivo de `/assets/` vem com `public, max-age=31536000, immutable`;
  - `/assets/nao-existe.js` devolve **404**, sem HTML;
  - `/api/health` chega à API como `/health`, e os cabeçalhos da resposta da API não são alterados;
  - as páginas têm `content-security-policy` igual a `default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`, `x-content-type-options: nosniff`, `referrer-policy: same-origin` e não têm o cabeçalho `server`;
  - o processo não roda como root e funciona com o sistema de arquivos somente leitura.
- [ ] **Step 2:** `npm run test:deploy`. Expected: FAIL, imagem inexistente.
- [ ] **Step 3:** Implementar. Build em `node:22-slim`; execução em `caddy:2-alpine`. No Caddyfile: `admin off`, `auto_https off` e `servers { trusted_proxies static private_ranges }`, para manter o IP que a borda informou.
- [ ] **Step 4:** `npm run test:deploy`. Expected: PASS. Abrir a página no Chrome e conferir o console. Expected: nenhum bloqueio de CSP em cadastro, lista, calendário e modais.
- [ ] **Step 5:** `npm run verify` e commit: `feat: adiciona a imagem do front com Caddy`.

### Task 3: Compose de produção, segredos e borda

**Files:**
- Create: `deploy/lembra/compose.yml`, `deploy/lembra/site.caddy`, `deploy/lembra/scripts/gerar-segredos.sh`, `deploy/borda/compose.yml`, `deploy/borda/Caddyfile`, `deploy/testes/pilha.test.mjs`
- Modify: `.gitignore` (`segredos/`), `.gitattributes` (`*.sh` e `*Caddyfile` com LF)

**Interfaces:**
- Consumes: imagens e variáveis das tarefas 1 e 2.
- Produces: `LEMBRA_DADOS` (padrão `/srv/lembra`), `LEMBRA_VERSAO` (tag), `LEMBRA_REGISTRO` (prefixo das imagens) e `DOMINIO`, lidas de `$LEMBRA_DADOS/config`. Serviços `web`, `api`, `worker`, `preparar`, `postgres`, `redis`. Rede externa `borda`.
- Produces: `gerar-segredos.sh <dominio> <email-de-contato>`, que cria `segredos/{api,worker,banco}` e `config`.

- [ ] **Step 1:** Testes que falham, com tudo em pasta e projeto Compose temporários, portas altas e `tls internal`:
  - `gerar-segredos.sh` cria os arquivos com permissão 600 (conferida em Linux), senhas de 32 bytes ou mais e chaves VAPID válidas; não imprime nenhum valor; **recusa rodar de novo** se os arquivos existem, sem alterar nada;
  - `segredos/api` não contém a URL do worker, a do administrador nem a chave VAPID privada;
  - pela borda, em HTTPS: cadastrar, criar um lembrete e listar funciona, e os cookies são `Secure`;
  - HTTP redireciona para HTTPS, e a resposta tem `strict-transport-security: max-age=31536000`;
  - **30 tentativas de login, cada uma com um `X-Forwarded-For` diferente, terminam em 429**;
  - `docker compose config` mostra `ports` só na borda; de um contêiner na rede `borda`, `postgres:5432` e `redis:6379` são inalcançáveis; o Postgres não alcança a internet;
  - depois de `docker compose restart`, a sessão e o lembrete continuam lá;
  - o log da borda e o da API não contêm a senha, o título, o cookie nem o token usados no teste.
- [ ] **Step 2:** `npm run test:deploy`. Expected: FAIL, arquivos inexistentes.
- [ ] **Step 3:** Implementar:
  - redes `dados` (`internal: true`: postgres, redis, api, worker, preparar), `app` (`internal: true`: web, api), `saida` (worker) e `borda` (externa: web);
  - `TRUST_PROXY=uniquelocal`; a borda não confia em ninguém e reescreve `X-Forwarded-For`;
  - `api`, `worker` e `web`: `read_only`, `cap_drop: [ALL]`, `no-new-privileges`; todos com `restart: unless-stopped` (menos `preparar`), log de 10 MB × 3 e limite de memória (postgres 1 GB, api e worker 512 MB, redis 192 MB, web 128 MB, borda 256 MB);
  - `healthcheck` em postgres, redis e api (`GET /health` com o `fetch` do Node); `preparar` roda `node dist/db/provision-cli.js`, e api e worker esperam ele terminar bem;
  - a borda importa `/etc/caddy/sites/*.caddy`; variável `ACME_CA` para usar o Let's Encrypt de teste na primeira vez.
- [ ] **Step 4:** `npm run test:deploy`. Expected: PASS, e nenhum contêiner, rede ou volume do teste sobrando.
- [ ] **Step 5:** `npm run verify` e commit: `feat: adiciona o Compose de produção e o proxy de borda`.

### Task 4: Publicar e voltar de versão

**Files:**
- Create: `deploy/lembra/scripts/publicar.sh`, `deploy/testes/publicar.test.mjs`

**Interfaces:**
- Consumes: Compose da tarefa 3; `backup.sh` da tarefa 5, chamado só se existir uma versão no ar.
- Produces: `publicar.sh <tag>` e `publicar.sh --voltar`. Estado em `versao` e `versao-anterior`. Saídas: 0 no ar; 1 falhou e a anterior voltou; 2 uso errado; 3 falhou e a anterior também não subiu.

- [ ] **Step 1:** Testes que falham, com imagens locais de tags diferentes:
  - publicar A e depois B deixa B no ar e A em `versao-anterior`; `--voltar` traz A de volta, sem perder o lembrete criado;
  - tag inexistente: sai com 1 **sem parar a versão atual** (a imagem é baixada antes de qualquer troca);
  - versão cuja API não fica saudável em 60 s: a anterior volta, saída 1 e `versao` inalterado;
  - migração que falha: a versão atual continua no ar, saída 1;
  - primeira publicação sem versão anterior que falha: saída 3, com mensagem clara;
  - duas publicações ao mesmo tempo: a segunda sai com 2 (`flock`);
  - tag com caracteres fora de `[A-Za-z0-9._-]` é recusada.
- [ ] **Step 2:** `npm run test:deploy`. Expected: FAIL.
- [ ] **Step 3:** Implementar nesta ordem: validar, travar, baixar, backup, `preparar`, subir, esperar `/api/health` pela borda e o `worker` em execução por 15 s, gravar o estado.
- [ ] **Step 4:** `npm run test:deploy`. Expected: PASS.
- [ ] **Step 5:** `npm run verify` e commit: `feat: adiciona publicação e retorno de versão`.

### Task 5: Backup cifrado, restauração e limpeza

**Files:**
- Create: `deploy/lembra/scripts/{backup,restaurar}.sh`, `deploy/lembra/sql/limpeza.sql`, `deploy/testes/backup.test.mjs`

**Interfaces:**
- Consumes: `segredos/backup` com `BACKUP_CHAVE_PUBLICA` (age) e `BACKUP_URL` (URL pré-autenticada, só gravação).
- Produces: `backup.sh [--local]`, que gera `backups/lembra-AAAAMMDDTHHMMSSZ.tar.age` e grava `backups/ultimo-envio` só depois de um envio aceito. `restaurar.sh <arquivo> <chave-privada> <banco-vazio>`, para rodar **fora da VM** ou numa VM nova.

- [ ] **Step 1:** Testes que falham, com um servidor HTTP local no papel do Object Storage:
  - ida e volta: criar conta e lembrete, fazer backup, restaurar em um Postgres vazio, rodar `preparar` com senhas novas; o login funciona, o título é decifrado com a mesma `MASTER_KEY` e um usuário não lê o lembrete do outro;
  - o arquivo não contém o e-mail nem começa com a assinatura de um dump, e a chave privada não está em lugar nenhum da pasta de dados;
  - envio com resposta 403 ou servidor fora: saída diferente de 0, `ultimo-envio` inalterado, arquivo local mantido;
  - falha do `pg_dump`: saída diferente de 0 e **nenhum arquivo parcial** com o nome final;
  - ficam só os 7 arquivos locais mais novos;
  - `restaurar.sh` recusa um banco que já tem tabelas;
  - a limpeza apaga sessões vencidas há mais de 7 dias e auditoria com mais de 90, e mais nada;
  - a URL do Object Storage não aparece na saída nem no log (ela é um segredo).
- [ ] **Step 2:** `npm run test:deploy`. Expected: FAIL.
- [ ] **Step 3:** Implementar. O pacote leva `pg_dump -Fc` e os papéis sem senha (`pg_dumpall --roles-only --no-role-passwords`), porque os GRANTs dependem deles. Gravar em `.parcial` e renomear no fim; `set -o pipefail`.
- [ ] **Step 4:** `npm run test:deploy`. Expected: PASS.
- [ ] **Step 5:** `npm run verify` e commit: `feat: adiciona backup cifrado, restauração e limpeza`.

### Task 6: CI e publicação das imagens

**Files:**
- Create: `.github/workflows/imagens.yml`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: `ghcr.io/<usuario>/lembra-api:<sha>` e `lembra-web:<sha>`, arm64, a cada push na `main` com o CI verde.

- [ ] **Step 1:** `ci.yml`: `permissions: contents: read`, actions fixadas por SHA com a versão em comentário, e um job `implantacao` que roda `npm run test:deploy` em `ubuntu-latest`.
- [ ] **Step 2:** `imagens.yml`: roda em `ubuntu-24.04-arm`, só depois do CI verde na `main`, com `packages: write` apenas nesse job. Tag igual ao SHA do commit; sem `latest`, para a versão no ar ser sempre conhecida.
- [ ] **Step 3:** Validar os dois arquivos com `actionlint` em contêiner. Expected: nenhum erro. A execução real fica para a tarefa 8.
- [ ] **Step 4:** `npm run verify` e commit: `ci: publica as imagens e testa a implantação`.

### Task 7: Preparo da VM, verificação e passo a passo

**Files:**
- Create: `deploy/vm/preparar-vm.sh`, `deploy/lembra/scripts/verificar.sh`, `docs/implantacao.md`, `docs/pendencias.md`, `deploy/testes/verificar.test.mjs`
- Modify: `README.md`

**Interfaces:**
- Consumes: todos os scripts anteriores.
- Produces: `verificar.sh`, saída 0 se tudo está bem e 1 com a lista do que não está.

- [ ] **Step 1:** Testes que falham para `verificar.sh`: tudo no ar dá 0; worker parado, lembrete pendente vencido há mais de 2 minutos, último envio de backup com mais de 26 horas e disco acima de 85% dão 1, cada um com a sua frase.
- [ ] **Step 2:** `npm run test:deploy`. Expected: FAIL. Implementar. Expected: PASS.
- [ ] **Step 3:** `preparar-vm.sh`, para o dono rodar com `sudo`: Docker do repositório oficial, `age`, `unattended-upgrades`, pastas em `/srv`, rede `borda` e conferência de que o SSH não aceita senha. Pode rodar de novo sem efeito. Não mexe no `iptables` da imagem da Oracle nem instala `ufw`. Conferir com `shellcheck` em contêiner. Expected: nenhum aviso.
- [ ] **Step 4:** `docs/implantacao.md`, com o comando, o resultado esperado e o que fazer se der errado, nesta ordem: preparar a VM; portas no painel; DuckDNS; segredos e a cópia da `MASTER_KEY` no gerenciador de senhas; primeira publicação; backup e agendamento diário no `cron`; atualizar; voltar; restaurar numa VM nova; trocar de domínio; colocar outro app na borda; o que fazer se a Oracle recuperar a VM.
- [ ] **Step 5:** `docs/pendencias.md`: juntar os itens menores adiados nos planos 1, 2 e 3, hoje só em `.superpowers/sdd`.
- [ ] **Step 6:** `npm run verify`, commit `docs: adiciona o passo a passo da implantação` e **revisão final da Parte A** por um revisor novo, com o Review Focus acima.

---

# Parte B: com o dono

Cada tarefa é uma **parada**: o Claude orienta, o dono executa.

### Task 8: Repositório no GitHub

- [ ] **Step 1:** Procurar segredos em todo o histórico com `gitleaks` em contêiner. Expected: nenhum achado. Se houver, parar.
- [ ] **Step 2:** O dono decide o **e-mail dos commits**: hoje todos têm o e-mail pessoal dele, que ficaria público. Opções: manter, ou trocar pelo endereço `noreply` do GitHub antes do primeiro push, enquanto reescrever o histórico não afeta ninguém.
- [ ] **Step 3:** O dono cria o repositório público e autoriza o push da `main`.
- [ ] **Step 4:** Conferir o CI e as imagens. Expected: jobs verdes e dois pacotes arm64. O dono torna os pacotes públicos, para a VM baixar sem credencial.

### Task 9: VM no ar

Depende da vaga da Oracle.

- [ ] **Step 1:** Portas 80 e 443 (TCP) na lista de segurança da sub-rede pública. Se o IP da casa do dono for estável, limitar a 22 a ele.
- [ ] **Step 2:** Entrar por SSH, clonar o repositório e rodar `preparar-vm.sh`.
- [ ] **Step 3:** Criar o endereço no DuckDNS com o IP da VM. Expected: `nslookup` devolve o IP.
- [ ] **Step 4:** `gerar-segredos.sh`, e o dono guarda a cópia dos segredos no gerenciador de senhas. Conferir que guardou antes de seguir.
- [ ] **Step 5:** Subir a borda com o Let's Encrypt de teste, publicar a primeira versão e só então trocar para o de verdade. Expected: cadeado no navegador e cadastro funcionando.
- [ ] **Step 6:** De fora, conferir que 3000, 5432, 6379 e 8080 não respondem.
- [ ] **Step 7:** Criar um lembrete para dali a 3 minutos e reiniciar a VM. Expected: tudo volta sozinho e o aviso sai **uma vez**.

### Task 10: Backup fora da máquina

- [ ] **Step 1:** O dono gera o par de chaves do `age` no PC e guarda a privada no gerenciador de senhas. Só a pública vai para a VM.
- [ ] **Step 2:** Criar o bucket privado, a regra que apaga objetos com mais de 30 dias e a URL pré-autenticada **só de gravação**, com vencimento em 1 ano anotado na agenda.
- [ ] **Step 3:** Rodar `backup.sh` e agendar no `cron`: backup às 3:30, `verificar.sh` às 9:00. Expected: objeto no bucket.
- [ ] **Step 4:** **Ensaio de restauração:** baixar o backup no PC e restaurar em um Postgres vazio com `restaurar.sh`. Expected: a contagem de usuários e lembretes bate com a VM.
- [ ] **Step 5:** Orçamento com alerta no painel da Oracle.

### Task 11: Aparelhos reais

- [ ] **Step 1:** O dono percorre `docs/superpowers/plans/2026-12-15-lembra-web-device-checklist.md` no iPhone e no Android. Expected: todos os itens marcados.
- [ ] **Step 2:** Publicar uma segunda versão. Expected: "Nova versão disponível. Atualizar" no app aberto.
- [ ] **Step 3:** Corrigir o que falhar, com teste antes. Atualizar o README com o link e a situação.
- [ ] **Step 4:** Decidir o domínio definitivo **antes de divulgar**.

## Riscos aceitos

- **A Oracle pode recuperar VMs gratuitas ociosas** (CPU, rede e memória abaixo de 20% por 7 dias), e o lembra é leve. A documentação não diz se contas com pagamento por uso ficam de fora. A defesa é o backup externo e a restauração ensaiada, não gerar carga falsa.
- **Uma máquina só:** se ela cair, o app cai. Os avisos vencidos saem quando ela voltar.
- **A URL do backup só grava, mas talvez consiga sobrescrever** um objeto de mesmo nome. Os nomes têm data e hora, e o ensaio deixa uma cópia no PC.
- **Ninguém é avisado se a VM inteira cair.** Um monitor externo gratuito resolve, mas exige outra conta; fica para depois.
