-- California Environmental Burden Index
-- Schema for 2020 census tracts. GEOID is an 11-character text key.
-- Geometries are stored in EPSG:4326. Distance and area use EPSG:3310.

CREATE EXTENSION IF NOT EXISTS postgis;

DROP TABLE IF EXISTS validation_results CASCADE;
DROP TABLE IF EXISTS source_registry CASCADE;
DROP TABLE IF EXISTS tract_scores CASCADE;
DROP TABLE IF EXISTS tract_features CASCADE;
DROP TABLE IF EXISTS ces_benchmark CASCADE;
DROP TABLE IF EXISTS fire_tract_year CASCADE;
DROP TABLE IF EXISTS aq_tract CASCADE;
DROP TABLE IF EXISTS tri_tract CASCADE;
DROP TABLE IF EXISTS tri_facility CASCADE;
DROP TABLE IF EXISTS places_tract CASCADE;
DROP TABLE IF EXISTS acs_tract CASCADE;
DROP TABLE IF EXISTS nri_tract CASCADE;
DROP TABLE IF EXISTS tracts CASCADE;
DROP TABLE IF EXISTS counties CASCADE;

CREATE TABLE counties (
    county_fips TEXT PRIMARY KEY CHECK (county_fips ~ '^06[0-9]{3}$'),
    county_name TEXT NOT NULL,
    geom_4326 geometry(MultiPolygon, 4326),
    geom_3310 geometry(MultiPolygon, 3310)
);

CREATE TABLE tracts (
    geoid TEXT PRIMARY KEY CHECK (geoid ~ '^06[0-9]{9}$'),
    state_fips TEXT NOT NULL CHECK (state_fips = '06'),
    county_fips TEXT NOT NULL REFERENCES counties (county_fips),
    tract_code TEXT NOT NULL CHECK (tract_code ~ '^[0-9]{6}$'),
    tract_name TEXT,
    county_name TEXT NOT NULL,
    land_area_m2 DOUBLE PRECISION,
    water_area_m2 DOUBLE PRECISION,
    is_water_tract BOOLEAN NOT NULL DEFAULT FALSE,
    geom_4326 geometry(MultiPolygon, 4326) NOT NULL,
    geom_3310 geometry(MultiPolygon, 3310) NOT NULL
);

CREATE INDEX tracts_geom_4326_gix ON tracts USING GIST (geom_4326);
CREATE INDEX tracts_geom_3310_gix ON tracts USING GIST (geom_3310);
CREATE INDEX tracts_county_fips_idx ON tracts (county_fips);

-- FEMA National Risk Index, tract attributes joined on GEOID.
CREATE TABLE nri_tract (
    geoid TEXT PRIMARY KEY CHECK (geoid ~ '^[0-9]{11}$'),
    nri_id TEXT,
    population_2020 INTEGER,
    risk_score DOUBLE PRECISION,
    wildfire_risk_score DOUBLE PRECISION,
    inland_flood_risk_score DOUBLE PRECISION,
    coastal_flood_risk_score DOUBLE PRECISION,
    heat_wave_risk_score DOUBLE PRECISION,
    earthquake_risk_score DOUBLE PRECISION,
    social_vulnerability_score DOUBLE PRECISION,
    community_resilience_score DOUBLE PRECISION,
    matched_to_2020_tract BOOLEAN NOT NULL DEFAULT FALSE
);

-- ACS 5-year tract estimates. Rates are stored as shares from 0 to 1.
CREATE TABLE acs_tract (
    geoid TEXT PRIMARY KEY CHECK (geoid ~ '^[0-9]{11}$'),
    acs_name TEXT,
    total_population INTEGER,
    median_household_income DOUBLE PRECISION,
    median_household_income_moe DOUBLE PRECISION,
    poverty_universe INTEGER,
    poverty_count INTEGER,
    poverty_rate DOUBLE PRECISION,
    race_universe INTEGER,
    hispanic_share DOUBLE PRECISION,
    white_nh_share DOUBLE PRECISION,
    black_nh_share DOUBLE PRECISION,
    aian_nh_share DOUBLE PRECISION,
    asian_nh_share DOUBLE PRECISION,
    nhpi_nh_share DOUBLE PRECISION,
    other_nh_share DOUBLE PRECISION,
    two_or_more_nh_share DOUBLE PRECISION,
    household_universe INTEGER,
    limited_english_households INTEGER,
    limited_english_share DOUBLE PRECISION,
    occupied_housing_units INTEGER,
    renter_occupied_units INTEGER,
    renter_share DOUBLE PRECISION,
    age_universe INTEGER,
    age_65_plus INTEGER,
    age_65_plus_share DOUBLE PRECISION,
    vehicle_household_universe INTEGER,
    households_no_vehicle INTEGER,
    no_vehicle_share DOUBLE PRECISION,
    matched_to_2020_tract BOOLEAN NOT NULL DEFAULT FALSE
);

-- CDC PLACES tract estimates. Crude prevalence is a percent of adults.
CREATE TABLE places_tract (
    geoid TEXT PRIMARY KEY CHECK (geoid ~ '^[0-9]{11}$'),
    county_name TEXT,
    total_population INTEGER,
    adult_population INTEGER,
    asthma_prevalence DOUBLE PRECISION,
    asthma_ci TEXT,
    copd_prevalence DOUBLE PRECISION,
    copd_ci TEXT,
    matched_to_2020_tract BOOLEAN NOT NULL DEFAULT FALSE
);

-- EPA TRI facilities. One row per facility after chemical rows are summed.
CREATE TABLE tri_facility (
    facility_id TEXT PRIMARY KEY,
    reporting_year INTEGER NOT NULL,
    facility_name TEXT,
    street_address TEXT,
    city TEXT,
    county_name TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    industry_sector TEXT,
    industry_sector_code TEXT,
    total_releases_lb DOUBLE PRECISION,
    geom_4326 geometry(Point, 4326),
    geom_3310 geometry(Point, 3310)
);

CREATE INDEX tri_facility_geom_3310_gix ON tri_facility USING GIST (geom_3310);

-- TRI proximity measures computed for every 2020 tract.
CREATE TABLE tri_tract (
    geoid TEXT PRIMARY KEY REFERENCES tracts (geoid),
    facility_count_1km INTEGER NOT NULL DEFAULT 0,
    facility_count_5km INTEGER NOT NULL DEFAULT 0,
    distance_weighted_releases DOUBLE PRECISION NOT NULL DEFAULT 0
);

-- One row per 2020 tract with raw indicators used for scoring and export.
CREATE TABLE tract_features (
    geoid TEXT PRIMARY KEY REFERENCES tracts (geoid),
    county_name TEXT NOT NULL,
    is_water_tract BOOLEAN NOT NULL,
    nri_risk_score DOUBLE PRECISION,
    wildfire_risk_score DOUBLE PRECISION,
    inland_flood_risk_score DOUBLE PRECISION,
    coastal_flood_risk_score DOUBLE PRECISION,
    heat_wave_risk_score DOUBLE PRECISION,
    earthquake_risk_score DOUBLE PRECISION,
    social_vulnerability_score DOUBLE PRECISION,
    community_resilience_score DOUBLE PRECISION,
    total_population INTEGER,
    adult_population INTEGER,
    median_household_income DOUBLE PRECISION,
    poverty_rate DOUBLE PRECISION,
    hispanic_share DOUBLE PRECISION,
    white_nh_share DOUBLE PRECISION,
    black_nh_share DOUBLE PRECISION,
    aian_nh_share DOUBLE PRECISION,
    asian_nh_share DOUBLE PRECISION,
    nhpi_nh_share DOUBLE PRECISION,
    other_nh_share DOUBLE PRECISION,
    two_or_more_nh_share DOUBLE PRECISION,
    limited_english_share DOUBLE PRECISION,
    renter_share DOUBLE PRECISION,
    age_65_plus_share DOUBLE PRECISION,
    no_vehicle_share DOUBLE PRECISION,
    facility_count_1km INTEGER,
    facility_count_5km INTEGER,
    distance_weighted_releases DOUBLE PRECISION,
    asthma_prevalence DOUBLE PRECISION,
    copd_prevalence DOUBLE PRECISION
);

-- Component percentiles, cumulative score, and missing-data flags.
CREATE TABLE tract_scores (
    geoid TEXT PRIMARY KEY REFERENCES tracts (geoid),
    hazard_exposure_pct DOUBLE PRECISION,
    pollution_proximity_pct DOUBLE PRECISION,
    population_vulnerability_pct DOUBLE PRECISION,
    cumulative_burden_score DOUBLE PRECISION,
    burden_quintile INTEGER CHECK (burden_quintile BETWEEN 1 AND 5),
    asthma_prevalence DOUBLE PRECISION,
    data_quality TEXT NOT NULL,
    scored BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE validation_results (
    check_id BIGSERIAL PRIMARY KEY,
    check_name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pass', 'fail', 'warn')),
    detail TEXT,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE source_registry (
    source_name TEXT PRIMARY KEY,
    source_url TEXT NOT NULL,
    vintage TEXT NOT NULL,
    accessed_on DATE,
    notes TEXT
);

-- Phase 2 tables for air quality, fire and smoke, and the CalEnviroScreen benchmark.
CREATE TABLE aq_tract (
    geoid TEXT PRIMARY KEY CHECK (geoid ~ '^[0-9]{11}$'),
    pm25 DOUBLE PRECISION,
    ozone DOUBLE PRECISION,
    source_vintage TEXT
);

CREATE TABLE fire_tract_year (
    geoid TEXT NOT NULL CHECK (geoid ~ '^[0-9]{11}$'),
    year INTEGER NOT NULL,
    detection_count INTEGER,
    smoke_days INTEGER,
    PRIMARY KEY (geoid, year)
);

CREATE TABLE ces_benchmark (
    geoid TEXT PRIMARY KEY CHECK (geoid ~ '^[0-9]{11}$'),
    ces_version TEXT NOT NULL,
    ces_score DOUBLE PRECISION,
    ces_percentile DOUBLE PRECISION,
    ces_population INTEGER,
    pollution_percentile DOUBLE PRECISION,
    asthma_ed_rate DOUBLE PRECISION,
    heart_attack_ed_rate DOUBLE PRECISION,
    low_birth_weight_pct DOUBLE PRECISION,
    diabetes_prevalence DOUBLE PRECISION
);

COMMENT ON TABLE tracts IS '2020 California census tracts. GEOID keeps leading zeros.';
COMMENT ON TABLE nri_tract IS 'FEMA National Risk Index attributes. Join to tracts on GEOID and flag unmatched rows.';
COMMENT ON TABLE acs_tract IS 'ACS tract estimates. Census sentinel missing values are stored as null.';
COMMENT ON TABLE places_tract IS 'CDC PLACES health outcomes. Asthma stays outside the burden score.';
COMMENT ON TABLE tri_facility IS 'California TRI facilities with releases converted to pounds.';
COMMENT ON TABLE tri_tract IS 'TRI counts and distance-weighted releases for every 2020 tract.';
COMMENT ON TABLE tract_features IS 'Joined raw indicators. Every 2020 tract is kept.';
COMMENT ON TABLE tract_scores IS 'Percentile components, cumulative score, quintile, and data_quality flags.';
COMMENT ON TABLE aq_tract IS 'Tract PM2.5 and ozone values from CalEnviroScreen 5.0.';
COMMENT ON TABLE fire_tract_year IS 'Yearly FIRMS vegetation fire detections and HMS smoke days for each 2020 tract.';
COMMENT ON TABLE ces_benchmark IS 'CalEnviroScreen benchmark scores, pollution burden percentile, and health indicators. Health indicators stay outside the burden score.';
