# =============================================================================
# nex-scraper — everyday operator commands
#
# First time:   make install && cp apps/api/.env.example apps/api/.env
# Full deploy:  make deploy
# Everything:   make help
# =============================================================================
NAMESPACE ?= nex-scraper
APP_DIR   := apps/api
IMAGE     ?= nex-scraper-api
TAG       ?= 0.1.0
API_KEY ?= CHANGE_ME_API_KEY
FIRECRAWL_RELEASE ?= firecrawl
CHART_DIR ?= .firecrawl-chart/examples/kubernetes/firecrawl-helm

.DEFAULT_GOAL := help
.PHONY: help install dev dev-worker build start clean image test e2e deploy \
        upgrade-firecrawl status restart logs logs-worker \
        logs-firecrawl port-forward-api port-forward-firecrawl port-forward-db psql scrape

help: ## List available commands with descriptions
	@grep -E '^[a-zA-Z0-9_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "  \033[36m%-24s\033[0m %s\n", $$1, $$2}'

# --- Local development (apps/api) ----------------------------------------------
install: ## Install app dependencies
	cd $(APP_DIR) && npm ci

dev: ## Run the API in watch mode (needs apps/api/.env)
	cd $(APP_DIR) && npm run dev

build: ## Compile the app (tsc -> apps/api/dist)
	cd $(APP_DIR) && npm run build

start: ## Run the compiled app
	cd $(APP_DIR) && npm start

clean: ## Remove the build output
	rm -rf $(APP_DIR)/dist

dev-worker: ## Run the worker in watch mode (needs apps/api/.env)
	cd $(APP_DIR) && npm run dev:worker

# --- Container ---------------------------------------------------------------
image: ## Build the platform image — API + worker entrypoints (IMAGE=... TAG=...)
	docker build -t $(IMAGE):$(TAG) $(APP_DIR)

test: ## Build and run focused tests
	cd $(APP_DIR) && npm test

e2e: ## Run the end-to-end suite against mocks (needs Docker)
	./e2e/e2e.sh

# --- Kubernetes stack ---------------------------------------------------------
deploy: ## One-shot deploy of the whole stack (./deploy.sh)
	./deploy.sh

upgrade-firecrawl: ## Re-apply Firecrawl Helm values (requires cloned chart)
	helm upgrade --install $(FIRECRAWL_RELEASE) $(CHART_DIR) -n $(NAMESPACE) -f k8s/firecrawl-values.yaml

status: ## Show kubectl context + all stack resources in the namespace
	@echo "kubectl context: $$(kubectl config current-context)"
	kubectl get pods,svc,pvc,secrets -n $(NAMESPACE)

restart: ## Rolling-restart the API + worker deployments
	kubectl rollout restart deployment/nestjs-api deployment/scraper-worker -n $(NAMESPACE)
	kubectl rollout status deployment/nestjs-api -n $(NAMESPACE)
	kubectl rollout status deployment/scraper-worker -n $(NAMESPACE)

logs: ## Follow the NestJS API logs
	kubectl logs -f deployment/nestjs-api -n $(NAMESPACE)

logs-worker: ## Follow the scraper worker logs
	kubectl logs -f deployment/scraper-worker -n $(NAMESPACE)

logs-firecrawl: ## Follow the Firecrawl API logs
	kubectl logs -f deployment/$(FIRECRAWL_RELEASE)-api -n $(NAMESPACE)

port-forward-api: ## Forward localhost:3000 -> nestjs-api:3000
	kubectl -n $(NAMESPACE) port-forward svc/nestjs-api 3000:3000

port-forward-firecrawl: ## Forward localhost:3002 -> firecrawl-api:3002
	kubectl -n $(NAMESPACE) port-forward svc/$(FIRECRAWL_RELEASE)-api 3002:3002

port-forward-db: ## Forward PostgreSQL to localhost:5432 for local development
	kubectl -n $(NAMESPACE) port-forward svc/postgres 5432:5432

psql: ## Open a psql shell inside the Postgres pod
	kubectl -n $(NAMESPACE) exec -it deployment/postgres -- psql -U postgres -d nex_scraper

scrape: ## POST to /api/scrape (API on :3000) — e.g. make scrape URL=https://example.com API_KEY=my-key
ifndef URL
	$(error URL is required, e.g. make scrape URL=https://example.com)
endif
	@curl -s -X POST "http://localhost:3000/api/scrape" -H 'content-type: application/json' -H "authorization: Bearer $(API_KEY)" -d "{\"url\":\"$(URL)\"}" -w '\n'
