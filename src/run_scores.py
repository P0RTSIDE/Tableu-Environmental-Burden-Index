"""Build tract features and cumulative burden scores."""

from __future__ import annotations

import os
from pathlib import Path

import psycopg2
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
WEIGHTS_PATH = ROOT / "config" / "weights.yaml"
FEATURE_SQL = ROOT / "sql" / "07_features.sql"
SCORE_SQL = ROOT / "sql" / "08_scores.sql"


def db_connect():
    load_dotenv(ROOT / ".env")
    return psycopg2.connect(
        host=os.environ["POSTGRES_HOST"],
        port=os.environ["POSTGRES_PORT"],
        user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        dbname=os.environ["POSTGRES_DB"],
    )


def read_weights() -> dict[str, float]:
    weights: dict[str, float] = {}
    for raw_line in WEIGHTS_PATH.read_text().splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line:
            continue
        key, value = line.split(":", 1)
        weights[key.strip()] = float(value.strip())
    required = ("hazard_exposure", "pollution_proximity", "population_vulnerability")
    missing = [key for key in required if key not in weights]
    if missing:
        raise RuntimeError(f"weights.yaml is missing: {', '.join(missing)}")
    total = sum(weights[key] for key in required)
    if abs(total - 1.0) > 1e-6:
        raise RuntimeError(f"Score weights must sum to 1, found {total}")
    return weights


def run_scores() -> None:
    weights = read_weights()
    with db_connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM tracts")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load 2020 tracts before scoring")
            cur.execute("SELECT COUNT(*) FROM tri_tract")
            if cur.fetchone()[0] == 0:
                raise RuntimeError("Load TRI proximity before scoring")
            cur.execute(FEATURE_SQL.read_text())
            cur.execute(
                SCORE_SQL.read_text(),
                {
                    "hazard_weight": weights["hazard_exposure"],
                    "pollution_weight": weights["pollution_proximity"],
                    "vulnerability_weight": weights["population_vulnerability"],
                },
            )
            cur.execute("SELECT COUNT(*) FROM tract_features")
            features = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM tract_scores")
            scores = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM tract_scores WHERE scored")
            scored = cur.fetchone()[0]
        conn.commit()

    print(f"Feature rows: {features}")
    print(f"Score rows: {scores}")
    print(f"Tracts with a cumulative score: {scored}")
    print(
        "Weights: "
        f"hazard {weights['hazard_exposure']}, "
        f"pollution {weights['pollution_proximity']}, "
        f"vulnerability {weights['population_vulnerability']}"
    )


if __name__ == "__main__":
    run_scores()
