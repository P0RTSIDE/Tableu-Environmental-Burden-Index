-- Validate CalEnviroScreen 5.0 benchmark rows joined to 2020 tracts.

DELETE FROM validation_results
WHERE check_name IN (
    'ces_row_count',
    'ces_geoid_format',
    'ces_match_to_2020',
    'ces_unmatched_2020_tracts',
    'ces_null_rates',
    'ces_value_ranges'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'ces_row_count',
    CASE WHEN COUNT(*) > 0 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' CalEnviroScreen tract rows.'
FROM ces_benchmark;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'ces_geoid_format',
    CASE WHEN COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11)::TEXT
        || ' CalEnviroScreen GEOID values failed the 11-character California check.'
FROM ces_benchmark;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'ces_match_to_2020',
    CASE WHEN COUNT(*) FILTER (WHERE t.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE t.geoid IS NOT NULL)::TEXT || ' of ' || COUNT(*)::TEXT
        || ' CalEnviroScreen rows match a 2020 tract GEOID. '
        || COUNT(*) FILTER (WHERE t.geoid IS NULL)::TEXT
        || ' CalEnviroScreen rows have no 2020 tract match.'
FROM ces_benchmark c
LEFT JOIN tracts t ON t.geoid = c.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'ces_unmatched_2020_tracts',
    CASE WHEN COUNT(*) FILTER (WHERE c.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE c.geoid IS NULL)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' 2020 tracts have no CalEnviroScreen row.'
FROM tracts t
LEFT JOIN ces_benchmark c ON c.geoid = t.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'ces_null_rates',
    'pass',
    'Null counts among ' || COUNT(*)::TEXT || ' CalEnviroScreen rows: '
        || 'score ' || COUNT(*) FILTER (WHERE ces_score IS NULL)::TEXT
        || ', percentile ' || COUNT(*) FILTER (WHERE ces_percentile IS NULL)::TEXT
        || ', population ' || COUNT(*) FILTER (WHERE ces_population IS NULL)::TEXT
        || ', pollution percentile ' || COUNT(*) FILTER (WHERE pollution_percentile IS NULL)::TEXT
        || ', asthma ER ' || COUNT(*) FILTER (WHERE asthma_ed_rate IS NULL)::TEXT
        || ', heart attack ER ' || COUNT(*) FILTER (WHERE heart_attack_ed_rate IS NULL)::TEXT
        || ', low birth weight ' || COUNT(*) FILTER (WHERE low_birth_weight_pct IS NULL)::TEXT
        || ', diabetes ' || COUNT(*) FILTER (WHERE diabetes_prevalence IS NULL)::TEXT
        || '.'
FROM ces_benchmark;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'ces_value_ranges',
    CASE WHEN COUNT(*) FILTER (
        WHERE (ces_percentile IS NOT NULL AND (ces_percentile < 0 OR ces_percentile > 100))
           OR (ces_score IS NOT NULL AND ces_score < 0)
           OR (ces_population IS NOT NULL AND ces_population < 0)
           OR (pollution_percentile IS NOT NULL AND (pollution_percentile < 0 OR pollution_percentile > 100))
           OR (asthma_ed_rate IS NOT NULL AND asthma_ed_rate < 0)
           OR (heart_attack_ed_rate IS NOT NULL AND heart_attack_ed_rate < 0)
           OR (low_birth_weight_pct IS NOT NULL AND (low_birth_weight_pct < 0 OR low_birth_weight_pct > 100))
           OR (diabetes_prevalence IS NOT NULL AND (diabetes_prevalence < 0 OR diabetes_prevalence > 100))
           OR ces_version <> '5.0'
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE (ces_percentile IS NOT NULL AND (ces_percentile < 0 OR ces_percentile > 100))
           OR (ces_score IS NOT NULL AND ces_score < 0)
           OR (ces_population IS NOT NULL AND ces_population < 0)
           OR (pollution_percentile IS NOT NULL AND (pollution_percentile < 0 OR pollution_percentile > 100))
           OR (asthma_ed_rate IS NOT NULL AND asthma_ed_rate < 0)
           OR (heart_attack_ed_rate IS NOT NULL AND heart_attack_ed_rate < 0)
           OR (low_birth_weight_pct IS NOT NULL AND (low_birth_weight_pct < 0 OR low_birth_weight_pct > 100))
           OR (diabetes_prevalence IS NOT NULL AND (diabetes_prevalence < 0 OR diabetes_prevalence > 100))
           OR ces_version <> '5.0'
    )::TEXT || ' CalEnviroScreen rows failed the version or value-range check. '
        || 'Percentile range: '
        || COALESCE(ROUND(MIN(ces_percentile)::numeric, 2)::TEXT, 'null')
        || ' to '
        || COALESCE(ROUND(MAX(ces_percentile)::numeric, 2)::TEXT, 'null')
        || '.'
FROM ces_benchmark;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'ces_row_count',
    'ces_geoid_format',
    'ces_match_to_2020',
    'ces_unmatched_2020_tracts',
    'ces_null_rates',
    'ces_value_ranges'
)
ORDER BY check_name;
