#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_DIR="$ROOT/apps/api"
WEB_DIR="$ROOT/apps/web"
WEB_PORT="${WEB_PORT:-3200}"
E2E_DIR="$ROOT/e2e"
API_PORT="${API_PORT:-3100}"
PG_PORT="${PG_PORT:-5433}"
FIRECRAWL_PORT="${FIRECRAWL_PORT:-3101}"
S3_PORT="${S3_PORT:-9000}"
PG_CONTAINER="nex-e2e-pg"
DB_URL="postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/nex_scraper"
S3RVER_DIR="${TMPDIR:-/tmp}/nex-e2e-s3rver-$$"
LOG_DIR="$S3RVER_DIR/logs"
PIDS=()

log()  { printf '\n\033[1;36m==>\033[0m %s\n' "$*"; }
info() { printf '    \033[0;36m->\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

cleanup() {
  log "Cleaning up"
  for pid in "${PIDS[@]:-}"; do kill "$pid" >/dev/null 2>&1 || true; done
  docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$S3RVER_DIR"
}
trap cleanup EXIT

for cmd in docker node curl; do
  command -v "$cmd" >/dev/null 2>&1 || die "'$cmd' is required but not installed."
done

check_port_free() {
  if lsof -ti ":$1" >/dev/null 2>&1; then
    die "Port $1 is already in use — free it or override the corresponding *_PORT variable."
  fi
}
check_port_free "$WEB_PORT"
check_port_free "$API_PORT"
check_port_free "$PG_PORT"
check_port_free "$FIRECRAWL_PORT"
check_port_free "$S3_PORT"

log "Building the package"
[ -d "$API_DIR/node_modules/s3rver" ] || die "Test dependencies missing — run: make install"
(cd "$API_DIR" && npm run build >/dev/null)
(cd "$WEB_DIR" && npm run build >/dev/null)

log "Starting throwaway Postgres (:${PG_PORT})"
PG_IMG="${PG_IMG:-postgres:16-alpine}"
docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$PG_CONTAINER" -p "${PG_PORT}:5432" \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=nex_scraper "$PG_IMG" >/dev/null
for _ in $(seq 1 60); do
  docker exec "$PG_CONTAINER" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$PG_CONTAINER" pg_isready -h 127.0.0.1 -U postgres >/dev/null || die "Postgres did not become ready"

log "Starting mock Firecrawl (:${FIRECRAWL_PORT}) and fake S3 (:${S3_PORT})"
mkdir -p "$LOG_DIR" "$S3RVER_DIR/data"
FIRECRAWL_MOCK_PORT="$FIRECRAWL_PORT" node "$E2E_DIR/mock-firecrawl.js" \
  > "$LOG_DIR/mock-firecrawl.log" 2>&1 &
PIDS+=($!)
S3RVER_PORT="$S3_PORT" S3RVER_BUCKET="nex-e2e" S3RVER_DATA="$S3RVER_DIR/data" \
  node "$E2E_DIR/s3rver-run.js" > "$LOG_DIR/s3rver.log" 2>&1 &
S3_PID=$!
PIDS+=("$S3_PID")
for _ in $(seq 1 20); do
  curl -s -o /dev/null "http://127.0.0.1:${S3_PORT}/" && break
  sleep 0.5
done
curl -s -o /dev/null "http://127.0.0.1:${S3_PORT}/" || die "fake S3 did not start"

log "Seeding previous queue settings to verify startup upgrades"
E2E_DATABASE_URL="$DB_URL" node "$E2E_DIR/seed-queue.mjs"

log "Starting worker + API entrypoints"
FIRECRAWL_API_URL="http://127.0.0.1:${FIRECRAWL_PORT}" FIRECRAWL_API_KEY=fc-nex-local \
  S3_ENDPOINT="http://127.0.0.1:${S3_PORT}" S3_ACCESS_KEY_ID=S3RVER S3_SECRET_ACCESS_KEY=S3RVER \
  S3_BUCKET_NAME=nex-e2e DATABASE_URL="$DB_URL" API_KEY=e2e-test-key \
  node "$API_DIR/dist/worker.js" > "$LOG_DIR/worker.log" 2>&1 &
PIDS+=($!)
S3_ENDPOINT="http://127.0.0.1:${S3_PORT}" S3_ACCESS_KEY_ID=S3RVER S3_SECRET_ACCESS_KEY=S3RVER \
  PORT="$API_PORT" DATABASE_URL="$DB_URL" API_KEY=e2e-test-key \
  node "$API_DIR/dist/main.js" > "$LOG_DIR/api.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 40); do
  curl -s -o /dev/null "http://127.0.0.1:${API_PORT}/health" && break
  sleep 0.5
done
curl -s -o /dev/null "http://127.0.0.1:${API_PORT}/health" || die "API did not start"

log "Starting Next.js (:${WEB_PORT})"
(cd "$WEB_DIR" && API_URL="http://127.0.0.1:${API_PORT}" exec node node_modules/next/dist/bin/next start -p "$WEB_PORT") > "$LOG_DIR/web.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 40); do
  curl -s -o /dev/null "http://127.0.0.1:${WEB_PORT}/" && break
  sleep 0.5
done
curl -s -o /dev/null "http://127.0.0.1:${WEB_PORT}/" || die "Next.js did not start"

log "Running assertions"
if ! E2E_API_URL="http://127.0.0.1:${API_PORT}" \
     E2E_S3_ENDPOINT="http://127.0.0.1:${S3_PORT}" \
     E2E_S3_BUCKET="nex-e2e" \
     E2E_DATABASE_URL="$DB_URL" \
     node "$E2E_DIR/assert.mjs"; then
  info "worker log (tail):"; tail -5 "$LOG_DIR/worker.log" || true
  info "api log (tail):"; tail -5 "$LOG_DIR/api.log" || true
  die "assertions failed — full logs in $LOG_DIR"
fi

log "Verifying accounts, ownership and frontend sessions"
E2E_DATABASE_URL="$DB_URL" E2E_API_URL="http://127.0.0.1:${API_PORT}" E2E_WEB_URL="http://127.0.0.1:${WEB_PORT}" node "$E2E_DIR/auth.mjs"

log "Verifying atomic job submission and rollback"
E2E_DATABASE_URL="$DB_URL" E2E_API_URL="http://127.0.0.1:${API_PORT}" \
  node "$E2E_DIR/atomic-enqueue.mjs"

log "Verifying shared runtime cleanup"
E2E_DATABASE_URL="$DB_URL" node "$E2E_DIR/runtime-lifecycle.mjs"

log "Failure path: stopping fake S3 — the job must fail with a persisted error"
kill "$S3_PID" >/dev/null 2>&1 || true
sleep 1
FAIL_ID=$(curl -s -X POST "http://127.0.0.1:${API_PORT}/api/scrape" \
  -H 'content-type: application/json' -H 'authorization: Bearer e2e-test-key' \
  -d '{"url":"https://example.com/failure-path"}' \
  | node -pe "JSON.parse(require('fs').readFileSync(0, 'utf8')).id")
STATUS=""
for _ in $(seq 1 30); do
  STATUS=$(curl -s "http://127.0.0.1:${API_PORT}/api/scrape/${FAIL_ID}" \
    -H 'authorization: Bearer e2e-test-key' \
    | node -pe "JSON.parse(require('fs').readFileSync(0, 'utf8')).status" 2>/dev/null || echo "")
  [ "$STATUS" = "failed" ] && break
  sleep 1
done
[ "$STATUS" = "failed" ] || die "job did not fail during storage outage (last status: '$STATUS')"
ERROR_TEXT=$(curl -s "http://127.0.0.1:${API_PORT}/api/scrape/${FAIL_ID}" \
  -H 'authorization: Bearer e2e-test-key' \
  | node -pe "JSON.parse(require('fs').readFileSync(0, 'utf8')).error" 2>/dev/null || echo "")
case "$ERROR_TEXT" in
  *"Object storage upload failed"*) info "job failed with persisted error: $ERROR_TEXT" ;;
  *) die "unexpected failure reason: '$ERROR_TEXT'" ;;
esac

E2E_DATABASE_URL="$DB_URL" E2E_JOB_ID="$FAIL_ID" node "$E2E_DIR/assert-failure.mjs"

log "E2E PASSED"
