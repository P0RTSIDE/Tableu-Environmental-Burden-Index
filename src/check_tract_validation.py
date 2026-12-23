"""Exit with an error if any tract-boundary validation check failed."""

from __future__ import annotations

import os
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
CHECKS = (
    "tract_count",
    "water_tract_count",
    "county_count",
    "tract_geoid_format",
    "tract_geometry_present",
    "tract_srid",
    "county_srid",
    "tract_county_join",
    "tract_leading_zero",
)


def main() -> None:
    load_dotenv(ROOT / ".env")
    conn = psycopg2.connect(
        host=os.environ["POSTGRES_HOST"],
        port=os.environ["POSTGRES_PORT"],
        user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        dbname=os.environ["POSTGRES_DB"],
    )
    with conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT check_name, status, detail
            FROM validation_results
            WHERE check_name = ANY(%s)
            ORDER BY check_name
            """,
            (list(CHECKS),),
        )
        rows = cur.fetchall()
    conn.close()

    found = {name for name, _, _ in rows}
    missing = [name for name in CHECKS if name not in found]
    failed = [(name, detail) for name, status, detail in rows if status != "pass"]
    if missing or failed:
        for name in missing:
            print(f"fail {name}: check did not run")
        for name, detail in failed:
            print(f"fail {name}: {detail}")
        raise SystemExit(1)
    print("All tract-boundary validation checks passed.")


if __name__ == "__main__":
    main()
