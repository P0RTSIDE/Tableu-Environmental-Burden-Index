"""Load CDC PLACES 2025 census tract asthma and COPD estimates for California."""

from __future__ import annotations

import os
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

PLACES_CSV_URL = "https://data.cdc.gov/api/v3/views/yjkw-uj5s/export.csv?accessType=DOWNLOAD"
PLACES_PAGE_URL = "https://data.cdc.gov/500-Cities-Places/PLACES-Census-Tract-Data-GIS-Friendly-Format-2025-/yjkw-uj5s"
RAW_CSV = RAW_DIR / "places_2025_tract_gis.csv"

FIELDS = [
    "StateAbbr",
    "CountyName",
    "CountyFIPS",
    "TractFIPS",
    "TotalPopulation",
    "TotalPop18plus",
    "CASTHMA_CrudePrev",
    "CASTHMA_Crude95CI",
    "COPD_CrudePrev",
    "COPD_Crude95CI",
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
    print(f"Downloading {PLACES_CSV_URL}")
    with requests.get(PLACES_CSV_URL, stream=True, timeout=300) as response:
        response.raise_for_status()
        tmp = RAW_CSV.with_suffix(".csv.part")
        with tmp.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    handle.write(chunk)
        tmp.replace(RAW_CSV)


def parse_int(value) -> int | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip().replace(",", "")
    if text == "":
        return None
    return int(float(text))


def parse_float(value) -> float | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip().replace(",", "")
    if text == "":
        return None
    return float(text)


def parse_text(value) -> str | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip()
    return text or None


def read_california_places() -> pd.DataFrame:
    frame = pd.read_csv(RAW_CSV, dtype=str)
    missing = [field for field in FIELDS if field not in frame.columns]
    if missing:
        raise RuntimeError(f"PLACES file is missing fields: {', '.join(missing)}")
    california = frame.loc[frame["StateAbbr"] == "CA", FIELDS].copy()
    if california.empty:
        raise RuntimeError("PLACES file contains no California rows")
    california["TractFIPS"] = california["TractFIPS"].str.strip().str.zfill(11)
    california["CountyFIPS"] = california["CountyFIPS"].str.strip().str.zfill(5)
    if not california["TractFIPS"].str.fullmatch(r"06[0-9]{9}").all():
        bad = california.loc[~california["TractFIPS"].str.fullmatch(r"06[0-9]{9}"), "TractFIPS"].iloc[0]
        raise RuntimeError(f"PLACES TractFIPS is not an 11-character California GEOID: {bad}")
    if california["TractFIPS"].duplicated().any():
        raise RuntimeError("PLACES file contains duplicate California TractFIPS values")
    prefix_ok = [
        tract.startswith(county)
        for tract, county in zip(california["TractFIPS"], california["CountyFIPS"], strict=True)
    ]
    if not all(prefix_ok):
        raise RuntimeError("PLACES TractFIPS does not start with CountyFIPS")
    return california


def load_places() -> None:
    download()
    frame = read_california_places()
    rows = []
    for record in frame.itertuples(index=False):
        asthma = parse_float(record.CASTHMA_CrudePrev)
        copd = parse_float(record.COPD_CrudePrev)
        for label, value in (("asthma", asthma), ("COPD", copd)):
            if value is not None and (value < 0 or value > 100):
                raise RuntimeError(f"{label} prevalence is outside 0 to 100 for {record.TractFIPS}")
        rows.append(
            (
                record.TractFIPS,
                parse_text(record.CountyName),
                parse_int(record.TotalPopulation),
                parse_int(record.TotalPop18plus),
                asthma,
                parse_text(record.CASTHMA_Crude95CI),
                copd,
                parse_text(record.COPD_Crude95CI),
                False,
            )
        )

    access_date = accessed_on()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load 2020 tracts before loading CDC PLACES estimates")
            cur.execute("TRUNCATE places_tract")
            execute_values(
                cur,
                """
                INSERT INTO places_tract (
                    geoid, county_name, total_population, adult_population,
                    asthma_prevalence, asthma_ci, copd_prevalence, copd_ci,
                    matched_to_2020_tract
                )
                VALUES %s
                """,
                rows,
                page_size=500,
            )
            cur.execute(
                """
                UPDATE places_tract p
                SET matched_to_2020_tract = EXISTS (
                    SELECT 1 FROM tracts t WHERE t.geoid = p.geoid
                )
                """
            )
            cur.execute("DELETE FROM source_registry WHERE source_name = 'cdc_places_2025_tracts'")
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "cdc_places_2025_tracts",
                    PLACES_CSV_URL,
                    "PLACES 2025 release, December 2025; asthma and COPD from 2023 BRFSS; 2020 Census tracts",
                    access_date,
                    (
                        "California rows from the GIS-friendly census tract file. "
                        "Crude prevalence is a percent of adults. "
                        "Asthma stays outside the burden score. "
                        f"Dataset page: {PLACES_PAGE_URL}"
                    ),
                ),
            )
            cur.execute("SELECT COUNT(*) FROM places_tract")
            loaded = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM places_tract WHERE matched_to_2020_tract")
            matched = cur.fetchone()[0]
            cur.execute(
                """
                SELECT COUNT(*)
                FROM tracts t
                LEFT JOIN places_tract p ON p.geoid = t.geoid
                WHERE p.geoid IS NULL
                """
            )
            unmatched_2020 = cur.fetchone()[0]
        conn.commit()

    print(f"Loaded {loaded} California PLACES tract rows")
    print(f"Matched to 2020 tracts: {matched}")
    print(f"2020 tracts with no PLACES row: {unmatched_2020}")


if __name__ == "__main__":
    load_places()
