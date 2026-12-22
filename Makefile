SHELL := /bin/bash
.DEFAULT_GOAL := help

ifneq (,$(wildcard .env))
include .env
export
endif

COMPOSE := docker compose
PSQL := PGPASSWORD=$(POSTGRES_PASSWORD) psql -h $(POSTGRES_HOST) -p $(POSTGRES_PORT) -U $(POSTGRES_USER) -d $(POSTGRES_DB) -v ON_ERROR_STOP=1

.PHONY: help db-up db-down db-wait schema db-check

help:
	@echo "Targets:"
	@echo "  make db-up      Start PostgreSQL with PostGIS"
	@echo "  make db-down    Stop the database container"
	@echo "  make schema     Drop and recreate tables"
	@echo "  make db-check   Confirm PostGIS and expected tables"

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
