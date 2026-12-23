-- Validate the 2020-2024 ACS 5-year join to 2020 California tracts.

DELETE FROM validation_results
WHERE check_name IN (
    'acs_row_count',
    'acs_geoid_format',
    'acs_match_to_2020',
    'acs_unmatched_2020_tracts',
    'acs_share_range',
    'acs_null_rates',
    'acs_negative_values'
);

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'acs_row_count',
    CASE WHEN COUNT(*) = 9129 THEN 'pass' ELSE 'fail' END,
    'Loaded ' || COUNT(*)::TEXT || ' ACS tract rows. The 2024 ACS geography file lists 9129 California tracts.'
FROM acs_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'acs_geoid_format',
    CASE WHEN COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11) = 0
        THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (WHERE geoid !~ '^06[0-9]{9}$' OR char_length(geoid) <> 11)::TEXT
        || ' ACS GEOID values failed the 11-character California check. Sample: '
        || COALESCE(MIN(geoid), 'none') || ', ' || COALESCE(MAX(geoid), 'none') || '.'
FROM acs_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'acs_match_to_2020',
    CASE WHEN COUNT(*) FILTER (WHERE NOT matched_to_2020_tract) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE matched_to_2020_tract)::TEXT || ' of ' || COUNT(*)::TEXT
        || ' ACS rows match a 2020 tract GEOID. '
        || COUNT(*) FILTER (WHERE NOT matched_to_2020_tract)::TEXT
        || ' ACS rows have no 2020 tract match.'
FROM acs_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'acs_unmatched_2020_tracts',
    CASE WHEN COUNT(*) FILTER (WHERE a.geoid IS NULL) = 0 THEN 'pass' ELSE 'warn' END,
    COUNT(*) FILTER (WHERE a.geoid IS NULL)::TEXT
        || ' of ' || COUNT(*)::TEXT
        || ' 2020 tracts have no ACS row.'
FROM tracts t
LEFT JOIN acs_tract a ON a.geoid = t.geoid;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'acs_share_range',
    CASE WHEN COUNT(*) FILTER (
        WHERE (poverty_rate IS NOT NULL AND (poverty_rate < 0 OR poverty_rate > 1))
           OR (hispanic_share IS NOT NULL AND (hispanic_share < 0 OR hispanic_share > 1))
           OR (white_nh_share IS NOT NULL AND (white_nh_share < 0 OR white_nh_share > 1))
           OR (black_nh_share IS NOT NULL AND (black_nh_share < 0 OR black_nh_share > 1))
           OR (aian_nh_share IS NOT NULL AND (aian_nh_share < 0 OR aian_nh_share > 1))
           OR (asian_nh_share IS NOT NULL AND (asian_nh_share < 0 OR asian_nh_share > 1))
           OR (nhpi_nh_share IS NOT NULL AND (nhpi_nh_share < 0 OR nhpi_nh_share > 1))
           OR (other_nh_share IS NOT NULL AND (other_nh_share < 0 OR other_nh_share > 1))
           OR (two_or_more_nh_share IS NOT NULL AND (two_or_more_nh_share < 0 OR two_or_more_nh_share > 1))
           OR (limited_english_share IS NOT NULL AND (limited_english_share < 0 OR limited_english_share > 1))
           OR (renter_share IS NOT NULL AND (renter_share < 0 OR renter_share > 1))
           OR (age_65_plus_share IS NOT NULL AND (age_65_plus_share < 0 OR age_65_plus_share > 1))
           OR (no_vehicle_share IS NOT NULL AND (no_vehicle_share < 0 OR no_vehicle_share > 1))
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE (poverty_rate IS NOT NULL AND (poverty_rate < 0 OR poverty_rate > 1))
           OR (limited_english_share IS NOT NULL AND (limited_english_share < 0 OR limited_english_share > 1))
           OR (renter_share IS NOT NULL AND (renter_share < 0 OR renter_share > 1))
           OR (age_65_plus_share IS NOT NULL AND (age_65_plus_share < 0 OR age_65_plus_share > 1))
           OR (no_vehicle_share IS NOT NULL AND (no_vehicle_share < 0 OR no_vehicle_share > 1))
    )::TEXT || ' ACS rows have a vulnerability share outside 0 to 1.'
FROM acs_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'acs_null_rates',
    'pass',
    'Null counts among ' || COUNT(*)::TEXT || ' ACS rows: '
        || 'population ' || COUNT(*) FILTER (WHERE total_population IS NULL)::TEXT
        || ', median income ' || COUNT(*) FILTER (WHERE median_household_income IS NULL)::TEXT
        || ', poverty rate ' || COUNT(*) FILTER (WHERE poverty_rate IS NULL)::TEXT
        || ', limited English ' || COUNT(*) FILTER (WHERE limited_english_share IS NULL)::TEXT
        || ', renter share ' || COUNT(*) FILTER (WHERE renter_share IS NULL)::TEXT
        || ', age 65 plus ' || COUNT(*) FILTER (WHERE age_65_plus_share IS NULL)::TEXT
        || ', no vehicle ' || COUNT(*) FILTER (WHERE no_vehicle_share IS NULL)::TEXT
        || '.'
FROM acs_tract;

INSERT INTO validation_results (check_name, status, detail)
SELECT
    'acs_negative_values',
    CASE WHEN COUNT(*) FILTER (
        WHERE total_population < 0
           OR median_household_income < 0
           OR poverty_count < 0
           OR limited_english_households < 0
           OR renter_occupied_units < 0
           OR age_65_plus < 0
           OR households_no_vehicle < 0
    ) = 0 THEN 'pass' ELSE 'fail' END,
    COUNT(*) FILTER (
        WHERE total_population < 0
           OR median_household_income < 0
           OR poverty_count < 0
           OR limited_english_households < 0
           OR renter_occupied_units < 0
           OR age_65_plus < 0
           OR households_no_vehicle < 0
    )::TEXT || ' ACS rows still contain a negative estimate after jam values were cleared.'
FROM acs_tract;

SELECT check_name, status, detail
FROM validation_results
WHERE check_name IN (
    'acs_row_count',
    'acs_geoid_format',
    'acs_match_to_2020',
    'acs_unmatched_2020_tracts',
    'acs_share_range',
    'acs_null_rates',
    'acs_negative_values'
)
ORDER BY check_name;
