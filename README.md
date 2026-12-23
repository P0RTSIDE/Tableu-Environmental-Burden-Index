# California Environmental Burden Index

Tract-level pipeline that combines environmental hazard, pollution proximity, demographic vulnerability, and health outcome data for California census tracts. The outputs are CSV and GeoJSON files for Tableau Public.

Central question: which California communities bear the most environmental burden, and which have the least capacity to cope with it?

## Current status

The database, schema, 2020 tract and county boundaries, and FEMA National Risk Index tract attributes are in place. ACS, CDC PLACES, and TRI are loaded in later steps.

## Requirements

- Docker with Compose
- Python 3.11 or later
- GDAL, GEOS, and PROJ for reading Census shapefiles
- A Census Bureau API key, stored in `.env` as `CENSUS_API_KEY`, needed at the ACS step

## Setup

```bash
cp .env.example .env
make db-up
make schema
make venv
make tracts
make nri
```

`make all` starts the database, recreates the schema, installs Python packages, and loads the tract boundaries and National Risk Index attributes.

PostgreSQL listens on port 55432 by default. The schema stores 2020 census tract geometries in EPSG:4326 and keeps a second copy in EPSG:3310 for distance and area. `GEOID` is an 11-character text key.

`make schema` drops and recreates the tables, so the step can be rerun from a clean state. `make tracts` replaces the county and tract rows and can be rerun without editing the source files by hand.

## Tract boundaries

Unit of analysis: 2020 California census tracts, state FIPS 06.

| Source | Vintage | File | Accessed |
| --- | --- | --- | --- |
| [2020 TIGER/Line California tracts](https://www2.census.gov/geo/tiger/TIGER2020/TRACT/tl_2020_06_tract.zip) | Legal boundaries as of January 1, 2020 | `tl_2020_06_tract.zip` | 2026-12-22 |
| [2020 TIGER/Line counties](https://www2.census.gov/geo/tiger/TIGER2020/COUNTY/tl_2020_us_county.zip) | Legal boundaries as of January 1, 2020 | `tl_2020_us_county.zip` | 2026-12-22 |
| [2020 Census tract tallies](https://www2.census.gov/geo/docs/maps-data/data/geo_tallies2020/Tract_Block2020.txt) | 2020 Census | `Tract_Block2020.txt` | 2026-12-22 |

Tract fields used: `STATEFP`, `COUNTYFP`, `TRACTCE`, `GEOID`, `NAME`, `NAMELSAD`, `ALAND`, `AWATER`. County fields used: `STATEFP`, `COUNTYFP`, `GEOID`, `NAME`, `NAMELSAD`. County names come from `NAMELSAD` because the tract file stores county codes only.

Census TIGER/Line shapefiles use NAD83. The load reprojects each geometry to EPSG:4326 for storage and mapping, and to EPSG:3310 for later distance and area work. `GEOID` is stored as 11-character text so leading zeros stay in place.

A tract is flagged as water-only when `ALAND` equals 0. Water tracts stay in the table. The Census 2020 tally for California is 9,129 tracts, including 22 water-only tracts, and 58 counties. The load fails if those counts do not match.

Downloaded source files stay in `data/raw/` and are not committed.

## National Risk Index

Source: FEMA National Risk Index December 2025 v1.20, census tract layer.

| Source | Vintage | Access | Accessed |
| --- | --- | --- | --- |
| [National Risk Index Census Tracts](https://fema.maps.arcgis.com/home/item.html?id=9da4eeb936544335a6db0cd7a8448a51) | December 2025 v1.20 | [Feature service query](https://services.arcgis.com/XG15cJAlne2vxtgt/arcgis/rest/services/National_Risk_Index_Census_Tracts/FeatureServer/0/query) | 2026-12-22 |

The OpenFEMA table download on fema.gov returned HTTP 403 from the build environment. The load uses the public FEMA ArcGIS feature service for the same December 2025 v1.20 release. The service is owned by FEMA National Risk Index and published in the FEMA AGOL organization. `NRI_VER` on the California rows is `December 2025`.

Fields kept: `TRACTFIPS`, `NRI_ID`, `POPULATION`, `RISK_SCORE`, `WFIR_RISKS`, `IFLD_RISKS`, `CFLD_RISKS`, `HWAV_RISKS`, `ERQK_RISKS`, `SOVI_SCORE`, `RESL_SCORE`. `TRACTFIPS` is stored as the 11-character `GEOID`. Scores are FEMA national percentile scores from 0 to 100.

FEMA builds this release on 2021 TIGER/Line tract boundaries, except Connecticut. The join to the project tracts is on `GEOID`. An NRI row that matches a 2020 tract is flagged `matched_to_2020_tract`. A 2020 tract with no NRI row stays in `tracts`. Later scoring will mark those tracts `missing_nri`.

The California extract contains 9,106 NRI tract rows. All 9,106 match a 2020 `GEOID`. Of the 9,129 tracts in the 2020 boundary file, 23 have no NRI row: the 22 water-only tracts and San Francisco tract `06075980401`.

`CFLD_RISKS` is null for some California tracts and 0 for others. A score of 0 is stored as 0. A null stays null.

`RISK_SCORE` already combines expected annual loss, social vulnerability, and community resilience. The later hazard component will use the wildfire, inland flood, coastal flood, heat wave, and earthquake scores. Social vulnerability and community resilience stay available for review and stay out of the cumulative burden score.

This product uses the Federal Emergency Management Agency's National Risk Index dataset API or downloadable datasets but is not endorsed by FEMA. The Federal Government or FEMA cannot vouch for the data or analyses derived from these data after the data have been retrieved from the Agency's website(s).

## Planned layers

1. 2020 TIGER/Line census tracts and counties
2. FEMA National Risk Index
3. ACS 5-year demographic indicators
4. CDC PLACES asthma and COPD
5. EPA TRI facility proximity
6. Component percentiles, cumulative burden score, validation, and Tableau exports

CalEnviroScreen 5.0 is the planned California benchmark. Asthma stays outside the burden score so the health comparison remains a test of the index.

## Limitations

Tract boundaries are the 2020 legal geography. The National Risk Index uses 2021 TIGER/Line tract boundaries. In this California load, every NRI `GEOID` matched a 2020 tract, and 23 tracts from the 2020 file have no NRI row. Unmatched rows stay flagged. Water-only tracts have no land area and usually have no resident population. They remain in the tract table so later joins can show missing indicators instead of dropping the geography.

## Repository layout

- `docker-compose.yml`: PostgreSQL with PostGIS
- `Makefile`: database, tract load, National Risk Index load, and later pipeline steps
- `sql/`: schema, loads, features, scores, and validation
- `src/`: Python ingestion scripts
- `config/weights.yaml`: cumulative score weights
- `data/raw/`: downloaded source files, gitignored
- `data/processed/`: intermediate files
- `exports/`: Tableau-ready CSV and GeoJSON
