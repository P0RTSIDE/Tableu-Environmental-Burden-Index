"""Exit with an error if any National Risk Index validation check failed."""

from __future__ import annotations

import os
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
CHECKS = (
    "nri_row_count",
    "nri_geoid_format",
    "nri_score_range",
    "nri_match_to_2020",
    "nri_unmatched_2020_tracts",
    "nri_null_rates",
    "nri_coastal_flood_nulls",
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
    failed = [(name, detail) for name, status, detail in rows if status == "fail"]
    warned = [(name, detail) for name, status, detail in rows if status == "warn"]
    if missing or failed:
        for name in missing:
            print(f"fail {name}: check did not run")
        for name, detail in failed:
            print(f"fail {name}: {detail}")
        raise SystemExit(1)
    for name, detail in warned:
        print(f"warn {name}: {detail}")
    print("National Risk Index validation checks finished with no failures.")


if __name__ == "__main__":
    main()
