-- Validate the FEMA National Risk Index v1.20 join to 2020 California tracts.
-- NRI uses 2021 TIGER boundaries, so unmatched GEOIDs are reported and kept.

DELETE FROM validation_results
WHERE check_name IN (
    'nri_row_count',
    'nri_geoid_format',
    'nri_score_range',
    'nri_match_to_2020',
    'nri_unmatched_2020_tracts',
    'nri_null_rates',
    'nri_coastal_flood_nulls'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'nri_row_count',
    CASE WHEN COUNT(*) > 0 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' California National Risk Index tract rows.'
FROM nri_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'nri_geoid_format',
    CASE WHEN COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11)::TEXT
        || ' NRI GEOID values failed the 11-character California check. Sample: '
        || COALESCE(MIN(geoid), 'none') || ', ' || COALESCE(MAX(geoid), 'none') || '.'
FROM nri_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'nri_score_range',
    CASE WHEN COUNT(*) FILTER (
        WHERE (risk_score IS NOT NULL AND (risk_score < 0 OR risk_score > 100))
           OR (wildfire_risk_score IS NOT NULL AND (wildfire_risk_score < 0 OR wildfire_risk_score > 100))
           OR (inland_flood_risk_score IS NOT NULL AND (inland_flood_risk_score < 0 OR inland_flood_risk_score > 100))
           OR (coastal_flood_risk_score IS NOT NULL AND (coastal_flood_risk_score < 0 OR coastal_flood_risk_score > 100))
           OR (heat_wave_risk_score IS NOT NULL AND (heat_wave_risk_score < 0 OR heat_wave_risk_score > 100))
           OR (earthquake_risk_score IS NOT NULL AND (earthquake_risk_score < 0 OR earthquake_risk_score > 100))
           OR (social_vulnerability_score IS NOT NULL AND (social_vulnerability_score < 0 OR social_vulnerability_score > 100))
           OR (community_resilience_score IS NOT NULL AND (community_resilience_score < 0 OR community_resilience_score > 100))
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE (risk_score IS NOT NULL AND (risk_score < 0 OR risk_score > 100))
           OR (wildfire_risk_score IS NOT NULL AND (wildfire_risk_score < 0 OR wildfire_risk_score > 100))
           OR (inland_flood_risk_score IS NOT NULL AND (inland_flood_risk_score < 0 OR inland_flood_risk_score > 100))
           OR (coastal_flood_risk_score IS NOT NULL AND (coastal_flood_risk_score < 0 OR coastal_flood_risk_score > 100))
           OR (heat_wave_risk_score IS NOT NULL AND (heat_wave_risk_score < 0 OR heat_wave_risk_score > 100))
           OR (earthquake_risk_score IS NOT NULL AND (earthquake_risk_score < 0 OR earthquake_risk_score > 100))
           OR (social_vulnerability_score IS NOT NULL AND (social_vulnerability_score < 0 OR social_vulnerability_score > 100))
           OR (community_resilience_score IS NOT NULL AND (community_resilience_score < 0 OR community_resilience_score > 100))
    )::TEXT || ' NRI rows have a score outside 0 to 100.'
FROM nri_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'nri_match_to_2020',
    CASE WHEN COUNT(*) FILTER (WHERE NOT matched_to_2020_tract) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE matched_to_2020_tract)::TEXT || ' of ' || COUNT(*)::TEXT
        || ' NRI rows match a 2020 tract GEOID. '
        || COUNT(*) FILTER (WHERE NOT matched_to_2020_tract)::TEXT
        || ' NRI rows have no 2020 tract match.'
FROM nri_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'nri_unmatched_2020_tracts',
    CASE WHEN COUNT(*) FILTER (WHERE n.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE n.geoid IS NULL)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' 2020 tracts have no NRI row. Water-only among those: '
        || COUNT(*) FILTER (WHERE n.geoid IS NULL AND t.is_water_tract)::TEXT
        || '. Land tracts among those: '
        || COUNT(*) FILTER (WHERE n.geoid IS NULL AND NOT t.is_water_tract)::TEXT
        || '.'
FROM tracts t
LEFT JOIN nri_tract n ON n.geoid = t.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'nri_null_rates',
    'pass',
    'Null counts among ' || COUNT(*)::TEXT || ' NRI rows: '
        || 'risk_score ' || COUNT(*) FILTER (WHERE risk_score IS NULL)::TEXT
        || ', wildfire ' || COUNT(*) FILTER (WHERE wildfire_risk_score IS NULL)::TEXT
        || ', inland flood ' || COUNT(*) FILTER (WHERE inland_flood_risk_score IS NULL)::TEXT
        || ', coastal flood ' || COUNT(*) FILTER (WHERE coastal_flood_risk_score IS NULL)::TEXT
        || ', heat wave ' || COUNT(*) FILTER (WHERE heat_wave_risk_score IS NULL)::TEXT
        || ', earthquake ' || COUNT(*) FILTER (WHERE earthquake_risk_score IS NULL)::TEXT
        || ', social vulnerability ' || COUNT(*) FILTER (WHERE social_vulnerability_score IS NULL)::TEXT
        || ', community resilience ' || COUNT(*) FILTER (WHERE community_resilience_score IS NULL)::TEXT
        || '.'
FROM nri_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'nri_coastal_flood_nulls',
    'pass',
    COUNT(*) FILTER (WHERE coastal_flood_risk_score IS NULL)::TEXT
        || ' NRI rows have a null coastal flood score. '
        || COUNT(*) FILTER (WHERE coastal_flood_risk_score = 0)::TEXT
        || ' rows have a coastal flood score of 0. Nulls stay null.'
FROM nri_tract;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'nri_row_count',
    'nri_geoid_format',
    'nri_score_range',
    'nri_match_to_2020',
    'nri_unmatched_2020_tracts',
    'nri_null_rates',
    'nri_coastal_flood_nulls'
)
ORDER BY check_name;
