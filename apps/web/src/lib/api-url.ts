/**
 * The NestJS API, for server-side requests and the /api rewrite in next.config.ts.
 * The rewrite is fixed when the app is built, so the Docker image is built with the
 * in-cluster address (see the Dockerfile); `make dev` reads .env.local.
 */
export const API_URL = process.env.API_URL || "http://localhost:3001";
