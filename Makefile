APP_DIR := apps/api
WEB_DIR := apps/web
WEB_NPM := npm --prefix $(WEB_DIR)
WEB_IMAGE ?= nex-scraper-web:0.1.0
NPM := npm --prefix $(APP_DIR)
NAMESPACE ?= nex-scraper
# kubectl targets, and deploy.sh through make run/deploy, run only against a local cluster (see
# cluster-guard); CONTEXT=... picks another than the current one. The current context is read on
# first use and kept, so targets without kubectl never call it and the guard and the commands that
# follow see the same context.
CONTEXT ?= $(eval CONTEXT := $$(shell kubectl config current-context 2>/dev/null))$(CONTEXT)
KUBECTL = kubectl --context $(CONTEXT) -n $(NAMESPACE)
IMAGE ?= nex-scraper-api:0.1.0
SERVICE ?= web
API_URL ?= http://localhost:3000
BACKUP_DIR ?= backups

# $(call pg,EXEC FLAGS,COMMAND) [DB] runs a Postgres client in the postgres pod as the pod's
# POSTGRES_USER, against DB or else the pod's POSTGRES_DB.
pg = $(KUBECTL) exec $(1) deployment/postgres -- sh -c '$(2) -U "$$POSTGRES_USER" -d "$${1:-$$POSTGRES_DB}"' sh
# $(call confirm,ACCEPT,ABORTED) is the confirmation of a recipe that replaces or deletes data:
# unless CONFIRM=yes, it runs the recipe's shell function question to say what will happen, reads
# a reply and exits with the message ABORTED unless the reply matches the case pattern ACCEPT.
confirm = if [ '$(CONFIRM)' != yes ]; then \
  question; answer=; read -r answer || true; \
  case "$$answer" in $(1)) ;; *) printf '%s\n' '$(2)' >&2; exit 1 ;; esac; \
fi

DEPLOYMENT_web := nex-web
DEPLOYMENT_api := nestjs-api
DEPLOYMENT_worker := scraper-worker
DEPLOYMENT_firecrawl := $(DEPLOYMENT_worker)
CONTAINER_firecrawl := firecrawl-local
DEPLOYMENT_db := postgres
DEPLOYMENT_storage := rustfs
PORT_web := 3000
PORT_api := 3000
PORT_firecrawl := 3002
PORT_db := 5432
PORT_storage := 9000
LOCAL_PORT ?= $(PORT_$(SERVICE))

.DEFAULT_GOAL := help
.PHONY: help run install dev dev-api dev-worker build start clean test e2e lint format image deploy status restart logs forward psql scrape destroy secrets cluster-guard backup restore

help:
	@printf '%s\n' \
	  'Quick start' \
	  '  make run                 Build, deploy and open localhost:3000' \
	  '  make scrape URL=... EMAIL=...  Submit a scrape as your account (asks for the password)' \
	  '' 'Local development' \
	  '  make install             Install locked dependencies' \
	  '  make dev                 Start Next.js (API at localhost:3001)' \
	  '  make dev-api             Start the API on localhost:3001' \
	  '  make dev-worker          Start the worker in watch mode' \
	  '  make build / start       Build both apps / run Next.js' \
	  '  make clean               Remove build output' \
	  '' 'Checks' \
	  '  make test                Run focused tests' \
	  '  make e2e                 Browser smoke test against localhost:3000 (needs make run or make forward)' \
	  '  make lint / format       Check / fix formatting and lint (Biome)' \
	  '' 'Deployment' \
	  '  make secrets             Apply credentials from k8s/secrets.local.yaml' \
	  '  make image               Build image (IMAGE=name:tag)' \
	  '  make deploy              Deploy the stack to Kubernetes' \
	  '' 'Operations (NAMESPACE=nex-scraper; CONTEXT=current kubectl context, local clusters only)' \
	  '  make status / restart    Inspect / restart the application' \
	  '  make logs SERVICE=web|api|worker|firecrawl|db|storage' \
	  '  make forward SERVICE=web|api|firecrawl|db|storage [LOCAL_PORT=...]' \
	  '  make psql                Open a database shell' \
	  '' 'Data' \
	  '  make backup              Dump the database and uploads to backups/' \
	  '  make restore FILE=backups/nex-<stamp>.dump [RUSTFS_FILE=backups/rustfs-<stamp>.tar.gz] [DB=...]' \
	  '                           Restore a backup (asks first; CONFIRM=yes skips)' \
	  '  make destroy             Delete the namespace, secrets and volumes (asks first)'

# A prerequisite of every target that runs kubectl: deploy.sh holds the allow-list of clusters.
cluster-guard:
	@CONTEXT='$(CONTEXT)' ./deploy.sh check-context

install:
	$(NPM) ci
	$(WEB_NPM) ci

$(APP_DIR)/node_modules/.package-lock.json: $(APP_DIR)/package.json $(APP_DIR)/package-lock.json
	$(NPM) ci

$(WEB_DIR)/node_modules/.package-lock.json: $(WEB_DIR)/package.json $(WEB_DIR)/package-lock.json
	$(WEB_NPM) ci

dev: $(WEB_DIR)/node_modules/.package-lock.json
	$(WEB_NPM) run dev

dev-api: $(APP_DIR)/node_modules/.package-lock.json
	PORT=3001 $(NPM) run dev

dev-worker: $(APP_DIR)/node_modules/.package-lock.json
	$(NPM) run dev:worker

build: $(APP_DIR)/node_modules/.package-lock.json $(WEB_DIR)/node_modules/.package-lock.json
	$(NPM) run build
	$(WEB_NPM) run build

start: build
	$(WEB_NPM) start

clean:
	rm -rf $(APP_DIR)/dist $(WEB_DIR)/.next

test: $(APP_DIR)/node_modules/.package-lock.json $(WEB_DIR)/node_modules/.package-lock.json
	$(NPM) test
	$(WEB_NPM) run typecheck

node_modules/.package-lock.json: package-lock.json
	npm ci --no-fund --no-audit

lint: node_modules/.package-lock.json
	npx biome check .

format: node_modules/.package-lock.json
	npx biome check --write .

# Signs up a throwaway e2e-*@example.test account per run, then deletes those accounts and their scrapes.
e2e: cluster-guard $(WEB_DIR)/node_modules/.package-lock.json
	cd $(WEB_DIR) && npx playwright install chromium >/dev/null
	@status=0; BASE_URL=$(API_URL) $(WEB_NPM) run e2e || status=$$?; \
	printf '%s\n' "DELETE FROM users WHERE email LIKE 'e2e-%@example.test';" | \
	  $(call pg,-i,psql -q -v ON_ERROR_STOP=1); \
	exit $$status

image:
	docker build -t $(IMAGE) -f $(APP_DIR)/Dockerfile .
	docker build -t $(WEB_IMAGE) -f $(WEB_DIR)/Dockerfile .

run:
	CONTEXT='$(CONTEXT)' ./deploy.sh run

secrets: cluster-guard
	@if [ ! -f k8s/secrets.local.yaml ]; then \
	  printf 'Error: k8s/secrets.local.yaml not found.\nCopy k8s/secrets.local.yaml.example to k8s/secrets.local.yaml and add your Anthropic API key.\n' >&2; \
	  exit 1; \
	fi
	$(KUBECTL) apply -f k8s/secrets.local.yaml
	@printf '==> Secrets applied from k8s/secrets.local.yaml\n'

deploy:
	CONTEXT='$(CONTEXT)' ./deploy.sh

status: cluster-guard
	@printf 'Context: %s\n' '$(CONTEXT)'
	$(KUBECTL) get pods,svc,pvc

restart: cluster-guard
	$(KUBECTL) rollout restart deployment/nestjs-api deployment/scraper-worker deployment/nex-web
	$(KUBECTL) rollout status deployment/nestjs-api
	$(KUBECTL) rollout status deployment/scraper-worker
	$(KUBECTL) rollout status deployment/nex-web

logs: cluster-guard
	$(if $(DEPLOYMENT_$(SERVICE)),,$(error SERVICE must be web, api, worker, firecrawl, db or storage))
	$(KUBECTL) logs -f deployment/$(DEPLOYMENT_$(SERVICE))$(if $(CONTAINER_$(SERVICE)), -c $(CONTAINER_$(SERVICE)))

forward: cluster-guard
	$(if $(PORT_$(SERVICE)),,$(error SERVICE must be web, api, firecrawl, db or storage))
	$(KUBECTL) port-forward deployment/$(DEPLOYMENT_$(SERVICE)) $(LOCAL_PORT):$(PORT_$(SERVICE))

psql: cluster-guard
	$(call pg,-it,psql)

# Writes a pg_dump custom-format archive and a tarball of the RustFS volume (/data in
# k8s/rustfs.yaml), streamed from the pods. Each file is written under a temporary name and
# renamed once complete, so a failed run leaves no truncated backup behind.
backup: cluster-guard
	@set -e; umask 077; mkdir -p '$(BACKUP_DIR)'; stamp="$$(date +%Y%m%d-%H%M%S)"; \
	db='$(BACKUP_DIR)'/nex-$$stamp.dump; files='$(BACKUP_DIR)'/rustfs-$$stamp.tar.gz; \
	trap 'rm -f "$$db.partial" "$$files.partial"' EXIT; \
	printf '==> Dumping the database to %s\n' "$$db"; \
	$(call pg,,pg_dump -Fc) > "$$db.partial"; \
	mv "$$db.partial" "$$db"; \
	printf '==> Archiving uploads to %s\n' "$$files"; \
	$(KUBECTL) exec deployment/rustfs -- tar -czf - -C /data . > "$$files.partial"; \
	mv "$$files.partial" "$$files"; \
	ls -lh "$$db" "$$files"

# Restores FILE (from make backup) into DB, the pod's POSTGRES_DB unless set, in one transaction,
# and/or RUSTFS_FILE into the RustFS volume, replacing everything in it.
restore: cluster-guard
	$(if $(FILE)$(RUSTFS_FILE),,$(error FILE=backups/nex-<stamp>.dump and/or RUSTFS_FILE=backups/rustfs-<stamp>.tar.gz is required))
	@set -e; dump='$(FILE)'; uploads='$(RUSTFS_FILE)'; db='$(DB)'; \
	for f in $$dump $$uploads; do [ -s "$$f" ] || { printf 'Error: %s is missing or empty.\n' "$$f" >&2; exit 1; }; done; \
	if [ -n "$$dump" ] && [ -z "$$db" ]; then db="$$($(KUBECTL) exec deployment/postgres -- printenv POSTGRES_DB)"; fi; \
	question() { \
	  printf 'In namespace "%s" on context "%s", this replaces:\n' '$(NAMESPACE)' '$(CONTEXT)'; \
	  if [ -n "$$dump" ]; then printf '  database "%s" with %s\n' "$$db" "$$dump"; fi; \
	  if [ -n "$$uploads" ]; then printf '  all uploads in RustFS with %s\n' "$$uploads"; fi; \
	  printf 'Continue? [y/N] '; \
	}; \
	$(call confirm,y|Y|yes,Aborted; nothing was changed.); \
	if [ -n "$$dump" ]; then \
	  printf '==> Restoring %s into database "%s"\n' "$$dump" "$$db"; \
	  $(call pg,-i,pg_restore --clean --if-exists --no-owner --single-transaction) "$$db" < "$$dump"; \
	fi; \
	if [ -n "$$uploads" ]; then \
	  printf '==> Restoring uploads from %s\n' "$$uploads"; \
	  $(KUBECTL) exec -i deployment/rustfs -- sh -c 'find /data -mindepth 1 -delete && tar -xzf - -C /data' < "$$uploads"; \
	  $(KUBECTL) rollout restart deployment/rustfs; \
	  $(KUBECTL) rollout status deployment/rustfs --timeout=180s; \
	fi; \
	printf '==> Restored. Run make restart so the API and worker reconnect to the restored data.\n'

destroy: cluster-guard
	@question() { \
	  printf 'This deletes namespace "%s" on context "%s": every pod, secret and both volumes,\n' '$(NAMESPACE)' '$(CONTEXT)'; \
	  printf 'postgres-data (accounts, scrapes, chats) and rustfs-data (uploads). It cannot be undone.\n'; \
	  printf 'Run make backup first to keep a copy.\nType the namespace name to confirm: '; \
	}; \
	$(call confirm,'$(NAMESPACE)',Aborted; nothing was deleted.)
	@printf '==> Tearing down Kubernetes namespace "%s" and all associated resources...\n' "$(NAMESPACE)"
	$(KUBECTL) delete namespace $(NAMESPACE) --ignore-not-found=true
	@printf '==> Namespace "%s" and all resources (pods, volumes, secrets) destroyed.\n' "$(NAMESPACE)"

scrape: export REQUEST_URL := $(value URL)
scrape: export REQUEST_EMAIL := $(value EMAIL)
scrape: export REQUEST_PASSWORD := $(value PASSWORD)
scrape: export REQUEST_API_URL := $(value API_URL)
scrape:
	$(if $(strip $(value URL)),,$(error URL is required, e.g. make scrape URL=https://example.com EMAIL=you@example.com))
	$(if $(strip $(value EMAIL)),,$(error EMAIL is required: the account to scrape as))
	@set -e; base="$${REQUEST_API_URL%/}"; jar="$$(mktemp)"; trap 'rm -f "$$jar"' EXIT; \
	if [ -z "$$REQUEST_PASSWORD" ]; then \
	  printf 'Password for %s: ' "$$REQUEST_EMAIL" >&2; stty -echo; IFS= read -r REQUEST_PASSWORD; stty echo; printf '\n' >&2; \
	fi; \
	login="$$(node -e 'process.stdout.write(JSON.stringify({email: process.env.REQUEST_EMAIL, password: process.env.REQUEST_PASSWORD}))' | \
	  curl --fail-with-body --silent --show-error --cookie-jar "$$jar" --request POST "$$base/api/auth/login" \
	    --header 'Content-Type: application/json' --header "Origin: $$base" --data-binary @-)" || { printf '%s\n' "$$login" >&2; exit 1; }; \
	node -e 'process.stdout.write(JSON.stringify({url: process.env.REQUEST_URL}))' | \
	  curl --fail-with-body --silent --show-error --cookie "$$jar" --request POST "$$base/api/scrape" \
	    --header 'Content-Type: application/json' --header "Origin: $$base" --data-binary @- --write-out '\n'
