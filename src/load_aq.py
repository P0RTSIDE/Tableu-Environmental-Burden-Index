"""Load CalEnviroScreen 5.0 tract PM2.5 and ozone values for California."""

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

CES_CSV_URL = (
    "https://data.ca.gov/dataset/72b28c84-ceac-4886-9f71-d422470d2223/"
    "resource/c4e277e0-cf23-4a8f-b07e-c8544c5d3d2b/download/calenviroscreen50_070126.csv"
)
CES_PAGE_URL = "https://data.ca.gov/dataset/calenviroscreen-5-0"
CES_REPORT_URL = "https://oehha.ca.gov/sites/default/files/media/2026-06/calenviroscreen50reportf2026.pdf"
RAW_CSV = RAW_DIR / "calenviroscreen50_070126.csv"
SOURCE_VINTAGE = (
    "CalEnviroScreen 5.0; PM2.5 annual mean 2022-2024 excluding wildfire smoke days, ug/m3; "
    "ozone summer mean of daily maximum 8-hour concentration 2022-2024, ppm"
)

FIELDS = ["tract", "pm", "ozone"]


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
    print(f"Downloading {CES_CSV_URL}")
    with requests.get(CES_CSV_URL, stream=True, timeout=300) as response:
        response.raise_for_status()
        tmp = RAW_CSV.with_suffix(".csv.part")
        with tmp.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    handle.write(chunk)
        tmp.replace(RAW_CSV)


def parse_float(value) -> float | None:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip()
    if text == "":
        return None
    return float(text)


def read_air_quality() -> pd.DataFrame:
    frame = pd.read_csv(RAW_CSV, dtype=str)
    missing = [field for field in FIELDS if field not in frame.columns]
    if missing:
        raise RuntimeError(f"CalEnviroScreen file is missing fields: {', '.join(missing)}")
    frame = frame.loc[:, FIELDS].copy()
    frame["tract"] = frame["tract"].str.strip().str.zfill(11)
    if not frame["tract"].str.fullmatch(r"06[0-9]{9}").all():
        bad = frame.loc[~frame["tract"].str.fullmatch(r"06[0-9]{9}"), "tract"].iloc[0]
        raise RuntimeError(f"Air quality tract is not an 11-character California GEOID: {bad}")
    if frame["tract"].duplicated().any():
        raise RuntimeError("Air quality file contains duplicate tract values")
    return frame


def load_aq() -> None:
    download()
    frame = read_air_quality()
    rows = []
    for record in frame.itertuples(index=False):
        pm25 = parse_float(record.pm)
        ozone = parse_float(record.ozone)
        if pm25 is None or ozone is None:
            raise RuntimeError(f"Air quality values are missing for tract {record.tract}")
        if pm25 < 0 or ozone < 0:
            raise RuntimeError(f"Air quality values are negative for tract {record.tract}")
        rows.append((record.tract, pm25, ozone, SOURCE_VINTAGE))

    access_date = accessed_on()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load 2020 tracts before loading air quality values")
            cur.execute("TRUNCATE aq_tract")
            execute_values(
                cur,
                """
                INSERT INTO aq_tract (geoid, pm25, ozone, source_vintage)
                VALUES %s
                """,
                rows,
                page_size=500,
            )
            cur.execute("DELETE FROM source_registry WHERE source_name = 'ces50_pm25_ozone'")
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "ces50_pm25_ozone",
                    CES_CSV_URL,
                    SOURCE_VINTAGE,
                    access_date,
                    (
                        "Tract PM2.5 and ozone values published in the CalEnviroScreen 5.0 CSV. "
                        "These values are stored for review and export. "
                        f"Dataset page: {CES_PAGE_URL}. Report: {CES_REPORT_URL}"
                    ),
                ),
            )
            cur.execute("SELECT COUNT(*) FROM aq_tract")
            loaded = cur.fetchone()[0]
            cur.execute(
                """
                SELECT COUNT(*)
                FROM aq_tract a
                JOIN tracts t ON t.geoid = a.geoid
                """
            )
            matched = cur.fetchone()[0]
            cur.execute(
                """
                SELECT COUNT(*)
                FROM tracts t
                LEFT JOIN aq_tract a ON a.geoid = t.geoid
                WHERE a.geoid IS NULL
                """
            )
            unmatched_2020 = cur.fetchone()[0]
        conn.commit()

    print(f"Loaded {loaded} tract air quality rows")
    print(f"Matched to 2020 tracts: {matched}")
    print(f"2020 tracts with no air quality row: {unmatched_2020}")


if __name__ == "__main__":
    load_aq()
