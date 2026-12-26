SHELL := /bin/bash
.DEFAULT_GOAL := help

ifneq (,$(wildcard .env))
include .env
export
endif

COMPOSE := docker compose
PSQL := PGPASSWORD=$(POSTGRES_PASSWORD) psql -h $(POSTGRES_HOST) -p $(POSTGRES_PORT) -U $(POSTGRES_USER) -d $(POSTGRES_DB) -v ON_ERROR_STOP=1

VENV := .venv
PYTHON := $(VENV)/bin/python
PIP := $(VENV)/bin/pip

.PHONY: help db-up db-down db-wait schema db-check venv tracts nri acs places tri ces aq fire scores export dashboard all

help:
	@echo "Targets:"
	@echo "  make db-up      Start PostgreSQL with PostGIS"
	@echo "  make db-down    Stop the database container"
	@echo "  make schema     Drop and recreate tables"
	@echo "  make db-check   Confirm PostGIS and expected tables"
	@echo "  make venv       Create the Python environment"
	@echo "  make tracts     Load 2020 tract and county boundaries"
	@echo "  make nri        Load FEMA National Risk Index tract attributes"
	@echo "  make acs        Load ACS 5-year tract estimates"
	@echo "  make places     Load CDC PLACES asthma and COPD estimates"
	@echo "  make tri        Load EPA TRI facilities and tract proximity measures"
	@echo "  make ces        Load and validate CalEnviroScreen 5.0 benchmark scores"
	@echo "  make aq         Load tract PM2.5 and ozone values"
	@echo "  make fire       Load 2025 fire detections and smoke days"
	@echo "  make scores     Build features, percentiles, and cumulative scores"
	@echo "  make export     Write Tableau CSV and GeoJSON files"
	@echo "  make dashboard  Copy the Tableau exports into the dashboard data folder"
	@echo "  make all        Rebuild the database, scores, Tableau exports, and dashboard data"

db-up:
	@test -f .env || (echo "Copy .env.example to .env before starting the database." && exit 1)
	$(COMPOSE) up -d
	$(MAKE) db-wait

db-down:
	$(COMPOSE) down

db-wait:
	@echo "Waiting for PostgreSQL..."
	@for i in $$(seq 1 40); do \
		if $(COMPOSE) exec -T db pg_isready -U $(POSTGRES_USER) -d $(POSTGRES_DB) >/dev/null 2>&1; then \
			echo "PostgreSQL is ready."; \
			exit 0; \
		fi; \
		sleep 2; \
	done; \
	echo "PostgreSQL did not become ready."; \
	exit 1

schema: db-wait
	$(PSQL) -f sql/01_schema.sql

db-check: db-wait
	$(PSQL) -c "SELECT postgis_full_version();"
	$(PSQL) -c "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;"

venv:
	python3 -m venv $(VENV)
	$(PIP) install -r requirements.txt

tracts: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_tracts.py
	$(PSQL) -f sql/02_validate_tracts.sql
	$(PYTHON) src/check_tract_validation.py

nri: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_nri.py
	$(PSQL) -f sql/03_validate_nri.sql
	$(PYTHON) src/check_nri_validation.py

acs: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_acs.py
	$(PSQL) -f sql/04_validate_acs.sql
	$(PYTHON) src/check_acs_validation.py

places: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_places.py
	$(PSQL) -f sql/05_validate_places.sql
	$(PYTHON) src/check_places_validation.py

tri: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_tri.py
	$(PSQL) -f sql/06_validate_tri.sql
	$(PYTHON) src/check_tri_validation.py

ces: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_ces.py
	$(PSQL) -f sql/12_validate_ces.sql
	$(PYTHON) src/check_ces_validation.py

aq: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_aq.py
	$(PSQL) -f sql/10_validate_aq.sql
	$(PYTHON) src/check_aq_validation.py

fire: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/load_fire.py
	$(PSQL) -f sql/11_validate_fire.sql
	$(PYTHON) src/check_fire_validation.py

scores: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/run_scores.py
	$(PSQL) -f sql/09_validate_scores.sql
	$(PYTHON) src/check_score_validation.py

export: db-wait
	@test -x $(PYTHON) || (echo "Create the virtualenv with make venv." && exit 1)
	$(PYTHON) src/export_tableau.py

dashboard: export
	mkdir -p dashboard/public/data
	cp exports/tract_burden.csv dashboard/public/data/tract_burden.csv
	cp exports/tract_boundaries.geojson dashboard/public/data/tract_boundaries.geojson
	cp exports/tri_facilities.csv dashboard/public/data/tri_facilities.csv
	test -f dashboard/public/data/sb535_dac_2026.csv

all: db-up schema venv tracts nri acs places tri ces aq fire scores export dashboard
