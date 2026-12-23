-- Validate CalEnviroScreen 5.0 PM2.5 and ozone values joined to 2020 tracts.

DELETE FROM validation_results
WHERE check_name IN (
    'aq_row_count',
    'aq_geoid_format',
    'aq_match_to_2020',
    'aq_unmatched_2020_tracts',
    'aq_null_rates',
    'aq_value_ranges'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'aq_row_count',
    CASE WHEN COUNT(*) > 0 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' tract air quality rows.'
FROM aq_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'aq_geoid_format',
    CASE WHEN COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11)::TEXT
        || ' air quality GEOID values failed the 11-character California check.'
FROM aq_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'aq_match_to_2020',
    CASE WHEN COUNT(*) FILTER (WHERE t.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE t.geoid IS NOT NULL)::TEXT || ' of ' || COUNT(*)::TEXT
        || ' air quality rows match a 2020 tract GEOID. '
        || COUNT(*) FILTER (WHERE t.geoid IS NULL)::TEXT
        || ' air quality rows have no 2020 tract match.'
FROM aq_tract a
LEFT JOIN tracts t ON t.geoid = a.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'aq_unmatched_2020_tracts',
    CASE WHEN COUNT(*) FILTER (WHERE a.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE a.geoid IS NULL)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' 2020 tracts have no air quality row. Water-only among those: '
        || COUNT(*) FILTER (WHERE a.geoid IS NULL AND t.is_water_tract)::TEXT
        || '. Land tracts among those: '
        || COUNT(*) FILTER (WHERE a.geoid IS NULL AND NOT t.is_water_tract)::TEXT
        || '.'
FROM tracts t
LEFT JOIN aq_tract a ON a.geoid = t.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'aq_null_rates',
    CASE WHEN COUNT(*) FILTER (WHERE pm25 IS NULL OR ozone IS NULL) = 0 THEN 'pass' ELSE 'fail' END,
    'Null counts among ' || COUNT(*)::TEXT || ' air quality rows: '
        || 'PM2.5 ' || COUNT(*) FILTER (WHERE pm25 IS NULL)::TEXT
        || ', ozone ' || COUNT(*) FILTER (WHERE ozone IS NULL)::TEXT
        || '.'
FROM aq_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'aq_value_ranges',
    CASE WHEN COUNT(*) FILTER (WHERE pm25 < 0 OR ozone < 0 OR pm25 > 50 OR ozone > 0.2) = 0
        THEN 'pass' ELSE 'fail' END,
    'PM2.5 range '
        || ROUND(MIN(pm25)::numeric, 3)::TEXT || ' to ' || ROUND(MAX(pm25)::numeric, 3)::TEXT
        || ' ug/m3. Ozone range '
        || ROUND(MIN(ozone)::numeric, 4)::TEXT || ' to ' || ROUND(MAX(ozone)::numeric, 4)::TEXT
        || ' ppm.'
FROM aq_tract;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'aq_row_count',
    'aq_geoid_format',
    'aq_match_to_2020',
    'aq_unmatched_2020_tracts',
    'aq_null_rates',
    'aq_value_ranges'
)
ORDER BY check_name;
