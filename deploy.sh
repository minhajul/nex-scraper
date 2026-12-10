#!/usr/bin/env bash
set -euo pipefail

NAMESPACE="nex-scraper"
FIRECRAWL_LOCAL_VERSION="${FIRECRAWL_LOCAL_VERSION:-0.1.0}"
# Set to true to install Chrome in the Firecrawl Local image (see README: Enabling JavaScript rendering).
FIRECRAWL_WITH_CHROME="${FIRECRAWL_WITH_CHROME:-false}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }
kube() { kubectl --context "$CONTEXT" -n "$NAMESPACE" "$@"; }
without_secret() { awk 'body {print} /^---$/ {body=1}' "$1"; }
image_exists() { docker image inspect "$1" >/dev/null 2>&1; }

# First 12 hex characters of a hash over the names and contents of the files under a directory:
# tracked files with uncommitted changes and untracked files Git doesn't ignore. Tracked files
# deleted from the working tree are skipped.
source_hash() {
  local sha=(shasum -a 256)
  command -v shasum >/dev/null || sha=(sha256sum)
  git ls-files -z -co --exclude-standard -- "$1" | LC_ALL=C sort -zu |
    while IFS= read -r -d '' file; do
      if [ -f "$file" ]; then printf '%s\0' "$file"; fi
    done |
    xargs -0 "${sha[@]}" | "${sha[@]}" | cut -c1-12
}

# Firecrawl helpers chain with || return, so a failure stops them even where set -e is off.
build_firecrawl() {
  docker build -t "$FIRECRAWL_IMAGE" \
    --build-arg FIRECRAWL_LOCAL_VERSION="$FIRECRAWL_LOCAL_VERSION" \
    --build-arg WITH_CHROME="$FIRECRAWL_WITH_CHROME" apps/firecrawl-local || return
  printf 'Saving a copy to %s\n' "$FIRECRAWL_CACHE"
  local tmp="$FIRECRAWL_CACHE.$$.tmp"
  if mkdir -p "$CACHE_DIR" && docker save "$FIRECRAWL_IMAGE" | gzip > "$tmp" && mv "$tmp" "$FIRECRAWL_CACHE"; then
    return 0
  fi
  rm -f "$tmp"
  printf 'Warning: could not save %s; a Docker cache wipe will mean compiling again.\n' "$FIRECRAWL_CACHE"
}
load_firecrawl() {
  if docker load -i "$FIRECRAWL_CACHE" && docker image inspect "$FIRECRAWL_IMAGE" >/dev/null 2>&1; then
    return 0
  fi
  printf 'Could not load %s; removing it and building instead.\n' "$FIRECRAWL_CACHE"
  rm -f "$FIRECRAWL_CACHE"
  build_firecrawl
}

# Image builds run in the background, each writing to its own log. JOBS holds name:pid:start
# entries; wait_jobs reports each job as it finishes and collects its exit status with wait.
JOBS=""
say() { printf '    %-10s %s\n' "$1" "$2"; }
start_job() { # start_job NAME DESCRIPTION COMMAND...
  local name="$1"
  say "$name" "$2"
  shift 2
  "$@" > "$TEMP_DIR/$name.log" 2>&1 &
  JOBS="$JOBS $name:$!:$SECONDS"
}
wait_jobs() {
  local job name pid running failed=""
  while [ -n "$JOBS" ]; do
    running=""
    for job in $JOBS; do
      name="${job%%:*}" pid="${job#*:}"; pid="${pid%%:*}"
      if kill -0 "$pid" 2>/dev/null; then running="$running $job"; continue; fi
      if wait "$pid"; then
        say "$name" "done in $((SECONDS - ${job##*:}))s"
      else
        say "$name" "failed after $((SECONDS - ${job##*:}))s"
        failed="$failed $name"
      fi
    done
    JOBS="$running"
    if [ -n "$JOBS" ]; then sleep 1; fi
  done
  [ -n "$failed" ] || return 0
  for name in $failed; do
    printf '\n--- %s: last 40 lines of %s ---\n' "$name" "$TEMP_DIR/$name.log" >&2
    tail -n 40 "$TEMP_DIR/$name.log" >&2
  done
  die "image build failed:$failed"
}
# Bash ignores Ctrl+C in background jobs, so stop any that are still running on exit.
cleanup() {
  local job pid
  for job in $JOBS; do
    pid="${job#*:}"; pid="${pid%%:*}"
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill "$pid" 2>/dev/null || true
  done
  rm -rf "$TEMP_DIR"
  rm -f "$FIRECRAWL_CACHE.$$.tmp"
}

for cmd in docker kubectl openssl; do
  command -v "$cmd" >/dev/null || die "$cmd is required."
done
CONTEXT="$(kubectl config current-context)"
case "$CONTEXT" in
  orbstack|kind-*|minikube) ;;
  *) die "This POC setup supports OrbStack, kind and minikube. Select your local context first." ;;
esac
kubectl --context "$CONTEXT" cluster-info >/dev/null
# The Firecrawl Local sidecar is a native sidecar (init container with restartPolicy: Always).
K8S_MINOR="$(kubectl --context "$CONTEXT" get --raw /version | sed -n 's/.*"minor": *"\([0-9]*\).*/\1/p')"
[ "${K8S_MINOR:-0}" -ge 29 ] || die "Kubernetes 1.29 or newer is required (found 1.${K8S_MINOR:-unknown})."
if [ "$CONTEXT" = minikube ]; then command -v minikube >/dev/null; fi
if [[ "$CONTEXT" = kind-* ]]; then command -v kind >/dev/null; fi
# Images are tagged by a hash of their sources, so unchanged code reuses the image and
# Kubernetes keeps its pods. Outside a Git checkout every run gets a new tag.
FIRECRAWL_TAG="${FIRECRAWL_LOCAL_VERSION}"
if [ "$FIRECRAWL_WITH_CHROME" = true ]; then FIRECRAWL_TAG="${FIRECRAWL_TAG}-chrome"; fi
if command -v git >/dev/null && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  IMAGE="nex-scraper-api:$(source_hash apps/api)"
  WEB_IMAGE="nex-scraper-web:$(source_hash apps/web)"
  FIRECRAWL_TAG="${FIRECRAWL_TAG}-$(source_hash apps/firecrawl-local)"
else
  IMAGE="nex-scraper-api:local-$(date +%s)-$(openssl rand -hex 3)"
  WEB_IMAGE="${IMAGE/nex-scraper-api/nex-scraper-web}"
fi
FIRECRAWL_IMAGE="nex-scraper-firecrawl:${FIRECRAWL_TAG}"
# A compressed copy of the compiled Firecrawl image, so clearing Docker's images or build
# cache doesn't mean compiling it again. The tag names the version, variant and Dockerfile.
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/nex-scraper"
FIRECRAWL_CACHE="$CACHE_DIR/${FIRECRAWL_IMAGE//:/_}.tar.gz"
TEMP_DIR="$(mktemp -d)"
trap cleanup EXIT
trap 'exit 130' INT TERM
umask 077

kubectl --context "$CONTEXT" get namespace "$NAMESPACE" >/dev/null 2>&1 || \
  kubectl --context "$CONTEXT" create namespace "$NAMESPACE"
kubectl --context "$CONTEXT" label namespace "$NAMESPACE" --overwrite \
  pod-security.kubernetes.io/enforce=baseline \
  pod-security.kubernetes.io/warn=baseline \
  pod-security.kubernetes.io/audit=restricted >/dev/null

log "Preparing credentials (existing secrets are reused)"
# Pods only restart when their image changes, so a changed secret (such as a newly added
# Anthropic key) restarts the API and worker after the manifests are applied.
SECRETS_CHANGED=false
if [ -f "k8s/secrets.local.yaml" ]; then
  SECRETS_OUTPUT="$(kube apply -f k8s/secrets.local.yaml)"
  printf '%s\n' "$SECRETS_OUTPUT"
  if grep -Eq '^secret/.* (configured|created)$' <<< "$SECRETS_OUTPUT"; then SECRETS_CHANGED=true; fi
fi
if ! kube get secret api-auth >/dev/null 2>&1; then
  awk '{print} /^---$/ {exit}' k8s/nestjs.yaml > "$TEMP_DIR/api.yaml"
  API_KEY="$(kubectl create --dry-run=client -f "$TEMP_DIR/api.yaml" -o go-template='{{if .stringData}}{{index .stringData "API_KEY"}}{{else}}{{index .data "API_KEY" | base64decode}}{{end}}')"
  if [ -z "$API_KEY" ] || [[ "$API_KEY" = CHANGE_ME* ]]; then API_KEY="$(openssl rand -hex 32)"; fi
  printf 'API_KEY=%s\n' "$API_KEY" > "$TEMP_DIR/api.env"
  kube create secret generic api-auth --from-env-file="$TEMP_DIR/api.env"
fi
if ! kube get secret rustfs-credentials >/dev/null 2>&1; then
  printf 'STORAGE_ACCESS_KEY=%s\nSTORAGE_SECRET_KEY=%s\n' "$(openssl rand -hex 12)" "$(openssl rand -hex 24)" > "$TEMP_DIR/rustfs.env"
  kube create secret generic rustfs-credentials --from-env-file="$TEMP_DIR/rustfs.env"
fi
if ! kube get secret postgres-credentials >/dev/null 2>&1; then
  printf 'POSTGRES_USER=postgres\nPOSTGRES_DB=nex_scraper\nPOSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > "$TEMP_DIR/db.env"
  kube create secret generic postgres-credentials --from-env-file="$TEMP_DIR/db.env"
fi

log "Building images for $CONTEXT (logs in $TEMP_DIR)"
if image_exists "$IMAGE"; then
  say api "$IMAGE is up to date"
else
  start_job api "building $IMAGE" docker build -t "$IMAGE" apps/api
fi
if image_exists "$WEB_IMAGE"; then
  say web "$WEB_IMAGE is up to date"
else
  start_job web "building $WEB_IMAGE" docker build -t "$WEB_IMAGE" apps/web
fi
if image_exists "$FIRECRAWL_IMAGE"; then
  say firecrawl "$FIRECRAWL_IMAGE is already built"
elif [ -f "$FIRECRAWL_CACHE" ]; then
  start_job firecrawl "loading $FIRECRAWL_IMAGE from $FIRECRAWL_CACHE" load_firecrawl
else
  start_job firecrawl "building $FIRECRAWL_IMAGE (compiles Firecrawl Local; several minutes)" build_firecrawl
fi
wait_jobs
case "$CONTEXT" in
  # kind compares image IDs and only copies images its nodes don't already have.
  kind-*) kind load docker-image "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE" --name "${CONTEXT#kind-}" ;;
  minikube)
    MINIKUBE_IMAGES="$(minikube image ls)"
    MISSING=()
    for image in "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE"; do
      if ! grep -Fqx -e "$image" -e "docker.io/library/$image" <<< "$MINIKUBE_IMAGES"; then MISSING+=("$image"); fi
    done
    if [ "${#MISSING[@]}" -gt 0 ]; then minikube image load "${MISSING[@]}"; fi
    ;;
esac

log "Applying network policies"
kube apply -f k8s/network-policies.yaml

log "Starting database and file storage"
without_secret k8s/postgres.yaml | kube apply -f -
kube apply -f k8s/rustfs.yaml
kube rollout status deployment/postgres --timeout=180s
kube rollout status deployment/rustfs --timeout=180s

log "Starting API, worker and Next.js"
RESTART=()
if [ "$SECRETS_CHANGED" = true ]; then
  # Deployments created by this run start with the new secrets already.
  for deployment in nestjs-api scraper-worker; do
    if kube get deployment "$deployment" >/dev/null 2>&1; then RESTART+=("deployment/$deployment"); fi
  done
fi
without_secret k8s/nestjs.yaml | sed "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" | kube apply -f -
sed -e "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" \
  -e "s|ghcr.io/your-org/nex-scraper-firecrawl:0.1.0|$FIRECRAWL_IMAGE|g" k8s/worker.yaml | kube apply -f -
sed "s|ghcr.io/your-org/nex-scraper-web:0.1.0|$WEB_IMAGE|g" k8s/web.yaml | kube apply -f -
if [ "${#RESTART[@]}" -gt 0 ]; then
  log "Restarting the API and worker to pick up the changed secrets"
  kube rollout restart "${RESTART[@]}"
fi
kube rollout status deployment/nex-web --timeout=300s
kube rollout status deployment/nestjs-api --timeout=300s
kube rollout status deployment/scraper-worker --timeout=300s

log "Ready. Use: make scrape URL=https://example.com"
if [ "${1:-}" = run ]; then
  printf 'App: http://localhost:3000 — create an account to get started\nCtrl+C stops forwarding; the stack and data remain in Kubernetes.\n'
  kube port-forward svc/nex-web 3000:3000
else
  printf 'Use make forward to open localhost:3000. Use make key to show your API key.\n'
fi
