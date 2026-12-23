-- Validate the CDC PLACES 2025 join to 2020 California tracts.
-- PLACES publishes tract estimates only where the 2020 Census adult population is at least 50.

DELETE FROM validation_results
WHERE check_name IN (
    'places_row_count',
    'places_geoid_format',
    'places_match_to_2020',
    'places_unmatched_2020_tracts',
    'places_prevalence_range',
    'places_null_rates'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'places_row_count',
    CASE WHEN COUNT(*) > 0 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' California PLACES tract rows.'
FROM places_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'places_geoid_format',
    CASE WHEN COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11)::TEXT
        || ' PLACES GEOID values failed the 11-character California check. Sample: '
        || COALESCE(MIN(geoid), 'none') || ', ' || COALESCE(MAX(geoid), 'none') || '.'
FROM places_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'places_match_to_2020',
    CASE WHEN COUNT(*) FILTER (WHERE NOT matched_to_2020_tract) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE matched_to_2020_tract)::TEXT || ' of ' || COUNT(*)::TEXT
        || ' PLACES rows match a 2020 tract GEOID. '
        || COUNT(*) FILTER (WHERE NOT matched_to_2020_tract)::TEXT
        || ' PLACES rows have no 2020 tract match.'
FROM places_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'places_unmatched_2020_tracts',
    CASE WHEN COUNT(*) FILTER (WHERE p.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE p.geoid IS NULL)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' 2020 tracts have no PLACES row. Water-only among those: '
        || COUNT(*) FILTER (WHERE p.geoid IS NULL AND t.is_water_tract)::TEXT
        || '. Land tracts among those: '
        || COUNT(*) FILTER (WHERE p.geoid IS NULL AND NOT t.is_water_tract)::TEXT
        || '.'
FROM tracts t
LEFT JOIN places_tract p ON p.geoid = t.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'places_prevalence_range',
    CASE WHEN COUNT(*) FILTER (
        WHERE (asthma_prevalence IS NOT NULL AND (asthma_prevalence < 0 OR asthma_prevalence > 100))
           OR (copd_prevalence IS NOT NULL AND (copd_prevalence < 0 OR copd_prevalence > 100))
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE (asthma_prevalence IS NOT NULL AND (asthma_prevalence < 0 OR asthma_prevalence > 100))
           OR (copd_prevalence IS NOT NULL AND (copd_prevalence < 0 OR copd_prevalence > 100))
    )::TEXT || ' PLACES rows have a prevalence outside 0 to 100.'
FROM places_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'places_null_rates',
    'pass',
    'Null counts among ' || COUNT(*)::TEXT || ' PLACES rows: '
        || 'asthma ' || COUNT(*) FILTER (WHERE asthma_prevalence IS NULL)::TEXT
        || ', COPD ' || COUNT(*) FILTER (WHERE copd_prevalence IS NULL)::TEXT
        || ', adult population ' || COUNT(*) FILTER (WHERE adult_population IS NULL)::TEXT
        || '.'
FROM places_tract;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'places_row_count',
    'places_geoid_format',
    'places_match_to_2020',
    'places_unmatched_2020_tracts',
    'places_prevalence_range',
    'places_null_rates'
)
ORDER BY check_name;
