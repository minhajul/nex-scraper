FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=npm,target=/root/.npm \
    npm ci --no-fund --no-audit
COPY . .
# Baked into the /api rewrite at build time: the API's Kubernetes Service.
ARG API_URL=http://nestjs-api:3000
ENV API_URL=$API_URL NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=768
# Only .next/cache is a cache mount: .next/standalone and .next/static are
# written next to it and stay in the layer for the final stage to copy.
RUN --mount=type=cache,id=nex-scraper-web-next-cache,target=/app/.next/cache \
    npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
