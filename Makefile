API_DIR := apps/api
WEB_DIR := apps/web
API_NPM := npm --prefix $(API_DIR)
WEB_NPM := npm --prefix $(WEB_DIR)
# Installed packages, reinstalled from the lockfile only when it or package.json changes.
API_DEPS := $(API_DIR)/node_modules/.package-lock.json
WEB_DEPS := $(WEB_DIR)/node_modules/.package-lock.json
ROOT_DEPS := node_modules/.package-lock.json
NAMESPACE ?= nex-scraper
# kubectl targets, and deploy.sh through make run/deploy, run only against a local cluster (see
# cluster-guard); CONTEXT=... picks another than the current one. The current context is read on
# first use and kept, so targets without kubectl never call it and the guard and the commands that
# follow see the same context.
CONTEXT ?= $(eval CONTEXT := $$(shell kubectl config current-context 2>/dev/null))$(CONTEXT)
KUBECTL = kubectl --context $(CONTEXT) -n $(NAMESPACE)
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

# SERVICE=... for logs and forward: its deployment, container (for sidecars) and port.
DEPLOYMENT_web := nex-web
DEPLOYMENT_api := nestjs-api
DEPLOYMENT_worker := scraper-worker
DEPLOYMENT_firecrawl := scraper-worker
CONTAINER_firecrawl := firecrawl-local
DEPLOYMENT_convert := scraper-worker
CONTAINER_convert := firecrawl-convert
DEPLOYMENT_db := postgres
DEPLOYMENT_storage := rustfs
PORT_web := 3000
PORT_api := 3000
PORT_firecrawl := 3002
PORT_convert := 3003
PORT_db := 5432
PORT_storage := 9000
LOCAL_PORT ?= $(PORT_$(SERVICE))
SERVICES := web, api, worker, firecrawl, convert, db or storage
APP_DEPLOYMENTS := nestjs-api scraper-worker nex-web

.DEFAULT_GOAL := help
.SUFFIXES:
.PHONY: help install dev dev-api dev-worker build start clean check test lint format e2e run deploy \
  secrets status restart logs forward psql backup restore destroy scrape cluster-guard

help: ## Show this help
	@awk 'BEGIN { FS = ":[^#]*## " } \
	  /^##@/ { printf "\n%s\n", substr($$0, 5) } \
	  /^[a-z0-9-]+:.*## / { printf "  make %-12s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

# A prerequisite of every target that runs kubectl: deploy.sh holds the allow-list of clusters.
cluster-guard:
	@CONTEXT='$(CONTEXT)' ./deploy.sh check-context

$(API_DEPS): $(API_DIR)/package.json $(API_DIR)/package-lock.json
	$(API_NPM) ci --no-fund --no-audit

$(WEB_DEPS): $(WEB_DIR)/package.json $(WEB_DIR)/package-lock.json
	$(WEB_NPM) ci --no-fund --no-audit

$(ROOT_DEPS): package.json package-lock.json
	npm ci --no-fund --no-audit

##@ Quick start
run: ## Build, deploy and open localhost:3000
	CONTEXT='$(CONTEXT)' ./deploy.sh run

scrape: export REQUEST_URL := $(value URL)
scrape: export REQUEST_EMAIL := $(value EMAIL)
scrape: export REQUEST_PASSWORD := $(value PASSWORD)
scrape: export REQUEST_API_URL := $(value API_URL)
scrape: ## Submit a scrape as your account: URL=... EMAIL=... (asks for the password)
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

##@ Local development
install: $(API_DEPS) $(WEB_DEPS) $(ROOT_DEPS) ## Install locked dependencies (API, web and tooling)

dev: $(WEB_DEPS) ## Start Next.js on :3000 (API at localhost:3001)
	$(WEB_NPM) run dev

dev-api: $(API_DEPS) ## Start the API on :3001, rebuilding on change
	PORT=3001 $(API_NPM) run dev

dev-worker: $(API_DEPS) ## Start the worker, rebuilding on change
	$(API_NPM) run dev:worker

build: $(API_DEPS) $(WEB_DEPS) ## Build both apps
	$(API_NPM) run build
	$(WEB_NPM) run build

start: build ## Build, then run Next.js
	$(WEB_NPM) start

clean: ## Remove build and test output
	rm -rf $(API_DIR)/dist $(WEB_DIR)/.next $(WEB_DIR)/test-results $(WEB_DIR)/playwright-report

##@ Checks
check: lint test ## Everything CI runs: lint, tests, type check and the web build
	$(WEB_NPM) run build

test: $(API_DEPS) $(WEB_DEPS) ## API tests and the web type check
	$(API_NPM) test
	$(WEB_NPM) run typecheck

lint: $(ROOT_DEPS) ## Check formatting and lint (Biome)
	npx biome check .

format: $(ROOT_DEPS) ## Fix formatting and lint (Biome)
	npx biome check --write .

# Signs up a throwaway e2e-*@example.test account per run, then deletes those accounts and their scrapes.
e2e: cluster-guard $(WEB_DEPS) ## Browser tests against localhost:3000 (needs make run or make forward)
	cd $(WEB_DIR) && npx playwright install chromium >/dev/null
	@status=0; BASE_URL=$(API_URL) $(WEB_NPM) run e2e || status=$$?; \
	printf '%s\n' "DELETE FROM users WHERE email LIKE 'e2e-%@example.test';" | \
	  $(call pg,-i,psql -q -v ON_ERROR_STOP=1); \
	exit $$status

##@ Deployment (local clusters only; CONTEXT defaults to the current kubectl context)
deploy: ## Build and deploy without forwarding a port
	CONTEXT='$(CONTEXT)' ./deploy.sh

secrets: cluster-guard ## Apply credentials from k8s/secrets.local.yaml
	@test -f k8s/secrets.local.yaml || { printf 'Error: k8s/secrets.local.yaml not found.\nCopy k8s/secrets.local.yaml.example to k8s/secrets.local.yaml and add your Anthropic API key.\n' >&2; exit 1; }
	$(KUBECTL) apply -f k8s/secrets.local.yaml
	@printf '==> Secrets applied from k8s/secrets.local.yaml\n'

##@ Operations
status: cluster-guard ## Show the context, pods, services and volumes
	@printf 'Context: %s\n' '$(CONTEXT)'
	$(KUBECTL) get pods,svc,pvc

restart: cluster-guard ## Rolling-restart web, API and worker
	$(KUBECTL) rollout restart $(addprefix deployment/,$(APP_DEPLOYMENTS))
	@for d in $(APP_DEPLOYMENTS); do $(KUBECTL) rollout status deployment/$$d || exit 1; done

logs: cluster-guard ## Tail logs: SERVICE=web|api|worker|firecrawl|convert|db|storage
	$(if $(DEPLOYMENT_$(SERVICE)),,$(error SERVICE must be $(SERVICES)))
	$(KUBECTL) logs -f deployment/$(DEPLOYMENT_$(SERVICE))$(if $(CONTAINER_$(SERVICE)), -c $(CONTAINER_$(SERVICE)))

forward: cluster-guard ## Forward a port: SERVICE=web|api|firecrawl|convert|db|storage [LOCAL_PORT=...]
	$(if $(PORT_$(SERVICE)),,$(error SERVICE must be one with a port: web, api, firecrawl, convert, db or storage))
	$(KUBECTL) port-forward deployment/$(DEPLOYMENT_$(SERVICE)) $(LOCAL_PORT):$(PORT_$(SERVICE))

psql: cluster-guard ## Open a database shell
	$(call pg,-it,psql)

##@ Data
# Writes a pg_dump custom-format archive and a tarball of the RustFS volume (/data in
# k8s/data/rustfs.yaml), streamed from the pods. Each file is written under a temporary name and
# renamed once complete, so a failed run leaves no truncated backup behind.
backup: cluster-guard ## Dump the database and uploads to backups/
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
restore: cluster-guard ## Restore FILE=backups/nex-<stamp>.dump [RUSTFS_FILE=...] [DB=...] (asks first)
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

destroy: cluster-guard ## Delete the namespace, secrets and both volumes (asks first)
	@question() { \
	  printf 'This deletes namespace "%s" on context "%s": every pod, secret and both volumes,\n' '$(NAMESPACE)' '$(CONTEXT)'; \
	  printf 'postgres-data (accounts, scrapes, chats) and rustfs-data (uploads). It cannot be undone.\n'; \
	  printf 'Run make backup first to keep a copy.\nType the namespace name to confirm: '; \
	}; \
	$(call confirm,'$(NAMESPACE)',Aborted; nothing was deleted.)
	@printf '==> Tearing down Kubernetes namespace "%s" and all associated resources...\n' "$(NAMESPACE)"
	$(KUBECTL) delete namespace $(NAMESPACE) --ignore-not-found=true
	@printf '==> Namespace "%s" and all resources (pods, volumes, secrets) destroyed.\n' "$(NAMESPACE)"
