"""Export Tableau Public CSV and GeoJSON files."""

from __future__ import annotations

import os
from pathlib import Path

import geopandas as gpd
import pandas as pd
from dotenv import load_dotenv
from sqlalchemy import create_engine

ROOT = Path(__file__).resolve().parents[1]
EXPORT_DIR = ROOT / "exports"
SIMPLIFY_TOLERANCE = 0.0008


def engine():
    load_dotenv(ROOT / ".env")
    return create_engine(
        "postgresql+psycopg2://"
        f"{os.environ['POSTGRES_USER']}:{os.environ['POSTGRES_PASSWORD']}"
        f"@{os.environ['POSTGRES_HOST']}:{os.environ['POSTGRES_PORT']}"
        f"/{os.environ['POSTGRES_DB']}"
    )


def export_tableau() -> None:
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    db = engine()
    burden = pd.read_sql(
        """
        SELECT
            f.geoid,
            f.county_name,
            f.is_water_tract,
            f.nri_risk_score,
            f.wildfire_risk_score,
            f.inland_flood_risk_score,
            f.coastal_flood_risk_score,
            f.heat_wave_risk_score,
            f.earthquake_risk_score,
            f.social_vulnerability_score,
            f.community_resilience_score,
            f.total_population,
            f.adult_population,
            f.median_household_income,
            f.poverty_rate,
            f.hispanic_share,
            f.white_nh_share,
            f.black_nh_share,
            f.aian_nh_share,
            f.asian_nh_share,
            f.nhpi_nh_share,
            f.other_nh_share,
            f.two_or_more_nh_share,
            f.limited_english_share,
            f.renter_share,
            f.age_65_plus_share,
            f.no_vehicle_share,
            f.facility_count_1km,
            f.facility_count_5km,
            f.distance_weighted_releases,
            f.asthma_prevalence,
            f.copd_prevalence,
            s.hazard_exposure_pct,
            s.pollution_proximity_pct,
            s.population_vulnerability_pct,
            s.cumulative_burden_score,
            s.burden_quintile,
            s.data_quality,
            s.scored,
            c.ces_score,
            c.ces_percentile,
            c.pollution_percentile,
            c.asthma_ed_rate,
            c.heart_attack_ed_rate,
            c.low_birth_weight_pct,
            c.diabetes_prevalence,
            a.pm25,
            a.ozone,
            fire.year AS fire_year,
            fire.detection_count,
            fire.smoke_days
        FROM tract_features f
        JOIN tract_scores s ON s.geoid = f.geoid
        LEFT JOIN ces_benchmark c ON c.geoid = f.geoid
        LEFT JOIN aq_tract a ON a.geoid = f.geoid
        LEFT JOIN fire_tract_year fire ON fire.geoid = f.geoid AND fire.year = 2025
        ORDER BY f.geoid
        """,
        db,
    )
    facilities = pd.read_sql(
        """
        SELECT
            facility_id,
            reporting_year,
            facility_name,
            street_address,
            city,
            county_name,
            latitude,
            longitude,
            industry_sector,
            industry_sector_code,
            total_releases_lb
        FROM tri_facility
        ORDER BY facility_id
        """,
        db,
    )

    if len(burden) != 9129:
        raise RuntimeError(f"Expected 9129 tract export rows, found {len(burden)}")
    if burden["detection_count"].isna().any() or burden["smoke_days"].isna().any():
        raise RuntimeError("Fire and smoke export fields are missing for one or more tracts")
    scored = burden["scored"].astype(bool)
    if burden.loc[scored, "total_population"].isna().any():
        raise RuntimeError("A scored tract is missing ACS total population")
    if burden.loc[scored, "adult_population"].isna().any():
        raise RuntimeError("A scored tract is missing PLACES adult population")
    burden["geoid"] = burden["geoid"].astype(str).str.zfill(11)
    burden_path = EXPORT_DIR / "tract_burden.csv"
    facilities_path = EXPORT_DIR / "tri_facilities.csv"
    burden.to_csv(burden_path, index=False)
    facilities.to_csv(facilities_path, index=False)

    tracts = gpd.read_postgis(
        f"""
        SELECT
            t.geoid,
            t.county_name,
            t.is_water_tract,
            s.hazard_exposure_pct,
            s.pollution_proximity_pct,
            s.population_vulnerability_pct,
            s.cumulative_burden_score,
            s.burden_quintile,
            s.asthma_prevalence,
            s.data_quality,
            s.scored,
            a.pm25,
            a.ozone,
            fire.year AS fire_year,
            fire.detection_count,
            fire.smoke_days,
            ST_SimplifyPreserveTopology(t.geom_4326, {SIMPLIFY_TOLERANCE}) AS geom
        FROM tracts t
        JOIN tract_scores s ON s.geoid = t.geoid
        LEFT JOIN aq_tract a ON a.geoid = t.geoid
        LEFT JOIN fire_tract_year fire ON fire.geoid = t.geoid AND fire.year = 2025
        ORDER BY t.geoid
        """,
        db,
        geom_col="geom",
    )
    tracts["geoid"] = tracts["geoid"].astype(str).str.zfill(11)
    geojson_path = EXPORT_DIR / "tract_boundaries.geojson"
    tracts.to_file(geojson_path, driver="GeoJSON")

    print(f"Wrote {burden_path.name}: {len(burden)} rows")
    print(f"Wrote {facilities_path.name}: {len(facilities)} rows")
    print(f"Wrote {geojson_path.name}: {len(tracts)} features")


if __name__ == "__main__":
    export_tableau()
