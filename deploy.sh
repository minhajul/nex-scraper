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
say() { printf '    %-10s %s\n' "$1" "$2"; }
kube() { kubectl --context "$CONTEXT" -n "$NAMESPACE" "$@"; }
without_secret() { awk 'body {print} /^---$/ {body=1}' "$1"; }
image_exists() { docker image inspect "$1" >/dev/null 2>&1; }
short_hash() { if command -v shasum >/dev/null; then shasum -a 256; else sha256sum; fi | cut -c1-12; }

# Image builds run in the background, each logging to its own file and reporting when it ends.
# Inside a job set -e is off, so the build functions chain their steps with && or || return.
PIDS=""
start_job() { # start_job NAME DESCRIPTION COMMAND...
  local name="$1" start=$SECONDS
  say "$name" "$2"
  shift 2
  (
    if "$@" > "$TEMP_DIR/$name.log" 2>&1; then say "$name" "done in $((SECONDS - start))s"; exit 0; fi
    say "$name" "failed after $((SECONDS - start))s"
    printf '\n--- %s: last 40 lines of %s ---\n' "$name" "$TEMP_DIR/$name.log" >&2
    tail -n 40 "$TEMP_DIR/$name.log" >&2
    exit 1
  ) &
  PIDS="$PIDS $!"
}
wait_jobs() {
  local pid failed=false
  for pid in $PIDS; do wait "$pid" || failed=true; done
  PIDS=""
  [ "$failed" = false ] || die "an image build failed"
}

# Builds an app image and tags it by its image ID. With provenance attestations off, an
# unchanged app is a cache hit with the same ID, so its tag and its pods stay as they are.
# The context is the repository root, so the image can include packages/shared; DIR's
# Dockerfile.dockerignore keeps the rest of the repository out of it.
build_app() { # build_app NAME DIR
  docker build --provenance=false --iidfile "$TEMP_DIR/$1.id" -f "$2/Dockerfile" . || return
  local image="nex-scraper-$1:$(cut -d: -f2 < "$TEMP_DIR/$1.id" | cut -c1-12)"
  docker tag "$(cat "$TEMP_DIR/$1.id")" "$image" && printf '%s\n' "$image" > "$TEMP_DIR/$1.image"
}
# Firecrawl Local takes minutes to compile, so a compressed copy of the image is kept outside
# Docker and loaded when a cache wipe has removed the image.
firecrawl_image() {
  if [ -f "$FIRECRAWL_CACHE" ] && docker load -i "$FIRECRAWL_CACHE"; then return 0; fi
  rm -f "$FIRECRAWL_CACHE"
  docker build -t "$FIRECRAWL_IMAGE" \
    --build-arg FIRECRAWL_LOCAL_VERSION="$FIRECRAWL_LOCAL_VERSION" \
    --build-arg WITH_CHROME="$FIRECRAWL_WITH_CHROME" apps/firecrawl-local
}
save_firecrawl() {
  log "Saving a copy of $FIRECRAWL_IMAGE to $FIRECRAWL_CACHE"
  if mkdir -p "$(dirname "$FIRECRAWL_CACHE")" && docker save "$FIRECRAWL_IMAGE" | gzip -1 > "$FIRECRAWL_TMP" \
    && mv "$FIRECRAWL_TMP" "$FIRECRAWL_CACHE"; then return 0; fi
  rm -f "$FIRECRAWL_TMP"
  printf 'Warning: could not save it; a Docker cache wipe will mean compiling again.\n'
}
# Bash ignores Ctrl+C in background jobs, so stop any builds still running on exit.
cleanup() {
  local pid
  for pid in $PIDS; do
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill "$pid" 2>/dev/null || true
  done
  rm -rf "$TEMP_DIR"
  rm -f "$FIRECRAWL_TMP"
}

# The one allow-list of clusters: make's kubectl targets run ./deploy.sh check-context first,
# which stops here. CONTEXT=... picks a context other than the current one.
command -v kubectl >/dev/null || die "kubectl is required."
CONTEXT="${CONTEXT:-$(kubectl config current-context)}"
case "$CONTEXT" in
  orbstack|kind-*|minikube) ;;
  *) die "kubectl context \"$CONTEXT\" is not a local cluster (orbstack, kind-*, minikube).
Select one with kubectl config use-context, or pass CONTEXT=..." ;;
esac
if [ "${1:-}" = check-context ]; then exit 0; fi

for cmd in docker openssl; do
  command -v "$cmd" >/dev/null || die "$cmd is required."
done
kubectl --context "$CONTEXT" cluster-info >/dev/null
# The Firecrawl Local sidecar is a native sidecar (init container with restartPolicy: Always).
K8S_MINOR="$(kubectl --context "$CONTEXT" get --raw /version | sed -n 's/.*"minor": *"\([0-9]*\).*/\1/p')"
[ "${K8S_MINOR:-0}" -ge 29 ] || die "Kubernetes 1.29 or newer is required (found 1.${K8S_MINOR:-unknown})."
if [ "$CONTEXT" = minikube ]; then command -v minikube >/dev/null; fi
if [[ "$CONTEXT" = kind-* ]]; then command -v kind >/dev/null; fi
# The Firecrawl tag names the version, the variant and the Dockerfile, so editing it builds anew.
FIRECRAWL_IMAGE="nex-scraper-firecrawl:${FIRECRAWL_LOCAL_VERSION}"
if [ "$FIRECRAWL_WITH_CHROME" = true ]; then FIRECRAWL_IMAGE="${FIRECRAWL_IMAGE}-chrome"; fi
FIRECRAWL_IMAGE="${FIRECRAWL_IMAGE}-$(short_hash < apps/firecrawl-local/Dockerfile)"
FIRECRAWL_CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/nex-scraper/${FIRECRAWL_IMAGE//:/_}.tar.gz"
FIRECRAWL_TMP="$FIRECRAWL_CACHE.$$.tmp"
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
if [ -f "k8s/secrets.local.yaml" ]; then
  kube apply -f k8s/secrets.local.yaml
fi
# Postgres reads POSTGRES_PASSWORD only when it initialises an empty volume, so a new password
# for an existing database would lock the API and worker out.
if ! kube get secret postgres-credentials >/dev/null 2>&1; then
  if kube get pvc postgres-data >/dev/null 2>&1; then
    die "the postgres-credentials Secret is missing, but the postgres-data volume still holds a database,
which only accepts the password it was created with. A new random password would lock the API and
worker out, so no new one was created. Recover with one of:
  1. Re-create the Secret with the old password, if you have it:
       kubectl --context $CONTEXT -n $NAMESPACE create secret generic postgres-credentials \\
         --from-literal=POSTGRES_USER=postgres --from-literal=POSTGRES_DB=nex_scraper \\
         --from-literal=POSTGRES_PASSWORD='<old password>'
  2. Or set a new password: create the Secret as in 1 with a new password, wait until the
     postgres pod is Running, then give the database the same password (psql inside the pod
     needs none) and make the API and worker reconnect:
       kubectl --context $CONTEXT -n $NAMESPACE exec deployment/postgres -- \\
         psql -U postgres -c \"ALTER USER postgres PASSWORD '<new password>'\"
       make restart
  3. Or start over without the data (make backup first for a copy): make destroy
Then run make run again. See \"Data\" in docs/operations.md."
  fi
  printf 'POSTGRES_USER=postgres\nPOSTGRES_DB=nex_scraper\nPOSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > "$TEMP_DIR/db.env"
  kube create secret generic postgres-credentials --from-env-file="$TEMP_DIR/db.env"
fi
# RustFS reads its root credentials from the environment on every start and keeps no copy on its
# volume, so new ones work with existing uploads. Running pods hold the old ones, though, so when
# RustFS is already deployed it is restarted below together with the API and worker.
RESTART_FOR_NEW_STORAGE_KEYS=false
if ! kube get secret rustfs-credentials >/dev/null 2>&1; then
  printf 'STORAGE_ACCESS_KEY=%s\nSTORAGE_SECRET_KEY=%s\n' "$(openssl rand -hex 12)" "$(openssl rand -hex 24)" > "$TEMP_DIR/rustfs.env"
  kube create secret generic rustfs-credentials --from-env-file="$TEMP_DIR/rustfs.env"
  if kube get deployment rustfs >/dev/null 2>&1; then RESTART_FOR_NEW_STORAGE_KEYS=true; fi
fi

log "Building images for $CONTEXT (logs in $TEMP_DIR)"
start_job api "building apps/api" build_app api apps/api
start_job web "building apps/web" build_app web apps/web
if image_exists "$FIRECRAWL_IMAGE"; then
  say firecrawl "$FIRECRAWL_IMAGE is already built"
elif [ -f "$FIRECRAWL_CACHE" ]; then
  start_job firecrawl "loading $FIRECRAWL_IMAGE from $FIRECRAWL_CACHE" firecrawl_image
else
  start_job firecrawl "building $FIRECRAWL_IMAGE (compiles Firecrawl Local; several minutes)" firecrawl_image
fi

# The database, storage and network policies don't need the images, so they start meanwhile.
log "Applying network policies"
kube apply -f k8s/network-policies.yaml

log "Starting database and file storage"
without_secret k8s/postgres.yaml | kube apply -f -
kube apply -f k8s/rustfs.yaml
if [ "$RESTART_FOR_NEW_STORAGE_KEYS" = true ]; then kube rollout restart deployment/rustfs; fi
kube rollout status deployment/postgres --timeout=180s
kube rollout status deployment/rustfs --timeout=180s

log "Waiting for image builds"
wait_jobs
IMAGE="$(cat "$TEMP_DIR/api.image")"
WEB_IMAGE="$(cat "$TEMP_DIR/web.image")"
case "$CONTEXT" in
  # kind compares image IDs and only copies images its nodes don't already have.
  kind-*) kind load docker-image "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE" --name "${CONTEXT#kind-}" ;;
  # Tags change whenever image content does, so an image already in minikube is current.
  minikube) minikube image load --overwrite=false "$IMAGE" "$WEB_IMAGE" "$FIRECRAWL_IMAGE" ;;
esac

log "Starting API, worker and Next.js"
# A checksum of their config and secrets in the pod templates rolls the API and worker
# exactly when a ConfigMap or secret file changes, as image tags do for code.
CONFIG_FILES="k8s/nestjs.yaml k8s/worker.yaml"
if [ -f k8s/secrets.local.yaml ]; then CONFIG_FILES="$CONFIG_FILES k8s/secrets.local.yaml"; fi
CONFIG_CHECKSUM="$(cat $CONFIG_FILES | short_hash)"
sed -e "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" \
  -e "s|CONFIG_CHECKSUM|$CONFIG_CHECKSUM|" k8s/nestjs.yaml | kube apply -f -
sed -e "s|ghcr.io/your-org/nex-scraper-api:0.1.0|$IMAGE|g" \
  -e "s|ghcr.io/your-org/nex-scraper-firecrawl:0.1.0|$FIRECRAWL_IMAGE|g" \
  -e "s|CONFIG_CHECKSUM|$CONFIG_CHECKSUM|" k8s/worker.yaml | kube apply -f -
sed "s|ghcr.io/your-org/nex-scraper-web:0.1.0|$WEB_IMAGE|g" k8s/web.yaml | kube apply -f -
if [ "$RESTART_FOR_NEW_STORAGE_KEYS" = true ]; then
  kube rollout restart deployment/nestjs-api deployment/scraper-worker
fi
kube rollout status deployment/nex-web --timeout=300s
kube rollout status deployment/nestjs-api --timeout=300s
kube rollout status deployment/scraper-worker --timeout=300s

# Saved after the deploy so the copy never delays it; also covers images built before the cache existed.
if [ ! -f "$FIRECRAWL_CACHE" ]; then save_firecrawl; fi

log "Ready. Use: make scrape URL=https://example.com EMAIL=<your account>"
if [ "${1:-}" = run ]; then
  printf 'App: http://localhost:3000 — create an account to get started\nCtrl+C stops forwarding; the stack and data remain in Kubernetes.\n'
  kube port-forward svc/nex-web 3000:3000
else
  printf 'Use make forward to open localhost:3000.\n'
fi
