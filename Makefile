PYTHON ?= python3
PY := .venv/bin/python

.PHONY: install migrate dev test lint format typecheck coverage demo verify

install:
	$(PYTHON) -c 'import sys; assert sys.version_info >= (3, 12), "Python 3.12+ required"'
	$(PYTHON) -m venv .venv
	$(PY) -m pip install -r requirements-dev.txt
	$(PY) -m pip check

migrate:
	$(PY) -m alembic upgrade head

dev: migrate
	$(PY) -m uvicorn backend.app:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log

.PHONY: dev-demo
dev-demo:
	AEGIS_DB_PATH=data/demo_aegismesh.sqlite3 $(PY) -m uvicorn backend.app:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log

test:
	$(PY) -m pytest -q

lint:
	$(PY) -m ruff check .
	$(PY) -m ruff format --check .

format:
	$(PY) -m ruff check --fix .
	$(PY) -m ruff format .

typecheck:
	$(PY) -m mypy

coverage:
	$(PY) -m pytest -q --cov=backend --cov-report=term-missing --cov-report=xml:artifacts/coverage.xml

demo:
	$(PY) -m scripts.demo_phase1

verify:
	$(PY) -m scripts.verify_phase1

.PHONY: demo-phase1 demo-phase2 test-phase2 verify-phase2
demo-phase1: demo

demo-phase2:
	$(PY) -m scripts.demo_phase2

test-phase2:
	$(PY) -m pytest -q tests/phase2

verify-phase2: verify
	$(PY) -m scripts.demo_phase2

.PHONY: demo-phase3 test-phase3 verify-phase3
demo-phase3:
	$(PY) -m scripts.demo_phase3

test-phase3:
	$(PY) -m pytest -q tests/phase3

verify-phase3: verify-phase2
	$(PY) -m scripts.demo_phase3

.PHONY: demo-phase4 test-phase4 verify-phase4
demo-phase4:
	$(PY) -m scripts.demo_phase4

test-phase4:
	$(PY) -m pytest -q tests/phase4

verify-phase4: verify-phase3
	$(PY) -m scripts.demo_phase4

.PHONY: install-ui dev-ui build-ui test-ui verify-phase5
install-ui:
	cd frontend && npm install --no-audit --no-fund

dev-ui:
	cd frontend && npm run dev

build-ui:
	cd frontend && npm run build

test-ui:
	cd frontend && npm run typecheck && npm run lint && npm test

verify-phase5: verify-phase4 test-ui build-ui

.PHONY: test-phase6 security-suite bench-phase6 reset-demo demo-live verify-phase6
test-phase6:
	$(PY) -m pytest -q tests/phase6

security-suite:
	$(PY) -m scripts.run_attacks

bench-phase6:
	$(PY) -m scripts.bench_phase6

reset-demo:
	$(PY) -m scripts.reset_demo

demo-live:
	$(PY) -m scripts.live_demo_audit

verify-phase6: verify-phase5 test-phase6 security-suite bench-phase6
