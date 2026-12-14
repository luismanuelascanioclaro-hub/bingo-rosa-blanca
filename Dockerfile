FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY web/package.json ./web/
COPY pc-agent/package.json ./pc-agent/

RUN npm ci

COPY shared ./shared
COPY server ./server
COPY web ./web

RUN npm run build --workspace=@kimo/shared \
  && npm run build --workspace=@kimo/server \
  && npm run build --workspace=@kimo/web

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared/package.json ./shared/
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/server/package.json ./server/
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/web/dist ./web/dist

EXPOSE 8080
CMD ["node", "server/dist/index.js"]
