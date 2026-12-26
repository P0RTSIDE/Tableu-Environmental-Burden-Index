"""Load CalEnviroScreen 5.0 tract scores for benchmark validation."""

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
RAW_CSV = RAW_DIR / "calenviroscreen50_070126.csv"
CES_VERSION = "5.0"

FIELDS = [
    "tract",
    "ACS2024Pop",
    "CIscore",
    "CIscoreP",
    "PollutionP",
    "asthma",
    "cvd",
    "lbw",
    "diabetes",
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


def parse_int(value) -> int | None:
    number = parse_float(value)
    if number is None:
        return None
    return int(number)


def read_ces() -> pd.DataFrame:
    frame = pd.read_csv(RAW_CSV, dtype=str)
    missing = [field for field in FIELDS if field not in frame.columns]
    if missing:
        raise RuntimeError(f"CalEnviroScreen file is missing fields: {', '.join(missing)}")
    frame = frame.loc[:, FIELDS].copy()
    frame["tract"] = frame["tract"].str.strip().str.zfill(11)
    if not frame["tract"].str.fullmatch(r"06[0-9]{9}").all():
        bad = frame.loc[~frame["tract"].str.fullmatch(r"06[0-9]{9}"), "tract"].iloc[0]
        raise RuntimeError(f"CalEnviroScreen tract is not an 11-character California GEOID: {bad}")
    if frame["tract"].duplicated().any():
        raise RuntimeError("CalEnviroScreen file contains duplicate tract values")
    return frame


def load_ces() -> None:
    download()
    frame = read_ces()
    rows = []
    for record in frame.itertuples(index=False):
        rows.append(
            (
                record.tract,
                CES_VERSION,
                parse_float(record.CIscore),
                parse_float(record.CIscoreP),
                parse_int(record.ACS2024Pop),
                parse_float(record.PollutionP),
                parse_float(record.asthma),
                parse_float(record.cvd),
                parse_float(record.lbw),
                parse_float(record.diabetes),
            )
        )
    access_date = accessed_on()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load 2020 tracts before loading CalEnviroScreen scores")
            cur.execute(
                """
                ALTER TABLE ces_benchmark
                    ADD COLUMN IF NOT EXISTS pollution_percentile DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS asthma_ed_rate DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS heart_attack_ed_rate DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS low_birth_weight_pct DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS diabetes_prevalence DOUBLE PRECISION
                """
            )
            cur.execute("TRUNCATE ces_benchmark")
            execute_values(
                cur,
                """
                INSERT INTO ces_benchmark (
                    geoid, ces_version, ces_score, ces_percentile, ces_population,
                    pollution_percentile, asthma_ed_rate, heart_attack_ed_rate,
                    low_birth_weight_pct, diabetes_prevalence
                )
                VALUES %s
                """,
                rows,
                page_size=500,
            )
            cur.execute("DELETE FROM source_registry WHERE source_name = 'calenviroscreen_5_0'")
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "calenviroscreen_5_0",
                    CES_CSV_URL,
                    "CalEnviroScreen 5.0, July 2026; CSV updated October 1, 2026; 2020 census tracts",
                    access_date,
                    (
                        "Benchmark and health comparison fields. CIscore, PollutionP, "
                        "asthma ER visits, heart attack ER visits, low birth weight, "
                        "and diabetes stay outside the burden score. "
                        f"Dataset page: {CES_PAGE_URL}"
                    ),
                ),
            )
            cur.execute("SELECT COUNT(*) FROM ces_benchmark")
            loaded = cur.fetchone()[0]
            cur.execute(
                """
                SELECT COUNT(*)
                FROM ces_benchmark c
                JOIN tracts t ON t.geoid = c.geoid
                """
            )
            matched = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM ces_benchmark WHERE ces_percentile IS NULL")
            missing_pct = cur.fetchone()[0]
        conn.commit()

    print(f"Loaded {loaded} CalEnviroScreen 5.0 tract rows")
    print(f"Matched to 2020 tracts: {matched}")
    print(f"CES rows with no percentile: {missing_pct}")


if __name__ == "__main__":
    load_ces()
