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
