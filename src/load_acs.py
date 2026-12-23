"""Load 2020-2024 ACS 5-year tract estimates for California."""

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
RAW_DIR = ROOT / "data" / "raw" / "acs_2024_5yr"
ACCESS_TZ = ZoneInfo("America/Los_Angeles")

SF_BASE = "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF"
GEO_URL = f"{SF_BASE}/documentation/Geos20245YR.txt"
TABLE_URL = f"{SF_BASE}/data/5YRData/{{filename}}"

TABLES = {
    "acsdt5y2024-b01003.dat": ["B01003_E001"],
    "acsdt5y2024-b19013.dat": ["B19013_E001", "B19013_M001"],
    "acsdt5y2024-b17001.dat": ["B17001_E001", "B17001_E002"],
    "acsdt5y2024-b03002.dat": [
        "B03002_E001",
        "B03002_E003",
        "B03002_E004",
        "B03002_E005",
        "B03002_E006",
        "B03002_E007",
        "B03002_E008",
        "B03002_E009",
        "B03002_E012",
    ],
    "acsdt5y2024-c16002.dat": [
        "C16002_E001",
        "C16002_E004",
        "C16002_E007",
        "C16002_E010",
        "C16002_E013",
    ],
    "acsdt5y2024-b25003.dat": ["B25003_E001", "B25003_E003"],
    "acsdt5y2024-b01001.dat": [
        "B01001_E001",
        "B01001_E020",
        "B01001_E021",
        "B01001_E022",
        "B01001_E023",
        "B01001_E024",
        "B01001_E025",
        "B01001_E044",
        "B01001_E045",
        "B01001_E046",
        "B01001_E047",
        "B01001_E048",
        "B01001_E049",
    ],
    "acsdt5y2024-b08201.dat": ["B08201_E001", "B08201_E002"],
}

# Census jam values for missing ACS estimates and margins of error.
JAM_VALUES = {
    -666666666,
    -999999999,
    -888888888,
    -222222222,
    -333333333,
    -555555555,
}

AGE_65_COLS = [
    "B01001_E020",
    "B01001_E021",
    "B01001_E022",
    "B01001_E023",
    "B01001_E024",
    "B01001_E025",
    "B01001_E044",
    "B01001_E045",
    "B01001_E046",
    "B01001_E047",
    "B01001_E048",
    "B01001_E049",
]
LIMITED_ENGLISH_COLS = ["C16002_E004", "C16002_E007", "C16002_E010", "C16002_E013"]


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


def download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        print(f"Using existing file {dest.name}")
        return
    print(f"Downloading {url}")
    with requests.get(url, stream=True, timeout=300) as response:
        response.raise_for_status()
        tmp = dest.with_suffix(dest.suffix + ".part")
        with tmp.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    handle.write(chunk)
        tmp.replace(dest)


def to_number(series: pd.Series) -> pd.Series:
    values = pd.to_numeric(series, errors="coerce")
    return values.mask(values.isin(JAM_VALUES))


def share(numerator: pd.Series, denominator: pd.Series) -> pd.Series:
    valid = numerator.notna() & denominator.notna() & (denominator > 0)
    result = pd.Series(pd.NA, index=numerator.index, dtype="Float64")
    result.loc[valid] = numerator.loc[valid] / denominator.loc[valid]
    return result


def sum_complete(frame: pd.DataFrame, columns: list[str]) -> pd.Series:
    subset = frame[columns]
    complete = subset.notna().all(axis=1)
    result = pd.Series(pd.NA, index=frame.index, dtype="Float64")
    result.loc[complete] = subset.loc[complete].sum(axis=1)
    return result


def read_california_tracts() -> pd.DataFrame:
    geo_path = RAW_DIR / "Geos20245YR.txt"
    geos = pd.read_csv(geo_path, sep="|", dtype=str)
    required = {"SUMLEVEL", "STATE", "GEO_ID", "NAME", "TL_GEO_ID"}
    missing = required - set(geos.columns)
    if missing:
        raise RuntimeError(f"Geography file is missing fields: {', '.join(sorted(missing))}")
    tracts = geos.loc[(geos["SUMLEVEL"] == "140") & (geos["STATE"] == "06"), ["GEO_ID", "NAME", "TL_GEO_ID"]].copy()
    tracts["geoid"] = tracts["TL_GEO_ID"].str.zfill(11)
    if not tracts["GEO_ID"].eq("1400000US" + tracts["geoid"]).all():
        raise RuntimeError("Geography file GEO_ID does not match TL_GEO_ID for a California tract")
    if tracts["geoid"].duplicated().any():
        raise RuntimeError("Geography file contains duplicate California tract GEOIDs")
    if not tracts["geoid"].str.fullmatch(r"06[0-9]{9}").all():
        raise RuntimeError("Geography file contains a California tract GEOID that is not 11 characters")
    return tracts


def read_table(filename: str, columns: list[str]) -> pd.DataFrame:
    path = RAW_DIR / filename
    frame = pd.read_csv(path, sep="|", dtype=str, usecols=["GEO_ID", *columns])
    missing = [column for column in columns if column not in frame.columns]
    if missing:
        raise RuntimeError(f"{filename} is missing fields: {', '.join(missing)}")
    frame = frame.loc[frame["GEO_ID"].str.startswith("1400000US06")].copy()
    for column in columns:
        frame[column] = to_number(frame[column])
    if frame["GEO_ID"].duplicated().any():
        raise RuntimeError(f"{filename} contains duplicate California tract GEO_ID values")
    return frame


def build_acs_frame() -> pd.DataFrame:
    download(GEO_URL, RAW_DIR / "Geos20245YR.txt")
    for filename in TABLES:
        download(TABLE_URL.format(filename=filename), RAW_DIR / filename)

    frame = read_california_tracts()
    for filename, columns in TABLES.items():
        frame = frame.merge(read_table(filename, columns), on="GEO_ID", how="left", validate="one_to_one")

    frame["limited_english_households"] = sum_complete(frame, LIMITED_ENGLISH_COLS)
    frame["age_65_plus"] = sum_complete(frame, AGE_65_COLS)
    frame["poverty_rate"] = share(frame["B17001_E002"], frame["B17001_E001"])
    frame["hispanic_share"] = share(frame["B03002_E012"], frame["B03002_E001"])
    frame["white_nh_share"] = share(frame["B03002_E003"], frame["B03002_E001"])
    frame["black_nh_share"] = share(frame["B03002_E004"], frame["B03002_E001"])
    frame["aian_nh_share"] = share(frame["B03002_E005"], frame["B03002_E001"])
    frame["asian_nh_share"] = share(frame["B03002_E006"], frame["B03002_E001"])
    frame["nhpi_nh_share"] = share(frame["B03002_E007"], frame["B03002_E001"])
    frame["other_nh_share"] = share(frame["B03002_E008"], frame["B03002_E001"])
    frame["two_or_more_nh_share"] = share(frame["B03002_E009"], frame["B03002_E001"])
    frame["limited_english_share"] = share(frame["limited_english_households"], frame["C16002_E001"])
    frame["renter_share"] = share(frame["B25003_E003"], frame["B25003_E001"])
    frame["age_65_plus_share"] = share(frame["age_65_plus"], frame["B01001_E001"])
    frame["no_vehicle_share"] = share(frame["B08201_E002"], frame["B08201_E001"])
    return frame


def sql_value(value):
    if value is None or pd.isna(value):
        return None
    return float(value)


def sql_int(value):
    if value is None or pd.isna(value):
        return None
    return int(value)


def load_acs() -> None:
    frame = build_acs_frame()
    rows = []
    for record in frame.itertuples(index=False):
        rows.append(
            (
                record.geoid,
                record.NAME,
                sql_int(record.B01003_E001),
                sql_value(record.B19013_E001),
                sql_value(record.B19013_M001),
                sql_int(record.B17001_E001),
                sql_int(record.B17001_E002),
                sql_value(record.poverty_rate),
                sql_int(record.B03002_E001),
                sql_value(record.hispanic_share),
                sql_value(record.white_nh_share),
                sql_value(record.black_nh_share),
                sql_value(record.aian_nh_share),
                sql_value(record.asian_nh_share),
                sql_value(record.nhpi_nh_share),
                sql_value(record.other_nh_share),
                sql_value(record.two_or_more_nh_share),
                sql_int(record.C16002_E001),
                sql_int(record.limited_english_households),
                sql_value(record.limited_english_share),
                sql_int(record.B25003_E001),
                sql_int(record.B25003_E003),
                sql_value(record.renter_share),
                sql_int(record.B01001_E001),
                sql_int(record.age_65_plus),
                sql_value(record.age_65_plus_share),
                sql_int(record.B08201_E001),
                sql_int(record.B08201_E002),
                sql_value(record.no_vehicle_share),
                False,
            )
        )

    access_date = accessed_on()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load 2020 tracts before loading ACS estimates")
            cur.execute("TRUNCATE acs_tract")
            execute_values(
                cur,
                """
                INSERT INTO acs_tract (
                    geoid, acs_name, total_population,
                    median_household_income, median_household_income_moe,
                    poverty_universe, poverty_count, poverty_rate,
                    race_universe, hispanic_share, white_nh_share, black_nh_share,
                    aian_nh_share, asian_nh_share, nhpi_nh_share, other_nh_share,
                    two_or_more_nh_share, household_universe, limited_english_households,
                    limited_english_share, occupied_housing_units, renter_occupied_units,
                    renter_share, age_universe, age_65_plus, age_65_plus_share,
                    vehicle_household_universe, households_no_vehicle, no_vehicle_share,
                    matched_to_2020_tract
                )
                VALUES %s
                """,
                rows,
                page_size=500,
            )
            cur.execute(
                """
                UPDATE acs_tract a
                SET matched_to_2020_tract = EXISTS (
                    SELECT 1 FROM tracts t WHERE t.geoid = a.geoid
                )
                """
            )
            cur.execute("DELETE FROM source_registry WHERE source_name = 'acs_2024_5yr_tracts'")
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "acs_2024_5yr_tracts",
                    f"{SF_BASE}/data/5YRData/",
                    "2020-2024 ACS 5-year estimates, census tracts on 2020 Census geography",
                    access_date,
                    (
                        "California tract rows from the table-based ACS summary files. "
                        "Jam values are stored as null. Rates are shares from 0 to 1. "
                        f"Geography file: {GEO_URL}"
                    ),
                ),
            )
            cur.execute("SELECT COUNT(*) FROM acs_tract")
            loaded = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM acs_tract WHERE matched_to_2020_tract")
            matched = cur.fetchone()[0]
        conn.commit()

    print(f"Loaded {loaded} California ACS tract rows")
    print(f"Matched to 2020 tracts: {matched}")


if __name__ == "__main__":
    load_acs()
