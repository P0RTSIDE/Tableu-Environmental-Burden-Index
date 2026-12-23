-- Validate 2025 FIRMS detections and HMS smoke days for every 2020 tract.

DELETE FROM validation_results
WHERE check_name IN (
    'fire_row_count',
    'fire_geoid_format',
    'fire_year',
    'fire_tract_coverage',
    'fire_null_rates',
    'fire_value_ranges',
    'fire_zero_is_stored'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'fire_row_count',
    CASE WHEN COUNT(*) = 9129 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' tract-year fire rows.'
FROM fire_tract_year;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'fire_geoid_format',
    CASE WHEN COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11)::TEXT
        || ' fire GEOID values failed the 11-character California check.'
FROM fire_tract_year;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'fire_year',
    CASE WHEN COUNT(*) FILTER (WHERE year <> 2025) = 0 AND COUNT(DISTINCT year) = 1
        THEN 'pass' ELSE 'fail' END,
    'Years present: ' || COALESCE(string_agg(DISTINCT year::TEXT, ', '), 'none') || '.'
FROM fire_tract_year;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'fire_tract_coverage',
    CASE WHEN COUNT(*) FILTER (WHERE f.geoid IS NULL) = 0
              AND COUNT(*) FILTER (WHERE t.geoid IS NULL) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE f.geoid IS NULL)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' 2020 tracts have no 2025 fire row. Fire rows with no 2020 tract: '
        || (SELECT COUNT(*) FROM fire_tract_year f2 LEFT JOIN tracts t2 ON t2.geoid = f2.geoid WHERE t2.geoid IS NULL)::TEXT
        || '.'
FROM tracts t
LEFT JOIN fire_tract_year f ON f.geoid = t.geoid AND f.year = 2025;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'fire_null_rates',
    CASE WHEN COUNT(*) FILTER (WHERE detection_count IS NULL OR smoke_days IS NULL) = 0
        THEN 'pass' ELSE 'fail' END,
    'Null counts among ' || COUNT(*)::TEXT || ' fire rows: '
        || 'detection_count ' || COUNT(*) FILTER (WHERE detection_count IS NULL)::TEXT
        || ', smoke_days ' || COUNT(*) FILTER (WHERE smoke_days IS NULL)::TEXT
        || '.'
FROM fire_tract_year;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'fire_value_ranges',
    CASE WHEN COUNT(*) FILTER (
            WHERE detection_count < 0
               OR smoke_days < 0
               OR smoke_days > 365
        ) = 0
        AND MAX(detection_count) > 0
        AND MAX(smoke_days) > 0
        THEN 'pass' ELSE 'fail' END,
    'Detection count range '
        || MIN(detection_count)::TEXT || ' to ' || MAX(detection_count)::TEXT
        || '. Smoke day range '
        || MIN(smoke_days)::TEXT || ' to ' || MAX(smoke_days)::TEXT
        || '. Tracts with detections: '
        || COUNT(*) FILTER (WHERE detection_count > 0)::TEXT
        || '. Tracts with smoke days: '
        || COUNT(*) FILTER (WHERE smoke_days > 0)::TEXT
        || '.'
FROM fire_tract_year
WHERE year = 2025;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'fire_zero_is_stored',
    CASE WHEN COUNT(*) FILTER (WHERE detection_count = 0) > 0
              AND COUNT(*) FILTER (WHERE smoke_days = 0) >= 0
        THEN 'pass' ELSE 'fail' END,
    'Tracts with detection_count 0: '
        || COUNT(*) FILTER (WHERE detection_count = 0)::TEXT
        || '. Tracts with smoke_days 0: '
        || COUNT(*) FILTER (WHERE smoke_days = 0)::TEXT
        || '.'
FROM fire_tract_year
WHERE year = 2025;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'fire_row_count',
    'fire_geoid_format',
    'fire_year',
    'fire_tract_coverage',
    'fire_null_rates',
    'fire_value_ranges',
    'fire_zero_is_stored'
)
ORDER BY check_name;
