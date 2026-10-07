APP_DIR := apps/api
NPM := npm --prefix $(APP_DIR)
NAMESPACE ?= nex-scraper
IMAGE ?= nex-scraper-api:0.1.0
SERVICE ?= api
API_URL ?= http://localhost:3000
API_KEY ?=

DEPLOYMENT_api := nestjs-api
DEPLOYMENT_worker := scraper-worker
DEPLOYMENT_firecrawl := firecrawl-api
DEPLOYMENT_db := postgres
PORT_api := 3000
PORT_firecrawl := 3002
PORT_db := 5432
LOCAL_PORT ?= $(PORT_$(SERVICE))

.DEFAULT_GOAL := help
.PHONY: help run key install dev dev-worker build start clean test e2e image deploy status restart logs forward psql scrape upgrade-firecrawl

help:
	@printf '%s\n' \
	  'Quick start' \
	  '  make run                 Build, deploy and open localhost:3000' \
	  '  make scrape URL=...      Submit a scrape (key read from Kubernetes)' \
	  '  make key                 Show the API key' \
	  '' 'Local development' \
	  '  make install             Install locked dependencies' \
	  '  make dev                 Start the API in watch mode' \
	  '  make dev-worker          Start the worker in watch mode' \
	  '  make build / start       Compile / run the API' \
	  '  make clean               Remove build output' \
	  '' 'Checks' \
	  '  make test                Run focused tests' \
	  '  make e2e                 Run isolated end-to-end checks (Docker)' \
	  '  make scrape URL=... API_KEY=...  Submit a scrape (API_URL optional)' \
	  '' 'Deployment' \
	  '  make image               Build image (IMAGE=name:tag)' \
	  '  make deploy              Deploy the stack to Kubernetes' \
	  '  make upgrade-firecrawl   Update the existing Firecrawl release' \
	  '' 'Operations (NAMESPACE=nex-scraper)' \
	  '  make status / restart    Inspect / restart the application' \
	  '  make logs SERVICE=api|worker|firecrawl|db' \
	  '  make forward SERVICE=api|firecrawl|db [LOCAL_PORT=...]' \
	  '  make psql                Open a database shell'

install:
	$(NPM) ci

$(APP_DIR)/node_modules/.package-lock.json: $(APP_DIR)/package.json $(APP_DIR)/package-lock.json
	$(NPM) ci

dev: $(APP_DIR)/node_modules/.package-lock.json
	$(NPM) run dev

dev-worker: $(APP_DIR)/node_modules/.package-lock.json
	$(NPM) run dev:worker

build: $(APP_DIR)/node_modules/.package-lock.json
	$(NPM) run build

start: build
	$(NPM) start

clean:
	rm -rf $(APP_DIR)/dist

test: $(APP_DIR)/node_modules/.package-lock.json
	$(NPM) test

e2e:
	./e2e/e2e.sh

image:
	docker build -t $(IMAGE) $(APP_DIR)

run:
	./deploy.sh run

key:
	@kubectl -n $(NAMESPACE) get secret api-auth -o go-template='{{index .data "API_KEY" | base64decode}}{{"\n"}}'

deploy:
	./deploy.sh

upgrade-firecrawl:
	helm upgrade --install firecrawl .firecrawl-chart/examples/kubernetes/firecrawl-helm -n $(NAMESPACE) -f k8s/firecrawl-values.yaml --wait --timeout 20m

status:
	kubectl config current-context
	kubectl -n $(NAMESPACE) get pods,svc,pvc

restart:
	kubectl -n $(NAMESPACE) rollout restart deployment/nestjs-api deployment/scraper-worker
	kubectl -n $(NAMESPACE) rollout status deployment/nestjs-api
	kubectl -n $(NAMESPACE) rollout status deployment/scraper-worker

logs:
	$(if $(DEPLOYMENT_$(SERVICE)),,$(error SERVICE must be api, worker, firecrawl or db))
	kubectl -n $(NAMESPACE) logs -f deployment/$(DEPLOYMENT_$(SERVICE))

forward:
	$(if $(PORT_$(SERVICE)),,$(error SERVICE must be api, firecrawl or db))
	kubectl -n $(NAMESPACE) port-forward svc/$(DEPLOYMENT_$(SERVICE)) $(LOCAL_PORT):$(PORT_$(SERVICE))

psql:
	kubectl -n $(NAMESPACE) exec -it deployment/postgres -- psql -U postgres -d nex_scraper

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
