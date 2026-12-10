# The API's Kubernetes Service: baked into the /api rewrite at build time and used by
# server-side requests at run time, so the image is the one place it is set.
ARG API_URL=http://nestjs-api:3000

# Built from the repository root (see Dockerfile.dockerignore). The build stage keeps the
# repository's layout, so tsconfig.json's @nex/shared path finds packages/shared.
FROM node:22-alpine AS build
WORKDIR /repo/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN --mount=type=cache,id=npm,target=/root/.npm \
    npm ci --no-fund --no-audit
COPY packages/shared /repo/packages/shared
COPY apps/web ./
ARG API_URL
ENV API_URL=$API_URL NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=768
# Only .next/cache is a cache mount: .next/standalone and .next/static are
# written next to it and stay in the layer for the final stage to copy.
RUN --mount=type=cache,id=nex-scraper-web-next-cache,target=/repo/apps/web/.next/cache \
    npm run build

FROM node:22-alpine
ARG API_URL
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 API_URL=$API_URL
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
