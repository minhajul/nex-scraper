/**
 * The NestJS API, for server-side requests and the /api rewrite in next.config.ts.
 * The rewrite is fixed when the app is built, so the Docker image is built with the
 * in-cluster address (see the Dockerfile); `make dev` reads .env.local.
 */
export const API_URL = process.env.API_URL || "http://localhost:3001";

/**
 * For requests that wait on slow work, such as Ask (the API's answer budget is 180s). It is also
 * `proxyTimeout` in next.config.ts, which closes a proxied request whose socket is idle this long.
 */
export const LONG_TIMEOUT_MS = 200_000;
