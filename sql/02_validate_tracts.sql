-- Validate the 2020 California tract and county load.
-- Expected counts come from the Census 2020 tract tally for state FIPS 06.

DELETE FROM validation_results
WHERE check_name IN (
    'tract_count',
    'water_tract_count',
    'county_count',
    'tract_geoid_format',
    'tract_geometry_present',
    'tract_srid',
    'county_srid',
    'tract_county_join',
    'tract_leading_zero'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tract_count',
    CASE WHEN COUNT(*) = 9129 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' tracts. Census 2020 tally for California is 9129.'
FROM tracts;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'water_tract_count',
    CASE WHEN COUNT(*) FILTER (WHERE is_water_tract) = 22 THEN 'pass' ELSE 'fail' END,
    'Flagged ' || COUNT(*) FILTER (WHERE is_water_tract)::TEXT
        || ' water-only tracts. Census 2020 tally for California is 22.'
FROM tracts;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'county_count',
    CASE WHEN COUNT(*) = 58 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' California counties.'
FROM counties;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tract_geoid_format',
    CASE WHEN COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11)::TEXT
        || ' tract GEOID values failed the 11-character California check.'
FROM tracts;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tract_leading_zero',
    CASE WHEN COUNT(*) FILTER (WHERE geoid LIKE '06%') = COUNT(*)
              AND MIN(geoid) LIKE '06%'
        THEN 'pass' ELSE 'fail' END,
    'Sample GEOID values: ' || MIN(geoid) || ', ' || MAX(geoid) || '.'
FROM tracts;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tract_geometry_present',
    CASE WHEN COUNT(*) FILTER (
        WHERE geom_4326 IS NULL OR geom_3310 IS NULL OR ST_IsEmpty(geom_4326) OR ST_IsEmpty(geom_3310)
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE geom_4326 IS NULL OR geom_3310 IS NULL OR ST_IsEmpty(geom_4326) OR ST_IsEmpty(geom_3310)
    )::TEXT || ' tracts are missing a geometry.'
FROM tracts;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tract_srid',
    CASE WHEN COUNT(*) FILTER (WHERE ST_SRID(geom_4326) <> 4326 OR ST_SRID(geom_3310) <> 3310) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE ST_SRID(geom_4326) <> 4326 OR ST_SRID(geom_3310) <> 3310)::TEXT
        || ' tracts have an unexpected SRID.'
FROM tracts;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'county_srid',
    CASE WHEN COUNT(*) FILTER (WHERE ST_SRID(geom_4326) <> 4326 OR ST_SRID(geom_3310) <> 3310) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE ST_SRID(geom_4326) <> 4326 OR ST_SRID(geom_3310) <> 3310)::TEXT
        || ' counties have an unexpected SRID.'
FROM counties;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tract_county_join',
    CASE WHEN COUNT(*) FILTER (WHERE c.county_fips IS NULL OR t.county_name IS DISTINCT FROM c.county_name) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE c.county_fips IS NULL OR t.county_name IS DISTINCT FROM c.county_name)::TEXT
        || ' tracts are missing a matching county name.'
FROM tracts t
LEFT JOIN counties c ON c.county_fips = t.county_fips;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'tract_count',
    'water_tract_count',
    'county_count',
    'tract_geoid_format',
    'tract_geometry_present',
    'tract_srid',
    'county_srid',
    'tract_county_join',
    'tract_leading_zero'
)
ORDER BY check_name;
