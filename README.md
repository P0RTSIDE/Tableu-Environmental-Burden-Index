# California Environmental Burden Index

Tract-level pipeline that combines environmental hazard, pollution proximity, demographic vulnerability, and health outcome data for California census tracts. The outputs are CSV and GeoJSON files for Tableau Public.

Central question: which California communities bear the most environmental burden, and which have the least capacity to cope with it?

## Current status

The database and schema are in place. Tract boundaries and the Phase 1 data layers are loaded in later steps.

## Requirements

- Docker with Compose
- Python 3.11 or later, for the ingestion steps that follow
- A Census Bureau API key, stored in `.env` as `CENSUS_API_KEY`

## Database setup

```bash
cp .env.example .env
make db-up
make schema
make db-check
```

PostgreSQL listens on port 55432 by default. The schema stores 2020 census tract geometries in EPSG:4326 and keeps a second copy in EPSG:3310 for distance and area. `GEOID` is an 11-character text key.

`make schema` drops and recreates the tables, so the step can be rerun from a clean state.

## Planned layers

1. 2020 TIGER/Line census tracts and counties
2. FEMA National Risk Index
3. ACS 5-year demographic indicators
4. CDC PLACES asthma and COPD
5. EPA TRI facility proximity
6. Component percentiles, cumulative burden score, validation, and Tableau exports

CalEnviroScreen 5.0 is the planned California benchmark. Asthma stays outside the burden score so the health comparison remains a test of the index.

## Repository layout

- `docker-compose.yml`: PostgreSQL with PostGIS
- `Makefile`: database and later pipeline steps
- `sql/`: schema, loads, features, scores, and validation
- `src/`: Python ingestion scripts
- `config/weights.yaml`: cumulative score weights
- `data/raw/`: downloaded source files, gitignored
- `data/processed/`: intermediate files
- `exports/`: Tableau-ready CSV and GeoJSON
