# Imagem única para a API e o worker: o mesmo código, dois comandos.
#   API:    node dist/server.js   (padrão)
#   worker: node dist/worker.js
# Contexto de build: a raiz do repositório.
#   docker build -t lembra-api -f apps/api/Dockerfile .

# glibc (e não alpine): o argon2 traz binários prontos para linux x64 e arm64 (VM da Oracle).
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
RUN npm ci
COPY tsconfig.base.json ./
COPY apps/api apps/api
RUN npm run build -w apps/api \
 && npm prune --omit=dev

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/package.json ./
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/api/package.json apps/api/package.json
COPY --from=build /repo/apps/api/dist apps/api/dist
COPY --from=build /repo/apps/api/migrations apps/api/migrations
WORKDIR /app/apps/api
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
