# Thin wrappers around npm scripts, so everything also works without make (e.g. on Windows).
.PHONY: setup dev down seed train eval sim test lint format

setup:
	npm ci
	cd services/forecast && uv sync

dev:
	npm run infra:up

down:
	npm run infra:down

seed:
	npm run seed

train:
	npm run forecast:train

eval:
	npm run forecast:eval

# Needs ANTHROPIC_API_KEY. Runs on its own database.
sim:
	npm run eval:up
	npm run eval:sim
	npm run eval:down

test:
	npm test
	npm run forecast:test

lint:
	npm run lint
	npm run typecheck
	npm run forecast:lint

format:
	npm run format
	cd services/forecast && uv run ruff check --fix && uv run ruff format
