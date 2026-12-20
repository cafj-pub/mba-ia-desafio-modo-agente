# syntax=docker/dockerfile:1

# Dependências completas (dev incluídas), base de build e de testes.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Compila TypeScript para dist/.
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# Gates: typecheck + testes contra o Postgres efêmero (perfil "gates" do compose).
FROM deps AS test
COPY . .
CMD ["npm", "run", "gates"]

# Imagem de execução: só dependências de produção + dist + migrações.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
