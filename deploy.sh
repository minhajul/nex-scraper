#!/usr/bin/env bash
set -euo pipefail

NAMESPACE="nex-scraper"
FIRECRAWL_REF="${FIRECRAWL_REF:-v2.11.332}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHART_DIR="${CHART_DIR:-${SCRIPT_DIR}/.firecrawl-chart}"
CHART_PATH="${CHART_DIR}/examples/kubernetes/firecrawl-helm"
cd "$SCRIPT_DIR"

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }
kube() { kubectl --context "$CONTEXT" -n "$NAMESPACE" "$@"; }
without_secret() { awk 'body {print} /^---$/ {body=1}' "$1"; }

for cmd in docker kubectl helm git openssl; do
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
TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TEMP_DIR"' EXIT
umask 077

kubectl --context "$CONTEXT" get namespace "$NAMESPACE" >/dev/null 2>&1 || \
  kubectl --context "$CONTEXT" create namespace "$NAMESPACE"
kubectl --context "$CONTEXT" label namespace "$NAMESPACE" --overwrite \
  pod-security.kubernetes.io/enforce=baseline \
  pod-security.kubernetes.io/warn=restricted \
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
if ! kube get secret firecrawl-auth >/dev/null 2>&1; then
  printf 'FIRECRAWL_API_KEY=fc-%s\n' "$(openssl rand -hex 24)" > "$TEMP_DIR/firecrawl.env"
  kube create secret generic firecrawl-auth --from-env-file="$TEMP_DIR/firecrawl.env"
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
case "$CONTEXT" in
  kind-*) kind load docker-image "$IMAGE" "$WEB_IMAGE" --name "${CONTEXT#kind-}" ;;
  minikube) minikube image load "$IMAGE" "$WEB_IMAGE" ;;
esac

log "Applying network policies"
kube apply -f k8s/network-policies.yaml

log "Starting database"
without_secret k8s/postgres.yaml | kube apply -f -
kube rollout status deployment/postgres --timeout=180s

if [ ! -d "$CHART_PATH" ]; then
  log "Fetching pinned Firecrawl chart"
  git clone --depth 1 --filter=blob:none --sparse --branch "$FIRECRAWL_REF" https://github.com/firecrawl/firecrawl.git "$CHART_DIR"
  git -C "$CHART_DIR" sparse-checkout set examples/kubernetes/firecrawl-helm
fi
log "Starting Firecrawl (first download can take several minutes)"
kube get secret firecrawl-auth -o go-template='secret:{{"\n"}}  TEST_API_KEY: "{{index .data "FIRECRAWL_API_KEY" | base64decode}}"{{"\n"}}' > "$TEMP_DIR/firecrawl-secret.yaml"
helm upgrade --install firecrawl "$CHART_PATH" --kube-context "$CONTEXT" \
  --namespace "$NAMESPACE" --values k8s/firecrawl-values.yaml --values "$TEMP_DIR/firecrawl-secret.yaml" \
  --wait --timeout 20m

log "Starting API, worker and Next.js"
without_secret k8s/nestjs.yaml | sed "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" | kube apply -f -
sed "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" k8s/worker.yaml | kube apply -f -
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
