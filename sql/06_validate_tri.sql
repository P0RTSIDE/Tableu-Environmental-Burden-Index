-- Validate EPA TRI 2025 California facilities and tract proximity measures.
-- A tract with no nearby facility keeps a zero. Zero is a real value.

DELETE FROM validation_results
WHERE check_name IN (
    'tri_facility_count',
    'tri_reporting_year',
    'tri_coordinates',
    'tri_releases_nonnegative',
    'tri_tract_count',
    'tri_tract_coverage',
    'tri_proximity_nonnegative',
    'tri_zero_nearby',
    'tri_facility_outside_tracts'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_facility_count',
    CASE WHEN COUNT(*) > 0 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' California TRI facilities.'
FROM tri_facility;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_reporting_year',
    CASE WHEN COUNT(*) FILTER (WHERE reporting_year <> 2025) = 0 AND COUNT(*) > 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE reporting_year <> 2025)::TEXT
        || ' TRI facilities have a reporting year other than 2025.'
FROM tri_facility;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_coordinates',
    CASE WHEN COUNT(*) FILTER (
        WHERE latitude IS NULL
           OR longitude IS NULL
           OR geom_4326 IS NULL
           OR geom_3310 IS NULL
           OR latitude < 32
           OR latitude > 42.1
           OR longitude < -125
           OR longitude > -114
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE latitude IS NULL
           OR longitude IS NULL
           OR geom_4326 IS NULL
           OR geom_3310 IS NULL
           OR latitude < 32
           OR latitude > 42.1
           OR longitude < -125
           OR longitude > -114
    )::TEXT || ' TRI facilities failed the coordinate check.'
FROM tri_facility;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_releases_nonnegative',
    CASE WHEN COUNT(*) FILTER (WHERE total_releases_lb IS NULL OR total_releases_lb < 0) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE total_releases_lb IS NULL OR total_releases_lb < 0)::TEXT
        || ' TRI facilities have a missing or negative release total. Facilities with zero releases: '
        || COUNT(*) FILTER (WHERE total_releases_lb = 0)::TEXT
        || '.'
FROM tri_facility;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_tract_count',
    CASE WHEN COUNT(*) = 9129 THEN 'pass' ELSE 'fail' END,
    'Computed TRI proximity for ' || COUNT(*)::TEXT || ' tracts.'
FROM tri_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_tract_coverage',
    CASE WHEN COUNT(*) FILTER (WHERE r.geoid IS NULL) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE r.geoid IS NULL)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' 2020 tracts have no TRI proximity row.'
FROM tracts t
LEFT JOIN tri_tract r ON r.geoid = t.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_proximity_nonnegative',
    CASE WHEN COUNT(*) FILTER (
        WHERE facility_count_1km < 0
           OR facility_count_5km < 0
           OR distance_weighted_releases < 0
           OR facility_count_1km > facility_count_5km
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE facility_count_1km < 0
           OR facility_count_5km < 0
           OR distance_weighted_releases < 0
           OR facility_count_1km > facility_count_5km
    )::TEXT || ' TRI tract rows failed the proximity range check.'
FROM tri_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_zero_nearby',
    'pass',
    COUNT(*) FILTER (WHERE facility_count_5km = 0)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' tracts have no TRI facility within 5 km. Water-only among those: '
        || COUNT(*) FILTER (WHERE r.facility_count_5km = 0 AND t.is_water_tract)::TEXT
        || '.'
FROM tri_tract r
JOIN tracts t ON t.geoid = r.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'tri_facility_outside_tracts',
    CASE WHEN COUNT(*) FILTER (WHERE t.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE t.geoid IS NULL)::TEXT
        || ' TRI facilities do not fall inside a 2020 California tract polygon.'
FROM tri_facility f
LEFT JOIN tracts t ON ST_Intersects(f.geom_4326, t.geom_4326);

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'tri_facility_count',
    'tri_reporting_year',
    'tri_coordinates',
    'tri_releases_nonnegative',
    'tri_tract_count',
    'tri_tract_coverage',
    'tri_proximity_nonnegative',
    'tri_zero_nearby',
    'tri_facility_outside_tracts'
)
ORDER BY check_name;
