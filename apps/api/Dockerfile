# Built from the repository root (see Dockerfile.dockerignore). The build stage keeps the
# repository's layout, so tsconfig.json's @nex/shared path finds packages/shared.
FROM node:22-alpine AS build
WORKDIR /repo/apps/api
COPY apps/api/package.json apps/api/package-lock.json ./
RUN --mount=type=cache,id=npm,target=/root/.npm \
    npm ci --no-fund --no-audit
COPY packages/shared /repo/packages/shared
COPY apps/api/tsconfig.json ./
COPY apps/api/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /repo/apps/api/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
EXPOSE 3000
USER node
CMD ["node", "dist/main.js"]
