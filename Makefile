.PHONY: run stop logs fmt lint test e2e audit reset-data generate-api help \
	setup dev up down down-keep-db down-all status

# Playwright Docker image must match @playwright/test in flashcards/app/web/package.json.
PLAYWRIGHT_IMAGE ?= mcr.microsoft.com/playwright:v1.54.2-jammy
COMPOSE ?= docker compose
DB_SERVICE ?=
APP_SERVICES ?= api
-include local-config/Makefile
SERVER_HOST ?=
SERVER_PATH ?=

help:
	@echo "Furikaeri public copy"
	@echo "  make setup / make dev / make run"
	@echo "  make stop            - stop containers"
	@echo "  make down            - remove containers, keep SQLite volume"
	@echo "  make down-all CONFIRM=yes - remove containers and volumes"
	@echo "  make test / make lint / make e2e / make logs"

run:
	docker compose up --build

fmt:
	docker compose run --rm -v "$(PWD)/flashcards/app/api/app:/app/app:rw" api sh -c "python -m ruff format ."
	docker run --rm -v "$(PWD)/flashcards/app/web:/app" -w /app node:20-alpine sh -c "npm install --silent && npm run fmt"

lint:
	docker compose run --rm -v "$(PWD)/flashcards/app/api/app:/app/app:ro" -v "$(PWD)/flashcards/app/api/scripts:/app/scripts:ro" api sh -c "python -m ruff check ."
	docker run --rm -v "$(PWD)/flashcards/app/web:/app" -w /app node:20-alpine sh -c "npm install --silent && npm run lint"

test:
	docker compose run --rm -e TESTING=1 -e COVERAGE_FILE=/tmp/.coverage -v "$(PWD)/flashcards/app/api/app:/app/app:ro" api sh -c "pytest -q --cov=app --cov-report=term-missing"
	docker run --rm -v "$(PWD)/flashcards/app/web:/app" -w /app node:20-alpine sh -c "npm install --silent && npm test --silent"

# E2E: start the app container, then run Playwright on the compose network (http://api:8000).
e2e:
	docker compose up -d --build --wait
	@net=$$(docker inspect -f '{{range $$k, $$v := .NetworkSettings.Networks}}{{$$k}}{{end}}' $$(docker compose ps -q api) | awk '{print $$1}'); \
	docker run --rm \
		--network "$$net" \
		-e PLAYWRIGHT_BASE_URL=$${PLAYWRIGHT_BASE_URL:-http://api:8000} \
		-e CI \
		-v "$(PWD)/flashcards/app/web:/work" \
		-w /work \
		$(PLAYWRIGHT_IMAGE) \
		bash -lc "npm ci && npx playwright test"

# Regenerate web OpenAPI types from the running compose API (http://localhost:8000/openapi.json).
# Requires: make run (or docker compose up -d --wait). Commits src/api/openapi.json + generated.ts.
generate-api:
	docker compose up -d --wait
	docker run --rm --add-host=host.docker.internal:host-gateway \
		-e OPENAPI_URL=$${OPENAPI_URL:-http://host.docker.internal:8000/openapi.json} \
		-v "$(PWD)/flashcards/app/web:/app" -w /app \
		node:20-alpine sh -c "npm install --silent && npm run generate:api"

audit:
	docker compose run --rm -v "$(PWD)/flashcards/app/api/app:/app/app:ro" api sh -c "sh scripts/audit.sh"
	docker run --rm -v "$(PWD)/flashcards/app/web:/app" -w /app node:20-alpine sh -c "npm install --silent && sh scripts/audit.sh"

reset-data:
	docker compose run --rm api python scripts/reset_data.py

# Compose lifecycle. COMPOSE, SERVER_HOST, and SERVER_PATH are set above.
# Optional: DB_SERVICE, APP_SERVICES, RSYNC_EXCLUDES.

.PHONY: setup dev up stop down down-keep-db down-all logs status \
	server-sync server-sync-dry server-up server-down server-status server-logs

setup: ## Create local-config/.env and local-config/Makefile when missing
	@mkdir -p local-config
	@chmod 700 local-config
	@if [ ! -f local-config/Makefile ]; then \
		printf '%s\n' \
			'# Local deploy settings. Gitignored.' \
			'SERVER_HOST ?=' \
			'SERVER_PATH ?=' \
			> local-config/Makefile; \
		echo "created local-config/Makefile; set SERVER_HOST and SERVER_PATH"; \
	fi
	@if [ -f .env.example ] && [ ! -f local-config/.env ]; then \
		cp .env.example local-config/.env; \
		chmod 600 local-config/.env; \
		echo "created local-config/.env from .env.example; fill in secrets"; \
	elif [ -f local-config/.env ]; then \
		chmod 600 local-config/.env; \
		echo "local-config/.env already present"; \
	else \
		echo "no .env.example; skip env setup"; \
	fi
	@if [ -f local-config/.env ]; then \
		if [ -L .env ]; then rm -f .env; fi; \
		if [ -e .env ]; then \
			if [ .env -ef local-config/.env ]; then :; \
			else echo "keeping existing root .env"; fi; \
		else \
			ln local-config/.env .env; \
			echo "linked .env to local-config/.env"; \
		fi; \
	fi

dev: setup ## Build and start the stack locally
	$(COMPOSE) up -d --build
	@$(COMPOSE) ps

up: ## Start existing containers without rebuilding
	$(COMPOSE) up -d

stop: ## Stop containers and keep them for a fast restart
	$(COMPOSE) stop

down-keep-db: ## Remove app containers; leave the database running when DB_SERVICE is set
	@if [ -n "$(DB_SERVICE)" ]; then \
		$(COMPOSE) stop $(APP_SERVICES); \
		$(COMPOSE) rm -f $(APP_SERVICES); \
		$(COMPOSE) up -d $(DB_SERVICE); \
		echo "database service $(DB_SERVICE) is still running"; \
	else \
		$(COMPOSE) down; \
		echo "no DB_SERVICE set; removed containers and kept volumes"; \
	fi

down: ## Stop and remove containers; keep volumes (databases survive)
	$(COMPOSE) down --remove-orphans

down-all: ## Remove containers and volumes. Requires CONFIRM=yes
	@if [ "$(CONFIRM)" != "yes" ]; then \
		echo "This deletes volumes, including databases."; \
		echo "Re-run: make down-all CONFIRM=yes"; \
		exit 1; \
	fi
	$(COMPOSE) down -v --remove-orphans

logs: ## Follow container logs
	$(COMPOSE) logs -f --tail=200

status: ## Show container status
	$(COMPOSE) ps

server-sync: ## Rsync this tree to SERVER_HOST:SERVER_PATH (no .git, no .env, no data)
	@test -n "$(SERVER_HOST)" && test -n "$(SERVER_PATH)" || { \
		echo "Set SERVER_HOST and SERVER_PATH"; exit 1; }
	rsync -az \
		--exclude '.git/' \
		--exclude 'local-config/' \
		--exclude '.env' \
		--include '.env.example' \
		--exclude '.env.*' \
		--exclude 'data/' \
		--exclude 'node_modules/' \
		--exclude '.venv/' \
		$(RSYNC_EXCLUDES) \
		./ "$(SERVER_HOST):$(SERVER_PATH)/"

server-sync-dry: ## Dry-run of server-sync
	@test -n "$(SERVER_HOST)" && test -n "$(SERVER_PATH)" || { \
		echo "Set SERVER_HOST and SERVER_PATH"; exit 1; }
	rsync -azn --itemize-changes \
		--exclude '.git/' \
		--exclude 'local-config/' \
		--exclude '.env' \
		--include '.env.example' \
		--exclude '.env.*' \
		--exclude 'data/' \
		--exclude 'node_modules/' \
		--exclude '.venv/' \
		$(RSYNC_EXCLUDES) \
		./ "$(SERVER_HOST):$(SERVER_PATH)/"

server-up: server-sync ## Sync, then build and start on the server
	ssh "$(SERVER_HOST)" "cd '$(SERVER_PATH)' && docker compose up -d --build"

server-down: ## Stop and remove containers on the server; keep volumes
	@test -n "$(SERVER_HOST)" && test -n "$(SERVER_PATH)" || { \
		echo "Set SERVER_HOST and SERVER_PATH"; exit 1; }
	ssh "$(SERVER_HOST)" "cd '$(SERVER_PATH)' && docker compose down --remove-orphans"

server-status: ## Compose status on the server
	@test -n "$(SERVER_HOST)" && test -n "$(SERVER_PATH)" || { \
		echo "Set SERVER_HOST and SERVER_PATH"; exit 1; }
	ssh "$(SERVER_HOST)" "cd '$(SERVER_PATH)' && docker compose ps"

server-logs: ## Last 200 log lines on the server
	@test -n "$(SERVER_HOST)" && test -n "$(SERVER_PATH)" || { \
		echo "Set SERVER_HOST and SERVER_PATH"; exit 1; }
	ssh "$(SERVER_HOST)" "cd '$(SERVER_PATH)' && docker compose logs --tail=200"
