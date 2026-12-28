# Front-end pronto para produção: o build estático servido pelo Caddy, que também repassa /api para a API.
# O HTTPS fica no proxy de borda (deploy/borda); aqui é só HTTP, na porta 8080, dentro da rede do Docker.
# Contexto de build: a raiz do repositório.
#   docker build -t lembra-web -f apps/web/Dockerfile --build-arg VERSAO=$(git rev-parse HEAD) .

FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
COPY apps/web/package.json apps/web/
RUN npm ci
COPY tsconfig.base.json ./
COPY apps/web apps/web
# A versão entra no cache offline: trocar de versão descarta os dados guardados pela anterior.
ARG VERSAO=0.0.0
ENV VITE_APP_VERSION=$VERSAO
# Só o build: os tipos são conferidos no CI, e os testes do front usam arquivos da API que não vêm para cá.
RUN npm exec -w apps/web -- vite build

FROM caddy:2-alpine
# A cópia perde a permissão especial de usar portas abaixo de 1024. Com ela, o Linux recusa iniciar o
# programa quando o contêiner roda sem privilégios (cap_drop: ALL), e a porta 8080 não precisa dela.
RUN cp /usr/bin/caddy /usr/local/bin/caddy && rm /usr/bin/caddy
COPY deploy/lembra/web.Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
USER 1000:1000
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
