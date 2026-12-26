# California Environmental Burden Index

Tract-level pipeline that combines environmental hazard, pollution proximity, demographic vulnerability, and health outcome data for California census tracts. The outputs are CSV and GeoJSON files for Tableau Public.

Central question: which California communities bear the most environmental burden, and which have the least capacity to cope with it?

## Current status

The pipeline loads 2020 tract boundaries, National Risk Index hazards, ACS demographics, PLACES health estimates, TRI proximity measures, tract PM2.5 and ozone values, and 2025 fire detections and smoke days. It then computes statewide burden scores and writes Tableau CSV and GeoJSON files. Phase 1 layers, scoring, validation, Phase 2 air quality, fire and smoke, and the CalEnviroScreen benchmark are in place. The `dashboard/` app shows the same tract scores on an interactive map with poverty, pollution burden, health, demographic, SB 535 designation, and tract-table views.

## Requirements

- Docker with Compose
- Python 3.11 or later
- Node.js 20 or later, for the dashboard
- GDAL, GEOS, and PROJ for reading Census shapefiles
- A Census Bureau API key, stored in `.env` as `CENSUS_API_KEY`, for Census Data API queries. The ACS load uses the table-based summary files, which do not require a key.

## Setup

```bash
cp .env.example .env
make db-up
make schema
make venv
make tracts
make nri
make acs
make places
make tri
make ces
make aq
make fire
make scores
make export
make dashboard
```

`make all` starts the database, recreates the schema, installs Python packages, loads each source layer, computes scores, writes the Tableau exports, and copies those files into the dashboard data folder.

To open the dashboard after the exports exist:

```bash
cd dashboard
npm install
npm run dev -- --hostname 127.0.0.1 --port 43147
```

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

FEMA builds this release on 2021 TIGER/Line tract boundaries, except Connecticut. The join to the project tracts is on `GEOID`. An NRI row that matches a 2020 tract is flagged `matched_to_2020_tract`. A 2020 tract with no NRI row stays in `tracts`. Scoring marks those tracts `missing_nri`.

The California extract contains 9,106 NRI tract rows. All 9,106 match a 2020 `GEOID`. Of the 9,129 tracts in the 2020 boundary file, 23 have no NRI row: the 22 water-only tracts and San Francisco tract `06075980401`.

`CFLD_RISKS` is null for some California tracts and 0 for others. A score of 0 is stored as 0. A null stays null.

`RISK_SCORE` already combines expected annual loss, social vulnerability, and community resilience. The hazard component uses the wildfire, inland flood, coastal flood, heat wave, and earthquake scores. Social vulnerability and community resilience stay available for review and stay out of the cumulative burden score.

This product uses the Federal Emergency Management Agency's National Risk Index dataset API or downloadable datasets but is not endorsed by FEMA. The Federal Government or FEMA cannot vouch for the data or analyses derived from these data after the data have been retrieved from the Agency's website(s).

## ACS demographics

Source: 2020-2024 ACS 5-year estimates, released January 29, 2026. Census tracts use 2020 Census geography. The 2021-2025 ACS 5-year estimates are scheduled for January 2027.

| Source | Vintage | File | Accessed |
| --- | --- | --- | --- |
| [ACS 2024 5-year geography file](https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/documentation/Geos20245YR.txt) | 2020-2024 ACS 5-year | `Geos20245YR.txt` | 2026-12-22 |
| [ACS 2024 5-year table files](https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/) | 2020-2024 ACS 5-year | `acsdt5y2024-*.dat` | 2026-12-22 |
| [ACS 2024 5-year table shells](https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/documentation/ACS20245YR_Table_Shells.txt) | 2020-2024 ACS 5-year | `ACS20245YR_Table_Shells.txt` | 2026-12-22 |

The Census Data API requires a key for data queries. This load uses the official table-based summary files. Tract rows are summary level 140 with state FIPS 06. `TL_GEO_ID` is stored as the 11-character `GEOID`.

Tables and fields:
- `B01003`: total population, also exported for population-weighted averages
- `B19013`: median household income and margin of error
- `B17001`: poverty universe and count below poverty
- `B03002`: Hispanic or Latino origin by race, stored as shares for review
- `C16002`: limited English speaking households, sum of `C16002_004`, `C16002_007`, `C16002_010`, and `C16002_013`
- `B25003`: occupied housing units and renter-occupied units
- `B01001`: population 65 and over, sum of male lines 20 through 25 and female lines 44 through 49
- `B08201`: households and households with no vehicle available

Rates are shares from 0 to 1. A rate is null when the numerator or denominator is missing, or when the denominator is 0. Census jam values, including `-666666666`, `-999999999`, `-888888888`, `-222222222`, `-333333333`, and `-555555555`, are stored as null.

A median household income of `250001` means the median falls in the open-ended interval 250,000 and above. In this California load, 164 tracts have that value.

The California extract contains 9,129 ACS tract rows. All 9,129 match a 2020 `GEOID`. Null counts after jam values were cleared: median income 122, poverty rate 73, limited English share 81, renter share 81, age 65 and over share 48, households with no vehicle share 81. All 22 water-only tracts have a null median income and a null poverty rate.

Race and ethnicity shares stay in `acs_tract` for review. The vulnerability component uses poverty, limited English, renter occupancy, age 65 and over, households with no vehicle, and median household income.

## CDC PLACES

Source: PLACES 2025 release, December 2025. Current asthma and COPD estimates use 2023 BRFSS data. Starting with the 2024 release, PLACES uses 2020 Census geographies. CDC publishes tract estimates for tracts with a 2020 Census adult population of 50 or more.

| Source | Vintage | File | Accessed |
| --- | --- | --- | --- |
| [PLACES census tract GIS-friendly file, 2025 release](https://data.cdc.gov/500-Cities-Places/PLACES-Census-Tract-Data-GIS-Friendly-Format-2025-/yjkw-uj5s) | December 2025 release | [CSV export](https://data.cdc.gov/api/v3/views/yjkw-uj5s/export.csv?accessType=DOWNLOAD) | 2026-12-22 |

Fields kept: `TractFIPS`, `CountyName`, `TotalPopulation`, `TotalPop18plus`, `CASTHMA_CrudePrev`, `CASTHMA_Crude95CI`, `COPD_CrudePrev`, `COPD_Crude95CI`. `TractFIPS` is stored as the 11-character `GEOID`. `TotalPop18plus` is stored as `adult_population` and exported for asthma averages. Crude prevalence is a percent of adults. Confidence intervals stay as the published text.

`CASTHMA_CrudePrev` is the model-based crude prevalence of current asthma among adults. `COPD_CrudePrev` is the model-based crude prevalence of chronic obstructive pulmonary disease among adults. These are modeled tract estimates.

The California extract contains 9,070 PLACES tract rows. All 9,070 match a 2020 `GEOID`. Asthma and COPD prevalence are present on every loaded row. Adult population on the loaded rows ranges from 56 upward. Of the 9,129 tracts in the 2020 boundary file, 59 have no PLACES row: the 22 water-only tracts and 37 land tracts. Those tracts stay in `tracts`. Scoring marks them `missing_places`.

Asthma stays outside the burden score. The validation step compares asthma prevalence across burden quintiles.

## EPA TRI proximity

Source: EPA Toxics Release Inventory Basic Data File for California, reporting year 2025. The file includes reporting forms processed as of October 21, 2026, and was updated December 14, 2026.

| Source | Vintage | File | Accessed |
| --- | --- | --- | --- |
| [TRI Basic Data Files](https://www.epa.gov/toxics-release-inventory-tri-program/tri-basic-data-files-calendar-years-1987-present) | Reporting year 2025 | [California CSV](https://data.epa.gov/efservice/downloads/tri/mv_tri_basic_download/2025_CA/csv) | 2026-12-22 |

Fields kept: `YEAR`, `TRIFD`, `FACILITY NAME`, `STREET ADDRESS`, `CITY`, `COUNTY`, `ST`, `LATITUDE`, `LONGITUDE`, `HORIZONTAL DATUM`, `INDUSTRY SECTOR CODE`, `INDUSTRY SECTOR`, `UNIT OF MEASURE`, `ON-SITE RELEASE TOTAL`, `TOTAL RELEASES`. The downloaded file prefixes each header with a column number. The load strips that prefix before reading the fields.

The California file contains 3,377 chemical rows and 1,065 facilities. All rows are reporting year 2025 and state `CA`. Every facility has one latitude and longitude pair, and every coordinate pair uses `WGS84`. All 1,065 facility points fall inside a 2020 California tract polygon.

Chemical rows are summed to one facility row. `TOTAL RELEASES` is the on-site release total plus the off-site release total. Dioxin and dioxin-like compounds are reported in grams. Those quantities are converted to pounds by dividing by 453.59237. All other chemicals are already in pounds. A release total of 0 is stored as 0. In this load, 204 facilities have a total release of 0 pounds. Form A rows in the basic file store quantities as 0.

Tract proximity uses distance from the 2020 tract polygon to the facility point in EPSG:3310. A facility inside the tract has distance 0. For every 2020 tract, the load stores:

- `facility_count_1km`: facilities within 1 km of the tract polygon
- `facility_count_5km`: facilities within 5 km of the tract polygon
- `distance_weighted_releases`: sum of facility total releases in pounds divided by `1 + distance_km`, for facilities within 5 km

A tract with no facility within 5 km receives 0 for all three measures. Zero is a real value. All 9,129 tracts have a TRI proximity row. In this load, 2,135 tracts have at least one facility within 1 km, and 2,371 tracts have no facility within 5 km. Six of those 2,371 tracts are water-only.

The pollution component averages the statewide percentiles of these three measures. Facility counts and the weighted release score describe proximity to reporting facilities.

The California file covers facilities located in California. Facilities in neighboring states are outside this load.

## Burden score

Each indicator is converted to a statewide percentile from 0 to 100. The percentile is `PERCENT_RANK` among tracts with a non-null value for that indicator. Higher means more burden. A component is the average of its indicator percentiles. The cumulative score is the weighted average of the three components. Default weights are equal and live in `config/weights.yaml`.

Hazard exposure averages the percentiles of wildfire, inland flood, coastal flood, heat wave, and earthquake risk scores. FEMA social vulnerability and community resilience stay in the export and stay out of the score. FEMA leaves `CFLD_RISKS` null where the coastal flood rating is `Not Applicable`. In this California load, 2,531 NRI tracts have that rating. Those tracts keep a null coastal flood score. Their hazard component averages the other four hazard percentiles. A tract with no NRI row has a null hazard component.

Pollution proximity averages the percentiles of facility count within 1 km, facility count within 5 km, and the distance-weighted release score. A TRI value of 0 stays in the percentile ranking.

Population vulnerability averages the percentiles of poverty rate, limited English household share, renter share, age 65 and over share, households with no vehicle share, and inverse median household income. Inverse income is `100` minus the income percentile. Race and ethnicity shares stay in the export and stay out of the score.

Asthma prevalence is stored with the scores and used in the quintile comparison.

Every 2020 tract stays in `tract_features` and `tract_scores`. A component is null when any required indicator for that component is null. The cumulative score is null unless all three components are present. Quintile 1 is the lowest scored burden and quintile 5 is the highest. Quintiles are assigned only to tracts with a cumulative score.

`data_quality` records `water_tract`, `missing_nri`, `missing_acs`, `missing_places`, and `incomplete_score`. A tract with none of those flags is marked `ok`.

In this run, 9,007 of 9,129 tracts have a cumulative score. The 122 unscored tracts all have `missing_acs`. Those 122 include the 22 water-only tracts and San Francisco tract `06075980401`. Quintile counts are 1,802, 1,802, 1,801, 1,801, and 1,801.

## CalEnviroScreen benchmark

CalEnviroScreen 5.0 is the California benchmark. It uses 2020 census tracts. The score and percentile stay outside the burden score and are used for validation.

| Source | Vintage | File | Accessed |
| --- | --- | --- | --- |
| [CalEnviroScreen 5.0](https://data.ca.gov/dataset/calenviroscreen-5-0) | July 2026; CSV updated October 1, 2026 | [calenviroscreen50_070126.csv](https://data.ca.gov/dataset/72b28c84-ceac-4886-9f71-d422470d2223/resource/c4e277e0-cf23-4a8f-b07e-c8544c5d3d2b/download/calenviroscreen50_070126.csv) | 2026-12-22 |

Fields kept: `tract`, `ACS2024Pop`, `CIscore`, `CIscoreP`, `PollutionP`, `asthma`, `cvd`, `lbw`, and `diabetes`. The CSV stores `tract` as a 10-digit number. The load restores the leading zero and stores an 11-character `GEOID`. `PollutionP` is the CalEnviroScreen pollution burden percentile. `asthma` is the age-adjusted asthma emergency department visit rate per 10,000. `cvd` is the age-adjusted heart attack emergency department visit rate per 10,000. `lbw` is the percent of births with low birth weight. `diabetes` is adult diabetes prevalence. These health fields stay outside the burden score.

The file contains 9,106 tract rows. All 9,106 match a 2020 `GEOID`. `CIscore` and `CIscoreP` are blank for 73 rows. Those blanks are stored as null. The load step checks GEOID format, matches to 2020 tracts, null rates, and score ranges. In this run, 23 of 9,129 tracts from the 2020 file have no CalEnviroScreen row.

## Validation

The score step checks tract counts, score ranges, quintiles, null rates, and flag counts. It also compares the cumulative score with the CalEnviroScreen 5.0 percentile and reports mean asthma prevalence by burden quintile.

Spearman correlation between the cumulative burden score and CalEnviroScreen 5.0 percentile is 0.6140 across 9,005 tracts that have both values.

## PM2.5 and ozone

Source: CalEnviroScreen 5.0 tract indicators, published from California Air Resources Board air quality estimates. These values are stored for review and export. The cumulative burden score uses the hazard, pollution proximity, and vulnerability components.

| Source | Vintage | File | Accessed |
| --- | --- | --- | --- |
| [CalEnviroScreen 5.0 CSV](https://data.ca.gov/dataset/calenviroscreen-5-0) | PM2.5 and ozone, 2022-2024; 2020 census tracts | [calenviroscreen50_070126.csv](https://data.ca.gov/dataset/72b28c84-ceac-4886-9f71-d422470d2223/resource/c4e277e0-cf23-4a8f-b07e-c8544c5d3d2b/download/calenviroscreen50_070126.csv) | 2026-12-22 |
| [CalEnviroScreen 5.0 technical report](https://oehha.ca.gov/sites/default/files/media/2026-06/calenviroscreen50reportf2026.pdf) | July 2026 | Indicator definitions | 2026-12-22 |

Fields kept: `tract`, `pm`, `ozone`. `pm` is stored as `pm25`. `ozone` is stored as `ozone`.

`pm` is the annual mean concentration of PM2.5 in micrograms per cubic meter for 2022 to 2024. Days where wildfire smoke was detected by satellite anywhere in the state are excluded before the three-year average. `ozone` is the mean of summer months, May to October, of the daily maximum 8-hour ozone concentration in parts per million, averaged over 2022 to 2024.

The file contains 9,106 tract rows. All 9,106 match a 2020 `GEOID`. PM2.5 and ozone are present on every loaded row. PM2.5 ranges from 3.568 to 14.594 micrograms per cubic meter. Ozone ranges from 0.0252 to 0.0719 parts per million. Of the 9,129 tracts in the 2020 boundary file, 23 have no air quality row: the 22 water-only tracts and San Francisco tract `06075980401`. Those tracts stay in `tracts`.

Mean PLACES asthma prevalence by burden quintile:

| Quintile | Tracts with asthma | Mean asthma prevalence |
| --- | --- | --- |
| 1 | 1,802 | 9.41 |
| 2 | 1,802 | 9.47 |
| 3 | 1,801 | 9.54 |
| 4 | 1,801 | 9.54 |
| 5 | 1,801 | 9.67 |

Asthma prevalence is a percent of adults. The quintile comparison is a tract-level association.

Adult-weighted asthma prevalence among scored tracts, using PLACES adult population:

| Quintile | Adult-weighted asthma prevalence |
| --- | --- |
| 1 | 9.37 |
| 2 | 9.44 |
| 3 | 9.49 |
| 4 | 9.46 |
| 5 | 9.59 |

The statewide adult-weighted average among scored tracts is 9.47.

Population-weighted ACS comparisons among scored tracts:

| Group | Average of tract median incomes | Poverty | Hispanic share | Limited English | Renters |
| --- | --- | --- | --- | --- | --- |
| Lowest burden | $140,461 | 7.17% | 25.10% | 4.44% | 31.64% |
| Highest burden | $85,366 | 16.24% | 53.40% | 13.08% | 53.21% |

The income figure is a population-weighted average of tract median incomes. Highest-burden tracts hold 8,603,903 of 39,126,943 people in scored tracts.

## Fire detections and smoke days

Source: NASA FIRMS VIIRS NOAA-20 yearly detections for the United States, and NOAA Hazard Mapping System smoke polygons. Calendar year 2025 is the latest complete year. These values are stored for review and export. The cumulative burden score uses the hazard, pollution proximity, and vulnerability components.

| Source | Vintage | File | Accessed |
| --- | --- | --- | --- |
| [FIRMS VIIRS NOAA-20 yearly country file](https://firms.modaps.eosdis.nasa.gov/data/country/viirs-jpss1/2025/viirs-jpss1_2025_United_States.csv) | 2025, Collection 2 standard processing | `viirs-jpss1_2025_United_States.csv` | 2026-12-22 |
| [FIRMS VIIRS fire hotspot attributes](https://firms.modaps.eosdis.nasa.gov/descriptions/FIRMS_VIIRS_Firehotspots.html) | Attribute definitions | Satellite, confidence, version, and type | 2026-12-22 |
| [NOAA HMS smoke polygon annual bundle](https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS/Smoke_Polygons/Shapefile/Annual_Bundles/hms_smoke2025.zip) | Calendar year 2025 | `hms_smoke2025.zip` | 2026-12-22 |
| [NOAA Hazard Mapping System](https://www.ospo.noaa.gov/products/land/hms.html) | Smoke polygon fields | `Satellite`, `Start`, `End`, `Density` | 2026-12-22 |

FIRMS fields used: `latitude`, `longitude`, `acq_date`, `satellite`, `confidence`, `version`, `type`. Every row in the 2025 United States file is satellite `N20` and version `2`. `type` 0 is a presumed vegetation fire. Confidence `n` is nominal and `h` is high. The load keeps type 0 detections with nominal or high confidence. Low confidence detections, volcanoes, static land sources, and offshore detections stay out of the tract count.

A detection is assigned to a 2020 tract when the pixel center intersects the tract polygon. Each detection is counted once. `detection_count` is the number of kept detections in the tract during 2025.

HMS fields used: `Satellite`, `Start`, `End`, `Density`. `Start` is a UTC timestamp in `YYYYDDD HHMM` form. The smoke date is the calendar date of that Julian day. Density values in the 2025 file are `Light`, `Medium`, and `Heavy`. A smoke day is a 2025 date on which any of those polygons intersects the tract. Several polygons on the same date count as one smoke day.

Every 2020 tract has a 2025 row. A count of 0 is stored as 0.

The FIRMS file contains 485,403 United States detections. After the type and confidence filters, 368,642 detections remain. Of those, 29,354 fall inside a 2020 California tract. The HMS bundle contains 24,238 smoke polygons. Seven invalid geometries were repaired before the tract intersection. In this load, 891 tracts have at least one detection. Detection counts range from 0 to 5,203. All 9,129 tracts have at least one smoke day. Smoke days range from 26 to 85. The highest detection counts fall in large tracts in Fresno, Siskiyou, San Luis Obispo, Santa Barbara, and Shasta counties, which matches the counties of the largest 2025 California fires.

FIRMS detections mark the center of a 375 m thermal anomaly pixel. HMS smoke polygons show smoke visible to satellite analysts. Smoke can sit above the surface.

## Tableau exports

`make export` writes three files to `exports/`:

- `tract_burden.csv`: one row per 2020 tract, with raw indicators, ACS total population, PLACES adult population, component percentiles, cumulative score, quintile, flags, asthma, COPD, CalEnviroScreen pollution burden and health indicators, PM2.5, ozone, 2025 fire detections, and 2025 smoke days
- `tract_boundaries.geojson`: simplified 2020 tract polygons joined to the score fields, PM2.5, ozone, fire detections, and smoke days on `GEOID`
- `tri_facilities.csv`: California TRI facilities with coordinates and total releases in pounds

`GEOID` is written as 11-character text. The GeoJSON polygons are simplified in EPSG:4326 with a tolerance of 0.0008 degrees. These files are generated outputs and are not committed.

## Dashboard

`make dashboard` copies the three export files into `dashboard/public/data/`. The dashboard also reads `dashboard/public/data/sb535_dac_2026.csv`, a cleaned copy of the CalEPA 2026 SB 535 disadvantaged community tract list. The dashboard map colors tracts by burden quintile, a selected component, poverty, pollution burden, asthma ER visits, COPD, asthma prevalence, or SB 535 designation. Clicking a county filters the poverty chart, health comparison, demographic comparison, designation comparison, and top-tract table. Demographic and poverty averages use ACS tract population. Health comparisons group tracts by CalEnviroScreen pollution burden percentile, because the overall CalEnviroScreen score already includes the health indicators. The health section reports asthma ER visits, heart attack ER visits, low birth weight, diabetes, asthma prevalence, and COPD prevalence. It also repeats the pollution comparison inside statewide poverty thirds. Asthma ER visits, heart attack ER visits, and low birth weight use ACS tract population as the weight. Diabetes, asthma prevalence, and COPD prevalence use PLACES adult population as the weight. The policy section lists EPCRA, AB 32, SB 535, AB 1550, AB 617, and the 2026 CalEPA designation, ordered by how closely the available tract results line up with burden. It compares TRI facility proximity and the 2026 SB 535 tract list with the burden quintiles. AB 32, AB 1550, and AB 617 have no tract result in this file.

## Limitations

Tract boundaries are the 2020 legal geography. The National Risk Index uses 2021 TIGER/Line tract boundaries. In this California load, every NRI `GEOID` matched a 2020 tract, and 23 tracts from the 2020 file have no NRI row. ACS 2020-2024 estimates use 2020 Census tract geography, and every ACS row matched a 2020 tract. PLACES 2025 uses 2020 Census tract geography. Every PLACES `GEOID` matched a 2020 tract, and 59 tracts from the 2020 file have no PLACES row. TRI proximity is computed for every 2020 tract from 2025 California facility locations. CalEnviroScreen 5.0 uses 2020 tracts and publishes PM2.5 and ozone for 9,106 of them. Unmatched rows stay flagged. Water-only tracts have no land area and usually have no resident population. They remain in the tract table so joins can show missing indicators and keep the geography. ACS estimates for those tracts are often missing. PLACES does not publish tract estimates where the 2020 Census adult population is under 50. TRI proximity measures a facility location near a tract.

The source layers use different years: 2020 tract boundaries, December 2025 National Risk Index, 2020-2024 ACS, December 2025 PLACES with 2023 BRFSS, 2025 TRI, 2022-2024 PM2.5 and ozone, and 2025 fire detections and smoke days. A tract score describes the tract as a whole. People who live in the same tract can have different exposures and health outcomes from the tract average. TRI proximity measures how close reporting facilities are to the tract. The asthma comparison and the CalEnviroScreen correlation are tract-level associations. Those associations describe how tract values move together. FIRMS counts thermal anomaly pixels. HMS smoke days count dates when a mapped smoke polygon covered the tract.

## Repository layout

- `docker-compose.yml`: PostgreSQL with PostGIS
- `Makefile`: database, source loads, scoring, validation, and Tableau exports
- `sql/`: schema, loads, features, scores, and validation
- `src/`: Python ingestion scripts
- `config/weights.yaml`: cumulative score weights
- `data/raw/`: downloaded source files, gitignored
- `data/processed/`: intermediate files
- `exports/`: Tableau-ready CSV and GeoJSON
- `dashboard/`: interactive tract dashboard
