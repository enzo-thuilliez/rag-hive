.DEFAULT_GOAL := help

.PHONY: help check install dev dev-backend dev-frontend lint fmt typecheck test build audit diagram schema corpus bench planner-gap review overlap

DOC ?= msci-gimi-methodology

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

check: lint typecheck test build diagram audit ## Everything CI checks: run before every PR (audit needs the network)

install: ## Install backend + frontend dependencies and the git hooks
	cd backend && uv sync
	cd frontend && pnpm install
	uv run --project backend pre-commit install

dev: ## Run backend (with reload) and frontend dev servers together
	$(MAKE) -j2 dev-backend dev-frontend

dev-backend: ## Run the FastAPI backend with auto-reload
	cd backend && BACKEND_RELOAD=true uv run python -m rag_hive

dev-frontend: ## Run the Vite dev server
	cd frontend && pnpm run dev

lint: ## Lint and check formatting (ruff, eslint, prettier)
	cd backend && uv run ruff check . && uv run ruff format --check .
	cd frontend && pnpm run lint && pnpm run format:check

fmt: ## Auto-format everything (writes changes)
	cd backend && uv run ruff check --fix . && uv run ruff format .
	cd frontend && pnpm run format

typecheck: ## Type-check (mypy --strict, tsc)
	cd backend && uv run mypy
	cd frontend && pnpm run typecheck

test: ## Run all tests (pytest, vitest)
	cd backend && uv run pytest
	cd frontend && pnpm test

build: ## Build the frontend for production
	cd frontend && pnpm run build

diagram: ## Check that the README diagram matches the code
	python3 .github/scripts/check-diagram.py README.md

audit: ## Look for known vulnerabilities in the dependencies (needs the network)
	.github/scripts/audit-backend.sh
	cd frontend && pnpm audit --prod --audit-level high

schema: ## Export the backend wire schema to frontend/src/api/schema.json
	cd backend && uv run python -m rag_hive.schema

corpus: ## Download the corpus PDFs to data/corpus/raw/ and verify their sha256
	cd backend && uv run python -m rag_hive.corpus

bench: ## Benchmark the pipelines on one or more documents: make bench DOC="<id> <id>" ARGS="--retriever bm25"
	cd backend && uv run python -m rag_hive.benchmark $(DOC) $(ARGS)

planner-gap: ## Compare the Planner with random grids: make planner-gap RESULTS=<results.json> RUNS="<run id>..."
	cd backend && uv run python -m rag_hive.benchmark.planner_gap $(abspath $(RESULTS)) $(RUNS)

review: ## Ask the local LLM to check a golden set against its PDF: make review DOC=<id>
	cd backend && uv run python -m rag_hive.evaluation.review $(DOC)

overlap: ## Show how much golden questions reuse the words of their passages: make overlap ARGS="--list 0.6"
	cd backend && uv run python -m rag_hive.evaluation.overlap $(ARGS)
