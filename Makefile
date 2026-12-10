APP_DIR := apps/api
WEB_DIR := apps/web
WEB_NPM := npm --prefix $(WEB_DIR)
WEB_IMAGE ?= nex-scraper-web:0.1.0
NPM := npm --prefix $(APP_DIR)
NAMESPACE ?= nex-scraper
IMAGE ?= nex-scraper-api:0.1.0
SERVICE ?= web
API_URL ?= http://localhost:3000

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
.PHONY: help run install dev dev-api dev-worker build start clean test e2e lint format image deploy status restart logs forward psql scrape destroy secrets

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
	  '' 'Operations (NAMESPACE=nex-scraper)' \
	  '  make status / restart    Inspect / restart the application' \
	  '  make logs SERVICE=web|api|worker|firecrawl|db|storage' \
	  '  make forward SERVICE=web|api|firecrawl|db|storage [LOCAL_PORT=...]' \
	  '  make psql                Open a database shell' \
	  '  make destroy             Teardown Kubernetes namespace, secrets and volumes'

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
e2e: $(WEB_DIR)/node_modules/.package-lock.json
	cd $(WEB_DIR) && npx playwright install chromium >/dev/null
	@status=0; BASE_URL=$(API_URL) $(WEB_NPM) run e2e || status=$$?; \
	kubectl -n $(NAMESPACE) exec deployment/postgres -- psql -U postgres -d nex_scraper -qc \
	  "DELETE FROM users WHERE email LIKE 'e2e-%@example.test'"; \
	exit $$status

image:
	docker build -t $(IMAGE) -f $(APP_DIR)/Dockerfile .
	docker build -t $(WEB_IMAGE) -f $(WEB_DIR)/Dockerfile .

run:
	./deploy.sh run

secrets:
	@if [ ! -f k8s/secrets.local.yaml ]; then \
	  printf 'Error: k8s/secrets.local.yaml not found.\nCopy k8s/secrets.local.yaml.example to k8s/secrets.local.yaml and add your Anthropic API key.\n' >&2; \
	  exit 1; \
	fi
	kubectl apply -f k8s/secrets.local.yaml
	@printf '==> Secrets applied from k8s/secrets.local.yaml\n'

deploy:
	./deploy.sh

status:
	kubectl config current-context
	kubectl -n $(NAMESPACE) get pods,svc,pvc

restart:
	kubectl -n $(NAMESPACE) rollout restart deployment/nestjs-api deployment/scraper-worker deployment/nex-web
	kubectl -n $(NAMESPACE) rollout status deployment/nestjs-api
	kubectl -n $(NAMESPACE) rollout status deployment/scraper-worker
	kubectl -n $(NAMESPACE) rollout status deployment/nex-web

logs:
	$(if $(DEPLOYMENT_$(SERVICE)),,$(error SERVICE must be web, api, worker, firecrawl, db or storage))
	kubectl -n $(NAMESPACE) logs -f deployment/$(DEPLOYMENT_$(SERVICE))$(if $(CONTAINER_$(SERVICE)), -c $(CONTAINER_$(SERVICE)))

forward:
	$(if $(PORT_$(SERVICE)),,$(error SERVICE must be web, api, firecrawl, db or storage))
	kubectl -n $(NAMESPACE) port-forward deployment/$(DEPLOYMENT_$(SERVICE)) $(LOCAL_PORT):$(PORT_$(SERVICE))

psql:
	kubectl -n $(NAMESPACE) exec -it deployment/postgres -- psql -U postgres -d nex_scraper

destroy:
	@printf '==> Tearing down Kubernetes namespace "%s" and all associated resources...\n' "$(NAMESPACE)"
	kubectl delete namespace $(NAMESPACE) --ignore-not-found=true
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
