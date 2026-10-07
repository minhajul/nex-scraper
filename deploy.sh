#!/usr/bin/env bash
# =============================================================================
# deploy.sh — one-shot bootstrap for the nex-scraper scraping stack
#
#   Namespace : nex-scraper
#   Postgres  : pgvector/pg16 -> postgres.nex-scraper.svc.cluster.local:5432
#   Firecrawl : Helm release  -> firecrawl-api.nex-scraper.svc.cluster.local:3002
#   NestJS    : API gateway   -> nestjs-api.nex-scraper.svc.cluster.local:3000
#   Worker    : processes scrape jobs (Firecrawl -> R2 -> job status)
#   Storage   : Cloudflare R2 (external; credentials applied as a Secret)
#
# Usage:  ./deploy.sh
# =============================================================================
set -euo pipefail

NAMESPACE="nex-scraper"   # manifests in k8s/ are pinned to this namespace
HELM_RELEASE="firecrawl"
FIRECRAWL_REPO="https://github.com/firecrawl/firecrawl.git"
# Pin the chart to a release tag so deploys are reproducible. To upgrade:
# change FIRECRAWL_REF and delete the local chart clone (CHART_DIR).
FIRECRAWL_REF="${FIRECRAWL_REF:-v2.11.332}"
FIRECRAWL_CHART_SUBPATH="examples/kubernetes/firecrawl-helm"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
K8S_DIR="${SCRIPT_DIR}/k8s"
CHART_DIR="${CHART_DIR:-${SCRIPT_DIR}/.firecrawl-chart}"   # shallow clone of the chart repo

log()  { printf '\n\033[1;36m==>\033[0m %s\n' "$*"; }
info() { printf '    \033[0;36m->\033[0m %s\n' "$*"; }
die()  { printf '\n\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

# --- Preconditions ------------------------------------------------------------
for cmd in kubectl helm git; do
  command -v "${cmd}" >/dev/null 2>&1 || die "'${cmd}' is required but not installed."
done

log "Using kubectl context: $(kubectl config current-context)"
kubectl cluster-info >/dev/null 2>&1 \
  || die "Cannot reach the Kubernetes cluster — check your kubeconfig."

# --- 1/5 Namespace --------------------------------------------------------------
log "Ensuring namespace '${NAMESPACE}' exists"
kubectl get namespace "${NAMESPACE}" >/dev/null 2>&1 \
  || kubectl create namespace "${NAMESPACE}"

# --- 2/5 Data layer: PostgreSQL (pgvector) + Cloudflare R2 credentials ----------
log "Deploying PostgreSQL 16 (pgvector) and Cloudflare R2 credentials"
kubectl apply -f "${K8S_DIR}/postgres.yaml"
kubectl apply -f "${K8S_DIR}/r2-secret.yaml"

log "Waiting for PostgreSQL to become ready"
kubectl rollout status deployment/postgres -n "${NAMESPACE}" --timeout=180s

# --- 3/5 Firecrawl (official Helm chart) -----------------------------------------
log "Fetching Firecrawl Helm chart into ${CHART_DIR}"
if [ ! -d "${CHART_DIR}/${FIRECRAWL_CHART_SUBPATH}" ]; then
  git clone --depth 1 --filter=blob:none --sparse --branch "${FIRECRAWL_REF}" "${FIRECRAWL_REPO}" "${CHART_DIR}"
  git -C "${CHART_DIR}" sparse-checkout set "${FIRECRAWL_CHART_SUBPATH}"
else
  info "Reusing existing clone at FIRECRAWL_REF=${FIRECRAWL_REF} (delete ${CHART_DIR} to switch versions)"
fi

log "Installing/upgrading Helm release '${HELM_RELEASE}' (pulls several images, be patient)"
helm upgrade --install "${HELM_RELEASE}" "${CHART_DIR}/${FIRECRAWL_CHART_SUBPATH}" \
  --namespace "${NAMESPACE}" \
  --create-namespace \
  --values "${K8S_DIR}/firecrawl-values.yaml" \
  --wait \
  --timeout 20m

# --- 4/5 NestJS API gateway + scraper worker ------------------------------------
log "Deploying NestJS API gateway and scraper worker"
kubectl apply -f "${K8S_DIR}/nestjs.yaml"
kubectl apply -f "${K8S_DIR}/worker.yaml"
kubectl rollout status deployment/nestjs-api -n "${NAMESPACE}" --timeout=300s
kubectl rollout status deployment/scraper-worker -n "${NAMESPACE}" --timeout=300s

# --- 5/5 Summary --------------------------------------------------------------------
log "Deployment complete — resources in namespace '${NAMESPACE}':"
kubectl get pods,svc,pvc,secrets -n "${NAMESPACE}"

cat <<EOF

  Stack endpoints (in-cluster DNS)
  ----------------------------------------------------------------------------
  PostgreSQL    postgres.${NAMESPACE}.svc.cluster.local:5432
  Firecrawl     http://firecrawl-api.${NAMESPACE}.svc.cluster.local:3002
  NestJS API    http://nestjs-api.${NAMESPACE}.svc.cluster.local:3000
  Worker        deployment/scraper-worker (processes the pg-boss scrape queue; POST
                /api/scrape returns 202, poll GET /api/scrape/:id for the result)

  Smoke-test from your machine:
    kubectl -n ${NAMESPACE} port-forward svc/nestjs-api 3000:3000
    kubectl -n ${NAMESPACE} port-forward svc/firecrawl-api 3002:3002

  Before going further:
    - Replace the placeholder credentials in k8s/postgres.yaml and
      k8s/r2-secret.yaml (encode with: echo -n '<value>' | base64), re-run.
    - Point both k8s/nestjs.yaml and k8s/worker.yaml at your application image.
EOF
