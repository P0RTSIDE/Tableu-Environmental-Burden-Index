"""Exit with an error if any score validation check failed. Also record Spearman correlation."""

from __future__ import annotations

import os
from pathlib import Path

import pandas as pd
import psycopg2
from dotenv import load_dotenv
from sqlalchemy import create_engine

ROOT = Path(__file__).resolve().parents[1]
CHECKS = (
    "score_feature_count",
    "score_row_count",
    "score_ranges",
    "score_quintiles",
    "score_null_rates",
    "score_flag_counts",
    "score_ces_coverage",
    "score_asthma_by_quintile",
    "score_spearman_ces",
)


def spearman(left: pd.Series, right: pd.Series) -> float:
    return float(left.rank().corr(right.rank()))


def main() -> None:
    load_dotenv(ROOT / ".env")
    conn = psycopg2.connect(
        host=os.environ["POSTGRES_HOST"],
        port=os.environ["POSTGRES_PORT"],
        user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        dbname=os.environ["POSTGRES_DB"],
    )
    engine = create_engine(
        "postgresql+psycopg2://"
        f"{os.environ['POSTGRES_USER']}:{os.environ['POSTGRES_PASSWORD']}"
        f"@{os.environ['POSTGRES_HOST']}:{os.environ['POSTGRES_PORT']}"
        f"/{os.environ['POSTGRES_DB']}"
    )
    pairs = pd.read_sql(
        """
        SELECT s.cumulative_burden_score, c.ces_percentile
        FROM tract_scores s
        JOIN ces_benchmark c ON c.geoid = s.geoid
        WHERE s.scored
          AND c.ces_percentile IS NOT NULL
        """,
        engine,
    )
    if len(pairs) < 3:
        rho = None
        detail = f"Spearman correlation needs at least 3 paired tracts. Paired tracts: {len(pairs)}."
        status = "fail"
    else:
        rho = spearman(pairs["cumulative_burden_score"], pairs["ces_percentile"])
        detail = (
            f"Spearman correlation between cumulative burden score and CalEnviroScreen 5.0 percentile: "
            f"{rho:.4f} across {len(pairs)} tracts."
        )
        status = "pass"

    with conn, conn.cursor() as cur:
        cur.execute("DELETE FROM validation_results WHERE check_name = 'score_spearman_ces'")
        cur.execute(
            """
            INSERT INTO validation_results (check_name, status, detail)
            VALUES ('score_spearman_ces', %s, %s)
            """,
            (status, detail),
        )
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
    print(detail)
    print("Score validation checks finished with no failures.")


if __name__ == "__main__":
    main()
