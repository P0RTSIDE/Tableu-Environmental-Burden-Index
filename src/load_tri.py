"""Load EPA TRI 2025 California facilities and tract proximity measures."""

from __future__ import annotations

import os
import re
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import psycopg2
import requests
from dotenv import load_dotenv
from psycopg2.extras import execute_values

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
ACCESS_TZ = ZoneInfo("America/Los_Angeles")

TRI_CSV_URL = "https://data.epa.gov/efservice/downloads/tri/mv_tri_basic_download/2025_CA/csv"
TRI_PAGE_URL = "https://www.epa.gov/toxics-release-inventory-tri-program/tri-basic-data-files-calendar-years-1987-present"
RAW_CSV = RAW_DIR / "tri_2025_ca.csv"
REPORTING_YEAR = 2025
GRAMS_PER_POUND = 453.59237

FIELDS = [
    "YEAR",
    "TRIFD",
    "FACILITY NAME",
    "STREET ADDRESS",
    "CITY",
    "COUNTY",
    "ST",
    "LATITUDE",
    "LONGITUDE",
    "HORIZONTAL DATUM",
    "INDUSTRY SECTOR CODE",
    "INDUSTRY SECTOR",
    "UNIT OF MEASURE",
    "ON-SITE RELEASE TOTAL",
    "TOTAL RELEASES",
]


def accessed_on() -> str:
    return datetime.now(ACCESS_TZ).date().isoformat()


def db_connect():
    load_dotenv(ROOT / ".env")
    return psycopg2.connect(
        host=os.environ["POSTGRES_HOST"],
        port=os.environ["POSTGRES_PORT"],
        user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        dbname=os.environ["POSTGRES_DB"],
    )


def download() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    if RAW_CSV.exists() and RAW_CSV.stat().st_size > 0:
        print(f"Using existing file {RAW_CSV.name}")
        return
    print(f"Downloading {TRI_CSV_URL}")
    with requests.get(TRI_CSV_URL, stream=True, timeout=300) as response:
        response.raise_for_status()
        tmp = RAW_CSV.with_suffix(".csv.part")
        with tmp.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    handle.write(chunk)
        tmp.replace(RAW_CSV)


def normalize_columns(frame: pd.DataFrame) -> pd.DataFrame:
    renamed = {}
    for column in frame.columns:
        renamed[column] = re.sub(r"^\d+\.\s*", "", str(column)).strip()
    return frame.rename(columns=renamed)


def parse_text(value) -> str | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip()
    return text or None


def parse_float(value) -> float | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip().replace(",", "")
    if text == "":
        return None
    return float(text)


def releases_to_pounds(amount: float, unit: str) -> float:
    unit_key = unit.strip().lower()
    if unit_key == "pounds":
        return amount
    if unit_key == "grams":
        return amount / GRAMS_PER_POUND
    raise RuntimeError(f"Unexpected TRI unit of measure: {unit}")


def read_california_tri() -> tuple[pd.DataFrame, int]:
    frame = normalize_columns(pd.read_csv(RAW_CSV, dtype=str))
    missing = [field for field in FIELDS if field not in frame.columns]
    if missing:
        raise RuntimeError(f"TRI file is missing fields: {', '.join(missing)}")
    california = frame.loc[frame["ST"].str.strip() == "CA", FIELDS].copy()
    if california.empty:
        raise RuntimeError("TRI file contains no California rows")
    years = set(california["YEAR"].str.strip())
    if years != {str(REPORTING_YEAR)}:
        raise RuntimeError(f"TRI file year is not {REPORTING_YEAR}: {sorted(years)}")
    california["TRIFD"] = california["TRIFD"].str.strip()
    if california["TRIFD"].eq("").any() or california["TRIFD"].isna().any():
        raise RuntimeError("TRI file contains a blank facility id")
    return california, len(california)


def aggregate_facilities(chemical_rows: pd.DataFrame) -> list[tuple]:
    facilities: dict[str, dict] = {}
    for values in chemical_rows.to_dict(orient="records"):
        facility_id = values["TRIFD"]
        latitude = parse_float(values["LATITUDE"])
        longitude = parse_float(values["LONGITUDE"])
        if latitude is None or longitude is None:
            raise RuntimeError(f"TRI facility {facility_id} is missing coordinates")
        unit = parse_text(values["UNIT OF MEASURE"])
        total = parse_float(values["TOTAL RELEASES"])
        if unit is None or total is None:
            raise RuntimeError(f"TRI facility {facility_id} is missing unit or total releases")
        pounds = releases_to_pounds(total, unit)
        if facility_id not in facilities:
            facilities[facility_id] = {
                "facility_name": parse_text(values["FACILITY NAME"]),
                "street_address": parse_text(values["STREET ADDRESS"]),
                "city": parse_text(values["CITY"]),
                "county_name": parse_text(values["COUNTY"]),
                "latitude": latitude,
                "longitude": longitude,
                "industry_sector": parse_text(values["INDUSTRY SECTOR"]),
                "industry_sector_code": parse_text(values["INDUSTRY SECTOR CODE"]),
                "total_releases_lb": 0.0,
            }
        current = facilities[facility_id]
        if current["latitude"] != latitude or current["longitude"] != longitude:
            raise RuntimeError(f"TRI facility {facility_id} has more than one coordinate pair")
        current["total_releases_lb"] += pounds

    rows = []
    for facility_id, item in facilities.items():
        rows.append(
            (
                facility_id,
                REPORTING_YEAR,
                item["facility_name"],
                item["street_address"],
                item["city"],
                item["county_name"],
                item["latitude"],
                item["longitude"],
                item["industry_sector"],
                item["industry_sector_code"],
                item["total_releases_lb"],
            )
        )
    return rows


def load_tri() -> None:
    download()
    chemical_rows, chemical_count = read_california_tri()
    facility_rows = aggregate_facilities(chemical_rows)
    access_date = accessed_on()

    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load 2020 tracts before loading TRI facilities")
            cur.execute("TRUNCATE tri_tract")
            cur.execute("TRUNCATE tri_facility")
            execute_values(
                cur,
                """
                INSERT INTO tri_facility (
                    facility_id, reporting_year, facility_name, street_address, city,
                    county_name, latitude, longitude, industry_sector, industry_sector_code,
                    total_releases_lb
                )
                VALUES %s
                """,
                facility_rows,
                page_size=500,
            )
            cur.execute(
                """
                UPDATE tri_facility
                SET geom_4326 = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326),
                    geom_3310 = ST_Transform(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), 3310)
                """
            )
            cur.execute(
                """
                INSERT INTO tri_tract (
                    geoid, facility_count_1km, facility_count_5km, distance_weighted_releases
                )
                SELECT
                    t.geoid,
                    COUNT(f.facility_id) FILTER (
                        WHERE f.facility_id IS NOT NULL
                          AND ST_DWithin(t.geom_3310, f.geom_3310, 1000)
                    ),
                    COUNT(f.facility_id) FILTER (
                        WHERE f.facility_id IS NOT NULL
                          AND ST_DWithin(t.geom_3310, f.geom_3310, 5000)
                    ),
                    COALESCE(
                        SUM(
                            f.total_releases_lb
                            / (1 + ST_Distance(t.geom_3310, f.geom_3310) / 1000.0)
                        ) FILTER (
                            WHERE f.facility_id IS NOT NULL
                              AND ST_DWithin(t.geom_3310, f.geom_3310, 5000)
                        ),
                        0
                    )
                FROM tracts t
                LEFT JOIN tri_facility f
                    ON ST_DWithin(t.geom_3310, f.geom_3310, 5000)
                GROUP BY t.geoid
                """
            )
            cur.execute("DELETE FROM source_registry WHERE source_name = 'epa_tri_2025_ca'")
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "epa_tri_2025_ca",
                    TRI_CSV_URL,
                    "TRI reporting year 2025; forms processed as of October 21, 2026; file updated December 14, 2026",
                    access_date,
                    (
                        "California TRI Basic Data File. Chemical rows are summed to facilities. "
                        "Dioxin grams are converted to pounds. "
                        "Tract proximity uses distance from the tract polygon in EPSG:3310. "
                        f"Dataset page: {TRI_PAGE_URL}"
                    ),
                ),
            )
            cur.execute("SELECT COUNT(*) FROM tri_facility")
            facilities = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM tri_tract")
            tracts = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM tri_facility WHERE geom_3310 IS NULL")
            missing_geom = cur.fetchone()[0]
        conn.commit()

    print(f"Loaded {chemical_count} California TRI chemical rows")
    print(f"Loaded {facilities} California TRI facilities")
    print(f"Computed TRI proximity for {tracts} tracts")
    print(f"Facilities missing geometry: {missing_geom}")


if __name__ == "__main__":
    load_tri()
