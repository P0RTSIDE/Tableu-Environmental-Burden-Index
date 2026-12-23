-- Validate features, scores, quintiles, and benchmark coverage.

DELETE FROM validation_results
WHERE check_name IN (
    'score_feature_count',
    'score_row_count',
    'score_ranges',
    'score_quintiles',
    'score_null_rates',
    'score_flag_counts',
    'score_ces_coverage',
    'score_asthma_by_quintile'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_feature_count',
    CASE WHEN COUNT(*) = 9129 THEN 'pass' ELSE 'fail' END,
    'Feature rows: ' || COUNT(*)::TEXT || '.'
FROM tract_features;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_row_count',
    CASE WHEN COUNT(*) = 9129 THEN 'pass' ELSE 'fail' END,
    'Score rows: ' || COUNT(*)::TEXT
        || '. Scored tracts: ' || COUNT(*) FILTER (WHERE scored)::TEXT
        || '. Incomplete scores: ' || COUNT(*) FILTER (WHERE NOT scored)::TEXT
        || '.'
FROM tract_scores;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_ranges',
    CASE WHEN COUNT(*) FILTER (
        WHERE (hazard_exposure_pct IS NOT NULL AND (hazard_exposure_pct < 0 OR hazard_exposure_pct > 100))
           OR (pollution_proximity_pct IS NOT NULL AND (pollution_proximity_pct < 0 OR pollution_proximity_pct > 100))
           OR (population_vulnerability_pct IS NOT NULL AND (population_vulnerability_pct < 0 OR population_vulnerability_pct > 100))
           OR (cumulative_burden_score IS NOT NULL AND (cumulative_burden_score < 0 OR cumulative_burden_score > 100))
           OR (scored AND cumulative_burden_score IS NULL)
           OR (NOT scored AND cumulative_burden_score IS NOT NULL)
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE (hazard_exposure_pct IS NOT NULL AND (hazard_exposure_pct < 0 OR hazard_exposure_pct > 100))
           OR (pollution_proximity_pct IS NOT NULL AND (pollution_proximity_pct < 0 OR pollution_proximity_pct > 100))
           OR (population_vulnerability_pct IS NOT NULL AND (population_vulnerability_pct < 0 OR population_vulnerability_pct > 100))
           OR (cumulative_burden_score IS NOT NULL AND (cumulative_burden_score < 0 OR cumulative_burden_score > 100))
           OR (scored AND cumulative_burden_score IS NULL)
           OR (NOT scored AND cumulative_burden_score IS NOT NULL)
    )::TEXT || ' score rows failed the 0 to 100 range or scored-flag check.'
FROM tract_scores;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_quintiles',
    CASE WHEN COUNT(*) FILTER (
        WHERE (scored AND (burden_quintile IS NULL OR burden_quintile < 1 OR burden_quintile > 5))
           OR (NOT scored AND burden_quintile IS NOT NULL)
    ) = 0
    AND COUNT(DISTINCT burden_quintile) FILTER (WHERE scored) = 5
    THEN 'pass' ELSE 'fail' END,
    'Quintile counts: '
        || '1=' || COUNT(*) FILTER (WHERE burden_quintile = 1)::TEXT
        || ', 2=' || COUNT(*) FILTER (WHERE burden_quintile = 2)::TEXT
        || ', 3=' || COUNT(*) FILTER (WHERE burden_quintile = 3)::TEXT
        || ', 4=' || COUNT(*) FILTER (WHERE burden_quintile = 4)::TEXT
        || ', 5=' || COUNT(*) FILTER (WHERE burden_quintile = 5)::TEXT
        || '. Unscored tracts with a quintile: '
        || COUNT(*) FILTER (WHERE NOT scored AND burden_quintile IS NOT NULL)::TEXT
        || '.'
FROM tract_scores;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_null_rates',
    'pass',
    'Null counts among ' || COUNT(*)::TEXT || ' tracts: '
        || 'hazard ' || COUNT(*) FILTER (WHERE hazard_exposure_pct IS NULL)::TEXT
        || ', pollution ' || COUNT(*) FILTER (WHERE pollution_proximity_pct IS NULL)::TEXT
        || ', vulnerability ' || COUNT(*) FILTER (WHERE population_vulnerability_pct IS NULL)::TEXT
        || ', cumulative ' || COUNT(*) FILTER (WHERE cumulative_burden_score IS NULL)::TEXT
        || ', asthma ' || COUNT(*) FILTER (WHERE asthma_prevalence IS NULL)::TEXT
        || ', wildfire ' || (SELECT COUNT(*) FROM tract_features WHERE wildfire_risk_score IS NULL)::TEXT
        || ', coastal flood ' || (SELECT COUNT(*) FROM tract_features WHERE coastal_flood_risk_score IS NULL)::TEXT
        || ', poverty ' || (SELECT COUNT(*) FROM tract_features WHERE poverty_rate IS NULL)::TEXT
        || ', income ' || (SELECT COUNT(*) FROM tract_features WHERE median_household_income IS NULL)::TEXT
        || '.'
FROM tract_scores;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_flag_counts',
    'pass',
    'Flag counts: '
        || 'water_tract ' || COUNT(*) FILTER (WHERE data_quality LIKE '%water_tract%')::TEXT
        || ', missing_nri ' || COUNT(*) FILTER (WHERE data_quality LIKE '%missing_nri%')::TEXT
        || ', missing_acs ' || COUNT(*) FILTER (WHERE data_quality LIKE '%missing_acs%')::TEXT
        || ', missing_places ' || COUNT(*) FILTER (WHERE data_quality LIKE '%missing_places%')::TEXT
        || ', incomplete_score ' || COUNT(*) FILTER (WHERE data_quality LIKE '%incomplete_score%')::TEXT
        || ', ok ' || COUNT(*) FILTER (WHERE data_quality = 'ok')::TEXT
        || '.'
FROM tract_scores;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_ces_coverage',
    CASE WHEN COUNT(*) > 0 THEN 'pass' ELSE 'fail' END,
    'CES rows: ' || COUNT(*)::TEXT
        || '. Matched to 2020 tracts: ' || COUNT(*) FILTER (WHERE t.geoid IS NOT NULL)::TEXT
        || '. CES rows with a percentile: ' || COUNT(*) FILTER (WHERE c.ces_percentile IS NOT NULL)::TEXT
        || '. Scored project tracts with a CES percentile: '
        || COUNT(*) FILTER (WHERE s.scored AND c.ces_percentile IS NOT NULL)::TEXT
        || '.'
FROM ces_benchmark c
LEFT JOIN tracts t ON t.geoid = c.geoid
LEFT JOIN tract_scores s ON s.geoid = c.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'score_asthma_by_quintile',
    CASE WHEN COUNT(*) > 0 THEN 'pass' ELSE 'fail' END,
    STRING_AGG(
        'quintile ' || burden_quintile::TEXT
            || ' n=' || n::TEXT
            || ' mean asthma=' || ROUND(mean_asthma::numeric, 2)::TEXT,
        '; '
        ORDER BY burden_quintile
    )
FROM (
    SELECT
        burden_quintile,
        COUNT(*) AS n,
        AVG(asthma_prevalence) AS mean_asthma
    FROM tract_scores
    WHERE burden_quintile IS NOT NULL
      AND asthma_prevalence IS NOT NULL
    GROUP BY burden_quintile
) q;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'score_feature_count',
    'score_row_count',
    'score_ranges',
    'score_quintiles',
    'score_null_rates',
    'score_flag_counts',
    'score_ces_coverage',
    'score_asthma_by_quintile'
)
ORDER BY check_name;
