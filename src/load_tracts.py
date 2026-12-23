"""Load 2020 TIGER/Line California census tracts and counties into PostGIS."""

from __future__ import annotations

import os
import zipfile
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import geopandas as gpd
import pandas as pd
import psycopg2
import requests
from dotenv import load_dotenv
from psycopg2.extras import execute_values
from shapely import make_valid, to_wkb
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.base import BaseGeometry

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
ACCESS_TZ = ZoneInfo("America/Los_Angeles")

TRACT_URL = "https://www2.census.gov/geo/tiger/TIGER2020/TRACT/tl_2020_06_tract.zip"
COUNTY_URL = "https://www2.census.gov/geo/tiger/TIGER2020/COUNTY/tl_2020_us_county.zip"
TALLY_URL = "https://www2.census.gov/geo/docs/maps-data/data/geo_tallies2020/Tract_Block2020.txt"

TRACT_ZIP = RAW_DIR / "tl_2020_06_tract.zip"
COUNTY_ZIP = RAW_DIR / "tl_2020_us_county.zip"
TALLY_FILE = RAW_DIR / "Tract_Block2020.txt"

TRACT_FIELDS = [
    "STATEFP",
    "COUNTYFP",
    "TRACTCE",
    "GEOID",
    "NAME",
    "NAMELSAD",
    "MTFCC",
    "FUNCSTAT",
    "ALAND",
    "AWATER",
    "INTPTLAT",
    "INTPTLON",
]
COUNTY_FIELDS = [
    "STATEFP",
    "COUNTYFP",
    "COUNTYNS",
    "GEOID",
    "NAME",
    "NAMELSAD",
    "LSAD",
    "CLASSFP",
    "MTFCC",
    "FUNCSTAT",
    "ALAND",
    "AWATER",
    "INTPTLAT",
    "INTPTLON",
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


def download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        print(f"Using existing file {dest.name}")
        return
    print(f"Downloading {url}")
    with requests.get(url, stream=True, timeout=120) as response:
        response.raise_for_status()
        tmp = dest.with_suffix(dest.suffix + ".part")
        with tmp.open("wb") as handle:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    handle.write(chunk)
        tmp.replace(dest)


def unzip(zip_path: Path, dest_dir: Path) -> Path:
    dest_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(dest_dir)
    shapefiles = sorted(dest_dir.glob("*.shp"))
    if len(shapefiles) != 1:
        raise RuntimeError(f"Expected one shapefile in {dest_dir}, found {len(shapefiles)}")
    return shapefiles[0]


def require_fields(frame: pd.DataFrame, fields: list[str], label: str) -> None:
    missing = [field for field in fields if field not in frame.columns]
    if missing:
        raise RuntimeError(f"{label} is missing fields: {', '.join(missing)}")


def as_multipolygon(geom: BaseGeometry, geoid: str) -> MultiPolygon:
    if geom is None or geom.is_empty:
        raise RuntimeError(f"Empty geometry for {geoid}")
    if not geom.is_valid:
        geom = make_valid(geom)
    if isinstance(geom, Polygon):
        return MultiPolygon([geom])
    if isinstance(geom, MultiPolygon):
        return geom
    polygons: list[Polygon] = []
    if geom.geom_type == "GeometryCollection":
        for part in geom.geoms:
            if isinstance(part, Polygon):
                polygons.append(part)
            elif isinstance(part, MultiPolygon):
                polygons.extend(part.geoms)
    if not polygons:
        raise RuntimeError(f"Could not convert {geom.geom_type} geometry for {geoid}")
    return MultiPolygon(polygons)


def read_tracts(shapefile: Path) -> gpd.GeoDataFrame:
    tracts = gpd.read_file(shapefile)
    require_fields(tracts, TRACT_FIELDS, "Tract shapefile")
    if tracts.crs is None:
        tracts = tracts.set_crs(4269)
    tracts = tracts.copy()
    tracts["STATEFP"] = tracts["STATEFP"].astype(str).str.zfill(2)
    tracts["COUNTYFP"] = tracts["COUNTYFP"].astype(str).str.zfill(3)
    tracts["TRACTCE"] = tracts["TRACTCE"].astype(str).str.zfill(6)
    tracts["GEOID"] = tracts["GEOID"].astype(str).str.zfill(11)
    expected = tracts["STATEFP"] + tracts["COUNTYFP"] + tracts["TRACTCE"]
    mismatched = tracts.loc[tracts["GEOID"] != expected, "GEOID"]
    if not mismatched.empty:
        raise RuntimeError(f"Tract GEOID does not match component codes: {mismatched.iloc[0]}")
    if not (tracts["STATEFP"] == "06").all():
        raise RuntimeError("Tract file contains a state FIPS other than 06")
    if tracts["GEOID"].duplicated().any():
        raise RuntimeError("Tract file contains duplicate GEOID values")
    tracts["ALAND"] = pd.to_numeric(tracts["ALAND"], errors="raise")
    tracts["AWATER"] = pd.to_numeric(tracts["AWATER"], errors="raise")
    return tracts


def read_counties(shapefile: Path) -> gpd.GeoDataFrame:
    counties = gpd.read_file(shapefile)
    require_fields(counties, COUNTY_FIELDS, "County shapefile")
    if counties.crs is None:
        counties = counties.set_crs(4269)
    counties = counties.loc[counties["STATEFP"].astype(str).str.zfill(2) == "06"].copy()
    counties["STATEFP"] = counties["STATEFP"].astype(str).str.zfill(2)
    counties["COUNTYFP"] = counties["COUNTYFP"].astype(str).str.zfill(3)
    counties["GEOID"] = counties["GEOID"].astype(str).str.zfill(5)
    expected = counties["STATEFP"] + counties["COUNTYFP"]
    mismatched = counties.loc[counties["GEOID"] != expected, "GEOID"]
    if not mismatched.empty:
        raise RuntimeError(f"County GEOID does not match component codes: {mismatched.iloc[0]}")
    if counties["GEOID"].duplicated().any():
        raise RuntimeError("County file contains duplicate California GEOID values")
    return counties


def parse_california_tally(path: Path) -> tuple[int, int]:
    table = pd.read_csv(path, sep="\t", dtype=str)
    table.columns = [column.strip() for column in table.columns]
    row = table.loc[table["STATEFP"].str.strip() == "06"]
    if row.empty:
        raise RuntimeError("California row is missing from the 2020 tract tally")
    tract_count = int(row.iloc[0]["Census Tracts"].replace(",", ""))
    water_count = int(row.iloc[0]["Census Tracts (water only)"].replace(",", ""))
    return tract_count, water_count


def geometry_pair(frame: gpd.GeoDataFrame) -> tuple[gpd.GeoSeries, gpd.GeoSeries]:
    geom_4326 = frame.to_crs(4326).geometry
    geom_3310 = frame.to_crs(3310).geometry
    return geom_4326, geom_3310


def load_boundaries() -> None:
    download(TRACT_URL, TRACT_ZIP)
    download(COUNTY_URL, COUNTY_ZIP)
    download(TALLY_URL, TALLY_FILE)

    tract_shp = unzip(TRACT_ZIP, RAW_DIR / "tl_2020_06_tract")
    county_shp = unzip(COUNTY_ZIP, RAW_DIR / "tl_2020_us_county")

    tracts = read_tracts(tract_shp)
    counties = read_counties(county_shp)
    expected_tracts, expected_water = parse_california_tally(TALLY_FILE)

    county_names = dict(zip(counties["GEOID"], counties["NAMELSAD"], strict=True))
    missing_counties = sorted(set(tracts["STATEFP"] + tracts["COUNTYFP"]) - set(county_names))
    if missing_counties:
        raise RuntimeError(f"Tract county codes missing from the county file: {missing_counties[:5]}")

    tract_4326, tract_3310 = geometry_pair(tracts)
    county_4326, county_3310 = geometry_pair(counties)

    county_rows = []
    for idx, county in counties.iterrows():
        geoid = county["GEOID"]
        county_rows.append(
            (
                geoid,
                county["NAMELSAD"],
                to_wkb(as_multipolygon(county_4326.loc[idx], geoid), hex=True),
                to_wkb(as_multipolygon(county_3310.loc[idx], geoid), hex=True),
            )
        )

    tract_rows = []
    water_tracts = 0
    for idx, tract in tracts.iterrows():
        geoid = tract["GEOID"]
        county_fips = tract["STATEFP"] + tract["COUNTYFP"]
        is_water = bool(tract["ALAND"] == 0)
        water_tracts += int(is_water)
        tract_rows.append(
            (
                geoid,
                tract["STATEFP"],
                county_fips,
                tract["TRACTCE"],
                tract["NAMELSAD"],
                county_names[county_fips],
                float(tract["ALAND"]),
                float(tract["AWATER"]),
                is_water,
                to_wkb(as_multipolygon(tract_4326.loc[idx], geoid), hex=True),
                to_wkb(as_multipolygon(tract_3310.loc[idx], geoid), hex=True),
            )
        )

    access_date = accessed_on()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                TRUNCATE tracts, counties, tri_tract, tract_features, tract_scores
                RESTART IDENTITY CASCADE
                """
            )
            execute_values(
                cur,
                """
                INSERT INTO counties (county_fips, county_name, geom_4326, geom_3310)
                VALUES %s
                """,
                county_rows,
                template="""(
                    %s, %s,
                    ST_Multi(ST_SetSRID(ST_GeomFromWKB(decode(%s, 'hex')), 4326)),
                    ST_Multi(ST_SetSRID(ST_GeomFromWKB(decode(%s, 'hex')), 3310))
                )""",
                page_size=50,
            )
            execute_values(
                cur,
                """
                INSERT INTO tracts (
                    geoid, state_fips, county_fips, tract_code, tract_name, county_name,
                    land_area_m2, water_area_m2, is_water_tract, geom_4326, geom_3310
                )
                VALUES %s
                """,
                tract_rows,
                template="""(
                    %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    ST_Multi(ST_SetSRID(ST_GeomFromWKB(decode(%s, 'hex')), 4326)),
                    ST_Multi(ST_SetSRID(ST_GeomFromWKB(decode(%s, 'hex')), 3310))
                )""",
                page_size=100,
            )
            cur.execute("DELETE FROM source_registry WHERE source_name LIKE 'tiger_2020%%' OR source_name = 'census_2020_tract_tally'")
            execute_values(
                cur,
                """
                INSERT INTO source_registry (source_name, source_url, vintage, accessed_on, notes)
                VALUES %s
                """,
                [
                    (
                        "tiger_2020_ca_tracts",
                        TRACT_URL,
                        "2020 TIGER/Line, legal boundaries as of January 1, 2020",
                        access_date,
                        "California census tracts. Source CRS is NAD83. Stored as EPSG:4326 and EPSG:3310.",
                    ),
                    (
                        "tiger_2020_us_counties",
                        COUNTY_URL,
                        "2020 TIGER/Line, legal boundaries as of January 1, 2020",
                        access_date,
                        "National county file filtered to California state FIPS 06.",
                    ),
                    (
                        "census_2020_tract_tally",
                        TALLY_URL,
                        "2020 Census geographic tallies",
                        access_date,
                        f"California tally used for validation: {expected_tracts} tracts, {expected_water} water-only tracts.",
                    ),
                ],
            )
        conn.commit()

    print(f"Loaded {len(county_rows)} counties and {len(tract_rows)} tracts")
    print(f"Water-only tracts flagged from ALAND = 0: {water_tracts}")
    print(f"Census tally expects {expected_tracts} tracts and {expected_water} water-only tracts")


if __name__ == "__main__":
    load_boundaries()
