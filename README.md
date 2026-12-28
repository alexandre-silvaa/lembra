# Lembra

Lembretes pessoais com notificação no celular e no computador. É um PWA multiusuário: cada pessoa cria a própria conta, cadastra lembretes (únicos, diários, semanais, mensais ou a cada algumas horas, com ou sem término) e recebe um push na hora certa, mesmo com o app fechado. A segurança é o destaque do projeto: senhas com argon2id, sessão em cookies, limite de requisições, isolamento por usuário no banco e texto dos lembretes cifrado.

## Estado

| Parte | Situação |
|---|---|
| API e worker (`apps/api`) | pronta, com testes contra Postgres e Redis reais |
| Front-end PWA (`apps/web`) | pronto (planos 2 e 3) |
| Implantação (Caddy, Compose de produção, publicação, backup) | pronta e testada; falta pôr no ar na VM (plano 4) |

## Estrutura

```
apps/api/                       API (Fastify) e worker de envio, no mesmo pacote
apps/web/                       front-end PWA (React + Vite)
deploy/                         produção: Compose, proxy, publicação, backup e testes
docs/implantacao.md             passo a passo da VM
docs/superpowers/specs/         design do projeto
docs/superpowers/plans/         planos de implementação
docker-compose.dev.yml          Postgres 16 e Redis 7 para desenvolvimento e testes
```

## Começando

Pré-requisitos: Node 22 ou mais novo e Docker.

```bash
npm ci
docker compose -f docker-compose.dev.yml up -d postgres redis
npm run verify        # lint, typecheck e todos os testes
```

O passo a passo para rodar a API e o worker, as variáveis de ambiente, as rotas e as decisões de segurança estão em [`apps/api/README.md`](apps/api/README.md).

## Scripts

| Comando | O que faz |
|---|---|
| `npm run verify` | lint, typecheck e testes (precisa do Postgres e do Redis de desenvolvimento no ar) |
| `npm run test:docker` | os mesmos testes dentro de um contêiner, para ambientes que bloqueiam binários não assinados |
| `npm run dev -w apps/web` | front-end em desenvolvimento (precisa da API no ar) |
| `npm run build` | compila a API (`apps/api/dist`) e o front-end (`apps/web/dist`) |
| `npm run docker:build` | constrói as imagens `lembra-api` (API e worker) e `lembra-web` |
| `npm run test:deploy` | sobe tudo como em produção e testa publicação, volta de versão, backup e restauração (só precisa do Docker) |

## Documentos

- Design: [`docs/superpowers/specs/2026-12-14-lembra-design.md`](docs/superpowers/specs/2026-12-14-lembra-design.md)
- Implantação: [`docs/implantacao.md`](docs/implantacao.md); o que ficou para depois: [`docs/pendencias.md`](docs/pendencias.md)
- Front-end: [`apps/web/README.md`](apps/web/README.md); checklist em aparelhos: [`docs/superpowers/plans/2026-12-15-lembra-web-device-checklist.md`](docs/superpowers/plans/2026-12-15-lembra-web-device-checklist.md)
- Visual, usabilidade e repetição por intervalo: [`docs/superpowers/specs/2026-12-23-lembra-visual-recorrencia-design.md`](docs/superpowers/specs/2026-12-23-lembra-visual-recorrencia-design.md)
- Plano 1 (API e worker): [`docs/superpowers/plans/2026-12-14-lembra-api.md`](docs/superpowers/plans/2026-12-14-lembra-api.md)
