APP_DIR := apps/api
WEB_DIR := apps/web
WEB_NPM := npm --prefix $(WEB_DIR)
WEB_IMAGE ?= nex-scraper-web:0.1.0
NPM := npm --prefix $(APP_DIR)
NAMESPACE ?= nex-scraper
IMAGE ?= nex-scraper-api:0.1.0
SERVICE ?= web
API_URL ?= http://localhost:3000
API_KEY ?=

DEPLOYMENT_web := nex-web
DEPLOYMENT_api := nestjs-api
DEPLOYMENT_worker := scraper-worker
DEPLOYMENT_firecrawl := firecrawl-api
DEPLOYMENT_db := postgres
PORT_web := 3000
PORT_api := 3000
PORT_firecrawl := 3002
PORT_db := 5432
LOCAL_PORT ?= $(PORT_$(SERVICE))

.DEFAULT_GOAL := help
.PHONY: help run key install dev dev-api dev-worker build start clean test e2e image deploy status restart logs forward psql scrape upgrade-firecrawl destroy secrets

help:
	@printf '%s\n' \
	  'Quick start' \
	  '  make run                 Build, deploy and open localhost:3000' \
	  '  make scrape URL=...      Submit a scrape (key read from Kubernetes)' \
	  '  make key                 Show the API key' \
	  '' 'Local development' \
	  '  make install             Install locked dependencies' \
	  '  make dev                 Start Next.js (API at localhost:3001)' \
	  '  make dev-api             Start the API on localhost:3001' \
	  '  make dev-worker          Start the worker in watch mode' \
	  '  make build / start       Build both apps / run Next.js' \
	  '  make clean               Remove build output' \
	  '' 'Checks' \
	  '  make test                Run focused tests' \
	  '  make e2e                 Run isolated end-to-end checks (Docker)' \
	  '' 'Deployment' \
	  '  make secrets             Apply credentials from k8s/secrets.local.yaml' \
	  '  make image               Build image (IMAGE=name:tag)' \
	  '  make deploy              Deploy the stack to Kubernetes' \
	  '  make upgrade-firecrawl   Update the existing Firecrawl release' \
	  '' 'Operations (NAMESPACE=nex-scraper)' \
	  '  make status / restart    Inspect / restart the application' \
	  '  make logs SERVICE=web|api|worker|firecrawl|db' \
	  '  make forward SERVICE=web|api|firecrawl|db [LOCAL_PORT=...]' \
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

e2e: $(APP_DIR)/node_modules/.package-lock.json $(WEB_DIR)/node_modules/.package-lock.json
	./e2e/e2e.sh

image:
	docker build -t $(IMAGE) $(APP_DIR)
	docker build -t $(WEB_IMAGE) $(WEB_DIR)

run:
	./deploy.sh run

key:
	@kubectl -n $(NAMESPACE) get secret api-auth -o go-template='{{index .data "API_KEY" | base64decode}}{{"\n"}}'

secrets:
	@if [ ! -f k8s/secrets.local.yaml ]; then \
	  printf 'Error: k8s/secrets.local.yaml not found.\nCopy k8s/secrets.local.yaml.example to k8s/secrets.local.yaml and add your keys.\n' >&2; \
	  exit 1; \
	fi
	kubectl apply -f k8s/secrets.local.yaml
	@printf '==> Secrets applied from k8s/secrets.local.yaml\n'

deploy:
	./deploy.sh

upgrade-firecrawl:
	helm upgrade --install firecrawl .firecrawl-chart/examples/kubernetes/firecrawl-helm -n $(NAMESPACE) -f k8s/firecrawl-values.yaml --wait --timeout 20m

status:
	kubectl config current-context
	kubectl -n $(NAMESPACE) get pods,svc,pvc

restart:
	kubectl -n $(NAMESPACE) rollout restart deployment/nestjs-api deployment/scraper-worker deployment/nex-web
	kubectl -n $(NAMESPACE) rollout status deployment/nestjs-api
	kubectl -n $(NAMESPACE) rollout status deployment/scraper-worker
	kubectl -n $(NAMESPACE) rollout status deployment/nex-web

logs:
	$(if $(DEPLOYMENT_$(SERVICE)),,$(error SERVICE must be web, api, worker, firecrawl or db))
	kubectl -n $(NAMESPACE) logs -f deployment/$(DEPLOYMENT_$(SERVICE))

forward:
	$(if $(PORT_$(SERVICE)),,$(error SERVICE must be web, api, firecrawl or db))
	kubectl -n $(NAMESPACE) port-forward svc/$(DEPLOYMENT_$(SERVICE)) $(LOCAL_PORT):$(PORT_$(SERVICE))

psql:
	kubectl -n $(NAMESPACE) exec -it deployment/postgres -- psql -U postgres -d nex_scraper

destroy:
	@printf '==> Tearing down Kubernetes namespace "%s" and all associated resources...\n' "$(NAMESPACE)"
	-helm uninstall firecrawl -n $(NAMESPACE) 2>/dev/null || true
	kubectl delete namespace $(NAMESPACE) --ignore-not-found=true
	@printf '==> Namespace "%s" and all resources (pods, volumes, secrets) destroyed.\n' "$(NAMESPACE)"

scrape: export REQUEST_URL := $(value URL)
scrape: export REQUEST_API_KEY := $(value API_KEY)
scrape: export REQUEST_API_URL := $(value API_URL)
scrape:
	$(if $(strip $(value URL)),,$(error URL is required, e.g. make scrape URL=https://example.com))
	@if [ -z "$$REQUEST_API_KEY" ]; then \
	  REQUEST_API_KEY=$$(kubectl -n $(NAMESPACE) get secret api-auth -o go-template='{{index .data "API_KEY" | base64decode}}') || exit 1; \
	fi; \
	node -e 'process.stdout.write(JSON.stringify({url: process.env.REQUEST_URL}))' | \
	  curl --fail-with-body --silent --show-error --request POST "$${REQUEST_API_URL%/}/api/scrape" \
	    --header 'Content-Type: application/json' --header "Authorization: Bearer $$REQUEST_API_KEY" \
	    --data-binary @- --write-out '\n'
