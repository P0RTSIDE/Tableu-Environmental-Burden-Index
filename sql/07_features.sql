-- Build one feature row for every 2020 California tract.
-- Source tables are left-joined so unmatched tracts stay in the output.

TRUNCATE tract_scores;
TRUNCATE tract_features;

INSERT INTO tract_features (
    geoid,
    county_name,
    is_water_tract,
    nri_risk_score,
    wildfire_risk_score,
    inland_flood_risk_score,
    coastal_flood_risk_score,
    heat_wave_risk_score,
    earthquake_risk_score,
    social_vulnerability_score,
    community_resilience_score,
    total_population,
    adult_population,
    median_household_income,
    poverty_rate,
    hispanic_share,
    white_nh_share,
    black_nh_share,
    aian_nh_share,
    asian_nh_share,
    nhpi_nh_share,
    other_nh_share,
    two_or_more_nh_share,
    limited_english_share,
    renter_share,
    age_65_plus_share,
    no_vehicle_share,
    facility_count_1km,
    facility_count_5km,
    distance_weighted_releases,
    asthma_prevalence,
    copd_prevalence
)
SELECT
    t.geoid,
    t.county_name,
    t.is_water_tract,
    n.risk_score,
    n.wildfire_risk_score,
    n.inland_flood_risk_score,
    n.coastal_flood_risk_score,
    n.heat_wave_risk_score,
    n.earthquake_risk_score,
    n.social_vulnerability_score,
    n.community_resilience_score,
    a.total_population,
    p.adult_population,
    a.median_household_income,
    a.poverty_rate,
    a.hispanic_share,
    a.white_nh_share,
    a.black_nh_share,
    a.aian_nh_share,
    a.asian_nh_share,
    a.nhpi_nh_share,
    a.other_nh_share,
    a.two_or_more_nh_share,
    a.limited_english_share,
    a.renter_share,
    a.age_65_plus_share,
    a.no_vehicle_share,
    r.facility_count_1km,
    r.facility_count_5km,
    r.distance_weighted_releases,
    p.asthma_prevalence,
    p.copd_prevalence
FROM tracts t
LEFT JOIN nri_tract n ON n.geoid = t.geoid
LEFT JOIN acs_tract a ON a.geoid = t.geoid
LEFT JOIN tri_tract r ON r.geoid = t.geoid
LEFT JOIN places_tract p ON p.geoid = t.geoid;
