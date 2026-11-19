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

for cmd in docker kubectl openssl; do
  command -v "$cmd" >/dev/null || die "$cmd is required."
done
CONTEXT="$(kubectl config current-context)"
case "$CONTEXT" in
  orbstack|kind-*|minikube) ;;
  *) die "This POC setup supports OrbStack, kind and minikube. Select your local context first." ;;
esac
kubectl --context "$CONTEXT" cluster-info >/dev/null
if [ "$CONTEXT" = minikube ]; then command -v minikube >/dev/null; fi
if [[ "$CONTEXT" = kind-* ]]; then command -v kind >/dev/null; fi
IMAGE="nex-scraper-api:local-$(date +%s)-$(openssl rand -hex 3)"
WEB_IMAGE="${IMAGE/nex-scraper-api/nex-scraper-web}"
FIRECRAWL_IMAGE="nex-scraper-firecrawl:${FIRECRAWL_LOCAL_VERSION}"
if [ "$FIRECRAWL_WITH_CHROME" = true ]; then FIRECRAWL_IMAGE="${FIRECRAWL_IMAGE}-chrome"; fi
TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TEMP_DIR"' EXIT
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
if ! kube get secret postgres-credentials >/dev/null 2>&1; then
  printf 'POSTGRES_USER=postgres\nPOSTGRES_DB=nex_scraper\nPOSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > "$TEMP_DIR/db.env"
  kube create secret generic postgres-credentials --from-env-file="$TEMP_DIR/db.env"
fi
kube get secret r2-credentials >/dev/null 2>&1 || \
  die "R2 credentials are missing. Copy k8s/secrets.local.yaml.example to k8s/secrets.local.yaml and add your Cloudflare R2 keys."
R2_CONFIG="$(kube get secret r2-credentials -o go-template='{{range $k, $v := .data}}{{$k}}={{$v | base64decode}}{{"\n"}}{{end}}')"
ENDPOINT="$(printf '%s\n' "$R2_CONFIG" | sed -n 's/^S3_ENDPOINT=//p')"
case "$ENDPOINT" in
  https://*.r2.cloudflarestorage.com) ;;
  *) die "S3_ENDPOINT in the r2-credentials secret must be a Cloudflare R2 endpoint (https://<account-id>.r2.cloudflarestorage.com), got: ${ENDPOINT:-<empty>}" ;;
esac
if printf '%s\n' "$R2_CONFIG" | grep -q 'YOUR_'; then
  die "The r2-credentials secret still has placeholder values. Fill in k8s/secrets.local.yaml and run again."
fi

log "Building application for $CONTEXT"
docker build -t "$IMAGE" apps/api
docker build -t "$WEB_IMAGE" apps/web
log "Building Firecrawl Local $FIRECRAWL_LOCAL_VERSION (first build compiles it and can take several minutes)"
docker build -t "$FIRECRAWL_IMAGE" \
  --build-arg FIRECRAWL_LOCAL_VERSION="$FIRECRAWL_LOCAL_VERSION" \
  --build-arg WITH_CHROME="$FIRECRAWL_WITH_CHROME" apps/firecrawl-local
case "$CONTEXT" in
  kind-*) kind load docker-image "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE" --name "${CONTEXT#kind-}" ;;
  minikube) minikube image load "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE" ;;
esac

log "Applying network policies"
kube apply -f k8s/network-policies.yaml

log "Starting database"
without_secret k8s/postgres.yaml | kube apply -f -
kube rollout status deployment/postgres --timeout=180s

log "Starting API, worker and Next.js"
without_secret k8s/nestjs.yaml | sed "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" | kube apply -f -
sed -e "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" \
  -e "s|ghcr.io/your-org/nex-scraper-firecrawl:0.1.0|$FIRECRAWL_IMAGE|g" k8s/worker.yaml | kube apply -f -
sed "s|ghcr.io/your-org/nex-scraper-web:0.1.0|$WEB_IMAGE|g" k8s/web.yaml | kube apply -f -
kube rollout status deployment/nex-web --timeout=300s
kube rollout status deployment/nestjs-api --timeout=300s
kube rollout status deployment/scraper-worker --timeout=300s

# One-time cleanup of the previous Helm-based Firecrawl, now replaced by the worker's sidecar.
if command -v helm >/dev/null && helm status firecrawl --kube-context "$CONTEXT" -n "$NAMESPACE" >/dev/null 2>&1; then
  log "Removing the old Firecrawl Helm release"
  helm uninstall firecrawl --kube-context "$CONTEXT" -n "$NAMESPACE" --wait
fi
kube delete networkpolicy firecrawl-api-ingress firecrawl-internal --ignore-not-found >/dev/null
kube delete secret firecrawl-auth --ignore-not-found >/dev/null

log "Ready. Use: make scrape URL=https://example.com"
if [ "${1:-}" = run ]; then
  printf 'App: http://localhost:3000 — create an account to get started\nCtrl+C stops forwarding; the stack and data remain in Kubernetes.\n'
  kube port-forward svc/nex-web 3000:3000
else
  printf 'Use make forward to open localhost:3000. Use make key to show your API key.\n'
fi
