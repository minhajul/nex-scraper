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
IMAGE="nex-scraper-api:local-$(date +%s)-$(openssl rand -hex 3)"
WEB_IMAGE="${IMAGE/nex-scraper-api/nex-scraper-web}"
FIRECRAWL_IMAGE="nex-scraper-firecrawl:${FIRECRAWL_LOCAL_VERSION}"
if [ "$FIRECRAWL_WITH_CHROME" = true ]; then FIRECRAWL_IMAGE="${FIRECRAWL_IMAGE}-chrome"; fi
# A compressed copy of the compiled Firecrawl image, so clearing Docker's images or build
# cache doesn't mean compiling it again. The tag names the version and variant.
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/nex-scraper"
FIRECRAWL_CACHE="$CACHE_DIR/${FIRECRAWL_IMAGE//:/_}.tar.gz"
TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TEMP_DIR"; rm -f "$FIRECRAWL_CACHE.$$.tmp"' EXIT
umask 077

kubectl --context "$CONTEXT" get namespace "$NAMESPACE" >/dev/null 2>&1 || \
  kubectl --context "$CONTEXT" create namespace "$NAMESPACE"
kubectl --context "$CONTEXT" label namespace "$NAMESPACE" --overwrite \
  pod-security.kubernetes.io/enforce=baseline \
  pod-security.kubernetes.io/warn=baseline \
  pod-security.kubernetes.io/audit=restricted >/dev/null

log "Preparing credentials (existing secrets are reused)"
if [ -f "k8s/secrets.local.yaml" ]; then
  kube apply -f k8s/secrets.local.yaml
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

log "Building application for $CONTEXT"
docker build -t "$IMAGE" apps/api
docker build -t "$WEB_IMAGE" apps/web
if docker image inspect "$FIRECRAWL_IMAGE" >/dev/null 2>&1; then
  log "Firecrawl Local image $FIRECRAWL_IMAGE is already built"
elif [ -f "$FIRECRAWL_CACHE" ]; then
  log "Loading Firecrawl Local from $FIRECRAWL_CACHE"
  load_firecrawl
else
  log "Building Firecrawl Local $FIRECRAWL_LOCAL_VERSION (compiles it from source and can take several minutes)"
  build_firecrawl
fi
case "$CONTEXT" in
  kind-*) kind load docker-image "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE" --name "${CONTEXT#kind-}" ;;
  minikube) minikube image load "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE" ;;
esac

log "Applying network policies"
kube apply -f k8s/network-policies.yaml

log "Starting database and file storage"
without_secret k8s/postgres.yaml | kube apply -f -
kube apply -f k8s/rustfs.yaml
kube rollout status deployment/postgres --timeout=180s
kube rollout status deployment/rustfs --timeout=180s

log "Starting API, worker and Next.js"
without_secret k8s/nestjs.yaml | sed "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" | kube apply -f -
sed -e "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" \
  -e "s|ghcr.io/your-org/nex-scraper-firecrawl:0.1.0|$FIRECRAWL_IMAGE|g" k8s/worker.yaml | kube apply -f -
sed "s|ghcr.io/your-org/nex-scraper-web:0.1.0|$WEB_IMAGE|g" k8s/web.yaml | kube apply -f -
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
