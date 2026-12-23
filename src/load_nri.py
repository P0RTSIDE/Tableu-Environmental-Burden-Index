"""Load FEMA National Risk Index v1.20 California tract attributes."""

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

NRI_QUERY_URL = (
    "https://services.arcgis.com/XG15cJAlne2vxtgt/arcgis/rest/services/"
    "National_Risk_Index_Census_Tracts/FeatureServer/0/query"
)
NRI_ITEM_URL = "https://fema.maps.arcgis.com/home/item.html?id=9da4eeb936544335a6db0cd7a8448a51"
RAW_CSV = RAW_DIR / "nri_v120_ca_tracts.csv"
PAGE_SIZE = 2000
EXPECTED_VERSION = "December 2025"

FIELDS = [
    "TRACTFIPS",
    "NRI_ID",
    "POPULATION",
    "RISK_SCORE",
    "WFIR_RISKS",
    "IFLD_RISKS",
    "CFLD_RISKS",
    "HWAV_RISKS",
    "ERQK_RISKS",
    "SOVI_SCORE",
    "RESL_SCORE",
    "NRI_VER",
    "STATEFIPS",
]
SCORE_FIELDS = [
    "RISK_SCORE",
    "WFIR_RISKS",
    "IFLD_RISKS",
    "CFLD_RISKS",
    "HWAV_RISKS",
    "ERQK_RISKS",
    "SOVI_SCORE",
    "RESL_SCORE",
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


def fetch_page(offset: int) -> dict:
    response = requests.get(
        NRI_QUERY_URL,
        params={
            "where": "STATEFIPS='06'",
            "outFields": ",".join(FIELDS),
            "returnGeometry": "false",
            "orderByFields": "TRACTFIPS",
            "resultOffset": offset,
            "resultRecordCount": PAGE_SIZE,
            "f": "json",
        },
        timeout=120,
    )
    response.raise_for_status()
    payload = response.json()
    if "error" in payload:
        raise RuntimeError(f"NRI query failed: {payload['error']}")
    return payload


def download_california_nri() -> pd.DataFrame:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    if RAW_CSV.exists() and RAW_CSV.stat().st_size > 0:
        print(f"Using existing file {RAW_CSV.name}")
        frame = pd.read_csv(RAW_CSV, dtype={"TRACTFIPS": str, "NRI_ID": str, "STATEFIPS": str, "NRI_VER": str})
        return frame

    print(f"Querying {NRI_QUERY_URL}")
    rows: list[dict] = []
    offset = 0
    while True:
        payload = fetch_page(offset)
        features = payload.get("features") or []
        if not features:
            break
        rows.extend(feature["attributes"] for feature in features)
        offset += len(features)
        print(f"Fetched {offset} California NRI tracts")
        if len(features) < PAGE_SIZE and not payload.get("exceededTransferLimit"):
            break

    if not rows:
        raise RuntimeError("NRI query returned no California tracts")

    frame = pd.DataFrame(rows)
    missing = [field for field in FIELDS if field not in frame.columns]
    if missing:
        raise RuntimeError(f"NRI response is missing fields: {', '.join(missing)}")
    frame = frame[FIELDS]
    frame.to_csv(RAW_CSV, index=False)
    return frame


def clean_nri(frame: pd.DataFrame) -> pd.DataFrame:
    missing = [field for field in FIELDS if field not in frame.columns]
    if missing:
        raise RuntimeError(f"NRI file is missing fields: {', '.join(missing)}")

    cleaned = frame.copy()
    cleaned["STATEFIPS"] = cleaned["STATEFIPS"].astype(str).str.zfill(2)
    cleaned["TRACTFIPS"] = cleaned["TRACTFIPS"].astype(str).str.replace(r"\.0$", "", regex=True).str.zfill(11)
    cleaned["NRI_ID"] = cleaned["NRI_ID"].astype(str)
    cleaned["NRI_VER"] = cleaned["NRI_VER"].astype(str)

    if not (cleaned["STATEFIPS"] == "06").all():
        raise RuntimeError("NRI file contains a state FIPS other than 06")
    if not cleaned["TRACTFIPS"].str.fullmatch(r"06[0-9]{9}").all():
        bad = cleaned.loc[~cleaned["TRACTFIPS"].str.fullmatch(r"06[0-9]{9}"), "TRACTFIPS"].iloc[0]
        raise RuntimeError(f"NRI TRACTFIPS is not an 11-character California GEOID: {bad}")
    if cleaned["TRACTFIPS"].duplicated().any():
        raise RuntimeError("NRI file contains duplicate TRACTFIPS values")
    versions = sorted(cleaned["NRI_VER"].dropna().unique())
    if versions != [EXPECTED_VERSION]:
        raise RuntimeError(f"Unexpected NRI version values: {versions}")

    cleaned["POPULATION"] = pd.to_numeric(cleaned["POPULATION"], errors="coerce")
    for field in SCORE_FIELDS:
        cleaned[field] = pd.to_numeric(cleaned[field], errors="coerce")
        out_of_range = cleaned[field].dropna()
        if ((out_of_range < 0) | (out_of_range > 100)).any():
            raise RuntimeError(f"{field} has a value outside 0 to 100")
    return cleaned


def null_or_value(value):
    if pd.isna(value):
        return None
    return value


def load_nri() -> None:
    frame = clean_nri(download_california_nri())
    rows = []
    for record in frame.itertuples(index=False):
        population = None if pd.isna(record.POPULATION) else int(record.POPULATION)
        rows.append(
            (
                record.TRACTFIPS,
                record.NRI_ID,
                population,
                null_or_value(record.RISK_SCORE),
                null_or_value(record.WFIR_RISKS),
                null_or_value(record.IFLD_RISKS),
                null_or_value(record.CFLD_RISKS),
                null_or_value(record.HWAV_RISKS),
                null_or_value(record.ERQK_RISKS),
                null_or_value(record.SOVI_SCORE),
                null_or_value(record.RESL_SCORE),
            )
        )

    access_date = accessed_on()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            tract_count = cur.fetchone()[0]
            if tract_count == 0:
                raise RuntimeError("Load 2020 tracts before loading National Risk Index attributes")

            cur.execute("TRUNCATE nri_tract")
            execute_values(
                cur,
                """
                INSERT INTO nri_tract (
                    geoid, nri_id, population_2020, risk_score,
                    wildfire_risk_score, inland_flood_risk_score, coastal_flood_risk_score,
                    heat_wave_risk_score, earthquake_risk_score,
                    social_vulnerability_score, community_resilience_score,
                    matched_to_2020_tract
                )
                VALUES %s
                """,
                [row + (False,) for row in rows],
                page_size=500,
            )
            cur.execute(
                """
                UPDATE nri_tract n
                SET matched_to_2020_tract = EXISTS (
                    SELECT 1 FROM tracts t WHERE t.geoid = n.geoid
                )
                """
            )
            cur.execute("DELETE FROM source_registry WHERE source_name = 'fema_nri_v120_tracts'")
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "fema_nri_v120_tracts",
                    NRI_QUERY_URL,
                    "December 2025 v1.20, census tract boundaries from 2021 TIGER/Line",
                    access_date,
                    (
                        "California rows queried from the FEMA National Risk Index Census Tracts "
                        f"feature service. Item page: {NRI_ITEM_URL}. "
                        "Joined to 2020 tracts on GEOID. Unmatched rows stay flagged."
                    ),
                ),
            )
            cur.execute("SELECT COUNT(*) FROM nri_tract")
            loaded = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM nri_tract WHERE matched_to_2020_tract")
            matched = cur.fetchone()[0]
            cur.execute(
                """
                SELECT COUNT(*)
                FROM tracts t
                LEFT JOIN nri_tract n ON n.geoid = t.geoid
                WHERE n.geoid IS NULL
                """
            )
            unmatched_2020 = cur.fetchone()[0]
        conn.commit()

    print(f"Loaded {loaded} California NRI tracts")
    print(f"Matched to 2020 tracts: {matched}")
    print(f"2020 tracts with no NRI row: {unmatched_2020}")


if __name__ == "__main__":
    load_nri()
