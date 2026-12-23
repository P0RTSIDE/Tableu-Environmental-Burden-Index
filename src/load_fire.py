"""Load 2025 FIRMS fire detections and HMS smoke days for California tracts."""

from __future__ import annotations

import os
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import geopandas as gpd
import pandas as pd
import psycopg2
import requests
from dotenv import load_dotenv
from psycopg2.extras import execute_values
from sqlalchemy import create_engine

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
ACCESS_TZ = ZoneInfo("America/Los_Angeles")
YEAR = 2025

FIRMS_CSV_URL = (
    "https://firms.modaps.eosdis.nasa.gov/data/country/viirs-jpss1/2025/"
    "viirs-jpss1_2025_United_States.csv"
)
FIRMS_PAGE_URL = "https://firms.modaps.eosdis.nasa.gov/descriptions/FIRMS_VIIRS_Firehotspots.html"
HMS_ZIP_URL = (
    "https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS/Smoke_Polygons/"
    "Shapefile/Annual_Bundles/hms_smoke2025.zip"
)
HMS_PAGE_URL = "https://www.ospo.noaa.gov/products/land/hms.html"

FIRMS_CSV = RAW_DIR / "firms" / "viirs-jpss1_2025_United_States.csv"
HMS_ZIP = RAW_DIR / "hms" / "hms_smoke2025.zip"

FIRMS_FIELDS = [
    "latitude",
    "longitude",
    "acq_date",
    "acq_time",
    "satellite",
    "confidence",
    "version",
    "type",
]
HMS_FIELDS = ["Satellite", "Start", "End", "Density"]
KEEP_CONFIDENCE = {"n", "h"}
KEEP_DENSITY = {"Light", "Medium", "Heavy"}
VEGETATION_FIRE_TYPE = 0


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


def engine():
    load_dotenv(ROOT / ".env")
    return create_engine(
        "postgresql+psycopg2://"
        f"{os.environ['POSTGRES_USER']}:{os.environ['POSTGRES_PASSWORD']}"
        f"@{os.environ['POSTGRES_HOST']}:{os.environ['POSTGRES_PORT']}"
        f"/{os.environ['POSTGRES_DB']}"
    )


def download(url: str, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.stat().st_size > 0:
        print(f"Using existing file {path.name}")
        return
    print(f"Downloading {url}")
    with requests.get(url, stream=True, timeout=300) as response:
        response.raise_for_status()
        tmp = path.with_suffix(path.suffix + ".part")
        with tmp.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    handle.write(chunk)
        tmp.replace(path)


def hms_date(value: str):
    text = str(value).strip()
    yearday = text.split()[0]
    if len(yearday) != 7 or not yearday.isdigit():
        raise RuntimeError(f"HMS Start value is not YYYYDDD HHMM: {value}")
    year = int(yearday[:4])
    day_of_year = int(yearday[4:7])
    if year != YEAR:
        raise RuntimeError(f"HMS Start year is {year}, expected {YEAR}")
    if day_of_year < 1 or day_of_year > 366:
        raise RuntimeError(f"HMS Start day of year is out of range: {value}")
    return (datetime(year, 1, 1) + timedelta(days=day_of_year - 1)).date()


def read_tracts() -> gpd.GeoDataFrame:
    tracts = gpd.read_postgis(
        "SELECT geoid, geom_4326 AS geom FROM tracts ORDER BY geoid",
        engine(),
        geom_col="geom",
    )
    if len(tracts) != 9129:
        raise RuntimeError(f"Expected 9129 tracts before the fire load, found {len(tracts)}")
    tracts["geoid"] = tracts["geoid"].astype(str).str.zfill(11)
    return tracts


def read_detections(tracts: gpd.GeoDataFrame) -> tuple[pd.Series, dict[str, int]]:
    frame = pd.read_csv(FIRMS_CSV)
    missing = [field for field in FIRMS_FIELDS if field not in frame.columns]
    if missing:
        raise RuntimeError(f"FIRMS file is missing fields: {', '.join(missing)}")

    satellites = set(frame["satellite"].dropna().astype(str).unique())
    if satellites != {"N20"}:
        raise RuntimeError(f"Unexpected FIRMS satellite values: {sorted(satellites)}")
    versions = set(pd.to_numeric(frame["version"], errors="coerce").dropna().astype(int).unique())
    if versions != {2}:
        raise RuntimeError(f"Unexpected FIRMS version values: {sorted(versions)}")

    frame["acq_date"] = pd.to_datetime(frame["acq_date"], errors="coerce")
    if frame["acq_date"].isna().any():
        raise RuntimeError("FIRMS file contains an unreadable acquisition date")
    if frame["acq_date"].dt.year.min() != YEAR or frame["acq_date"].dt.year.max() != YEAR:
        raise RuntimeError("FIRMS file contains dates outside 2025")

    stats = {
        "firms_rows": int(len(frame)),
        "firms_type0": int((frame["type"] == VEGETATION_FIRE_TYPE).sum()),
        "firms_low_confidence": int((frame["confidence"] == "l").sum()),
    }

    kept = frame.loc[
        (frame["type"] == VEGETATION_FIRE_TYPE) & (frame["confidence"].isin(KEEP_CONFIDENCE))
    ].copy()
    stats["firms_kept"] = int(len(kept))

    minx, miny, maxx, maxy = tracts.total_bounds
    kept = kept.loc[
        kept["longitude"].between(minx, maxx) & kept["latitude"].between(miny, maxy)
    ].copy()
    stats["firms_in_ca_bounds"] = int(len(kept))

    points = gpd.GeoDataFrame(
        kept,
        geometry=gpd.points_from_xy(kept["longitude"], kept["latitude"]),
        crs="EPSG:4326",
    )
    points["det_id"] = range(len(points))
    joined = gpd.sjoin(points, tracts[["geoid", "geom"]], predicate="intersects", how="inner")
    joined = joined.sort_values(["det_id", "geoid"]).drop_duplicates("det_id")
    stats["firms_in_tracts"] = int(len(joined))
    stats["firms_outside_tracts"] = stats["firms_in_ca_bounds"] - stats["firms_in_tracts"]

    counts = joined.groupby("geoid").size()
    return counts, stats


def read_smoke_days(tracts: gpd.GeoDataFrame) -> tuple[pd.Series, dict[str, int]]:
    smoke = gpd.read_file(f"zip://{HMS_ZIP}")
    missing = [field for field in HMS_FIELDS if field not in smoke.columns]
    if missing:
        raise RuntimeError(f"HMS file is missing fields: {', '.join(missing)}")
    if smoke.crs is None:
        raise RuntimeError("HMS shapefile has no coordinate reference system")
    smoke = smoke.to_crs("EPSG:4326")

    densities = set(smoke["Density"].dropna().astype(str).unique())
    unexpected = densities - KEEP_DENSITY
    if unexpected:
        raise RuntimeError(f"Unexpected HMS density values: {sorted(unexpected)}")

    smoke = smoke.loc[smoke["Density"].isin(KEEP_DENSITY)].copy()
    smoke["smoke_date"] = smoke["Start"].map(hms_date)
    invalid = int((~smoke.geometry.is_valid).sum())
    if invalid:
        smoke["geometry"] = smoke.geometry.make_valid()
    smoke = smoke.loc[smoke.geometry.notna() & ~smoke.geometry.is_empty].copy()

    stats = {
        "hms_rows": int(len(smoke)),
        "hms_invalid_fixed": invalid,
        "hms_days": int(smoke["smoke_date"].nunique()),
    }

    minx, miny, maxx, maxy = tracts.total_bounds
    smoke = smoke.cx[minx:maxx, miny:maxy].copy()
    stats["hms_in_ca_bounds"] = int(len(smoke))
    stats["hms_ca_days"] = int(smoke["smoke_date"].nunique())

    joined = gpd.sjoin(
        smoke[["smoke_date", "geometry"]],
        tracts[["geoid", "geom"]],
        predicate="intersects",
        how="inner",
    )
    stats["hms_tract_intersections"] = int(len(joined))
    days = joined.groupby("geoid")["smoke_date"].nunique()
    return days, stats


def load_fire() -> None:
    download(FIRMS_CSV_URL, FIRMS_CSV)
    download(HMS_ZIP_URL, HMS_ZIP)

    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load 2020 tracts before loading fire and smoke measures")

    tracts = read_tracts()
    detection_counts, fire_stats = read_detections(tracts)
    smoke_days, smoke_stats = read_smoke_days(tracts)

    rows = []
    for geoid in tracts["geoid"]:
        rows.append(
            (
                geoid,
                YEAR,
                int(detection_counts.get(geoid, 0)),
                int(smoke_days.get(geoid, 0)),
            )
        )

    access_date = accessed_on()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE fire_tract_year")
            execute_values(
                cur,
                """
                INSERT INTO fire_tract_year (geoid, year, detection_count, smoke_days)
                VALUES %s
                """,
                rows,
                page_size=500,
            )
            cur.execute("DELETE FROM source_registry WHERE source_name IN ('firms_viirs_n20_2025', 'hms_smoke_2025')")
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "firms_viirs_n20_2025",
                    FIRMS_CSV_URL,
                    "VIIRS NOAA-20 2025 United States yearly detections, Collection 2 standard processing",
                    access_date,
                    (
                        "detection_count is the number of type 0 presumed vegetation fire pixels "
                        "with nominal or high confidence whose center falls in the 2020 tract. "
                        f"Attribute definitions: {FIRMS_PAGE_URL}"
                    ),
                ),
            )
            cur.execute(
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    "hms_smoke_2025",
                    HMS_ZIP_URL,
                    "NOAA HMS smoke polygons, calendar year 2025",
                    access_date,
                    (
                        "smoke_days is the number of 2025 dates on which any Light, Medium, or Heavy "
                        "HMS smoke polygon intersects the 2020 tract. "
                        f"Product page: {HMS_PAGE_URL}"
                    ),
                ),
            )
            cur.execute("SELECT COUNT(*) FROM fire_tract_year")
            loaded = cur.fetchone()[0]
            cur.execute(
                """
                SELECT
                    COALESCE(SUM(detection_count), 0),
                    COALESCE(SUM(smoke_days), 0),
                    COUNT(*) FILTER (WHERE detection_count > 0),
                    COUNT(*) FILTER (WHERE smoke_days > 0),
                    COALESCE(MAX(detection_count), 0),
                    COALESCE(MAX(smoke_days), 0)
                FROM fire_tract_year
                WHERE year = %s
                """,
                (YEAR,),
            )
            totals = cur.fetchone()
        conn.commit()

    print(f"FIRMS rows: {fire_stats['firms_rows']}")
    print(f"FIRMS type 0 rows: {fire_stats['firms_type0']}")
    print(f"FIRMS kept after confidence filter: {fire_stats['firms_kept']}")
    print(f"FIRMS detections inside California tracts: {fire_stats['firms_in_tracts']}")
    print(f"FIRMS California-bound detections outside tracts: {fire_stats['firms_outside_tracts']}")
    print(f"HMS smoke polygons: {smoke_stats['hms_rows']}")
    print(f"HMS invalid geometries repaired: {smoke_stats['hms_invalid_fixed']}")
    print(f"HMS polygons intersecting California bounds: {smoke_stats['hms_in_ca_bounds']}")
    print(f"Loaded {loaded} tract-year fire rows")
    print(f"Total detections assigned to tracts: {totals[0]}")
    print(f"Sum of tract smoke days: {totals[1]}")
    print(f"Tracts with at least one detection: {totals[2]}")
    print(f"Tracts with at least one smoke day: {totals[3]}")
    print(f"Maximum detections in one tract: {totals[4]}")
    print(f"Maximum smoke days in one tract: {totals[5]}")


if __name__ == "__main__":
    load_fire()
