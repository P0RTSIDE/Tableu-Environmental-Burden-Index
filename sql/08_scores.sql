-- Statewide percentile components and cumulative burden score.
-- Percentiles use tracts with a non-null indicator value.
-- Coastal flood percentiles use tracts where FEMA published a score.
-- A null coastal flood score with an NRI row is Not Applicable and is left out of that tract's hazard average.
-- TRI zeros stay in the pollution percentiles.
-- Asthma stays outside the cumulative score.

TRUNCATE tract_scores;

WITH indicator_pct AS (
    SELECT
        geoid,
        CASE WHEN wildfire_risk_score IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (wildfire_risk_score IS NOT NULL)
                ORDER BY wildfire_risk_score
            )
        END AS wildfire_pct,
        CASE WHEN inland_flood_risk_score IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (inland_flood_risk_score IS NOT NULL)
                ORDER BY inland_flood_risk_score
            )
        END AS inland_flood_pct,
        CASE WHEN coastal_flood_risk_score IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (coastal_flood_risk_score IS NOT NULL)
                ORDER BY coastal_flood_risk_score
            )
        END AS coastal_flood_pct,
        CASE WHEN heat_wave_risk_score IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (heat_wave_risk_score IS NOT NULL)
                ORDER BY heat_wave_risk_score
            )
        END AS heat_wave_pct,
        CASE WHEN earthquake_risk_score IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (earthquake_risk_score IS NOT NULL)
                ORDER BY earthquake_risk_score
            )
        END AS earthquake_pct,
        CASE WHEN facility_count_1km IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (facility_count_1km IS NOT NULL)
                ORDER BY facility_count_1km
            )
        END AS facility_1km_pct,
        CASE WHEN facility_count_5km IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (facility_count_5km IS NOT NULL)
                ORDER BY facility_count_5km
            )
        END AS facility_5km_pct,
        CASE WHEN distance_weighted_releases IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (distance_weighted_releases IS NOT NULL)
                ORDER BY distance_weighted_releases
            )
        END AS weighted_releases_pct,
        CASE WHEN poverty_rate IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (poverty_rate IS NOT NULL)
                ORDER BY poverty_rate
            )
        END AS poverty_pct,
        CASE WHEN limited_english_share IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (limited_english_share IS NOT NULL)
                ORDER BY limited_english_share
            )
        END AS limited_english_pct,
        CASE WHEN renter_share IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (renter_share IS NOT NULL)
                ORDER BY renter_share
            )
        END AS renter_pct,
        CASE WHEN age_65_plus_share IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (age_65_plus_share IS NOT NULL)
                ORDER BY age_65_plus_share
            )
        END AS age_65_pct,
        CASE WHEN no_vehicle_share IS NOT NULL
            THEN 100 * PERCENT_RANK() OVER (
                PARTITION BY (no_vehicle_share IS NOT NULL)
                ORDER BY no_vehicle_share
            )
        END AS no_vehicle_pct,
        CASE WHEN median_household_income IS NOT NULL
            THEN 100 - 100 * PERCENT_RANK() OVER (
                PARTITION BY (median_household_income IS NOT NULL)
                ORDER BY median_household_income
            )
        END AS low_income_pct,
        wildfire_risk_score,
        inland_flood_risk_score,
        coastal_flood_risk_score,
        heat_wave_risk_score,
        earthquake_risk_score,
        poverty_rate,
        limited_english_share,
        renter_share,
        age_65_plus_share,
        no_vehicle_share,
        median_household_income,
        facility_count_1km,
        facility_count_5km,
        distance_weighted_releases,
        asthma_prevalence,
        is_water_tract,
        nri_risk_score
    FROM tract_features
),
components AS (
    SELECT
        geoid,
        CASE
            WHEN wildfire_pct IS NULL
              OR inland_flood_pct IS NULL
              OR heat_wave_pct IS NULL
              OR earthquake_pct IS NULL
            THEN NULL
            WHEN coastal_flood_risk_score IS NULL
            THEN (wildfire_pct + inland_flood_pct + heat_wave_pct + earthquake_pct) / 4.0
            ELSE (wildfire_pct + inland_flood_pct + coastal_flood_pct + heat_wave_pct + earthquake_pct) / 5.0
        END AS hazard_exposure_pct,
        CASE
            WHEN facility_1km_pct IS NULL
              OR facility_5km_pct IS NULL
              OR weighted_releases_pct IS NULL
            THEN NULL
            ELSE (facility_1km_pct + facility_5km_pct + weighted_releases_pct) / 3.0
        END AS pollution_proximity_pct,
        CASE
            WHEN poverty_pct IS NULL
              OR limited_english_pct IS NULL
              OR renter_pct IS NULL
              OR age_65_pct IS NULL
              OR no_vehicle_pct IS NULL
              OR low_income_pct IS NULL
            THEN NULL
            ELSE (
                poverty_pct + limited_english_pct + renter_pct
                + age_65_pct + no_vehicle_pct + low_income_pct
            ) / 6.0
        END AS population_vulnerability_pct,
        asthma_prevalence,
        is_water_tract,
        nri_risk_score,
        poverty_rate,
        limited_english_share,
        renter_share,
        age_65_plus_share,
        no_vehicle_share,
        median_household_income
    FROM indicator_pct
),
scored AS (
    SELECT
        geoid,
        hazard_exposure_pct,
        pollution_proximity_pct,
        population_vulnerability_pct,
        CASE
            WHEN hazard_exposure_pct IS NULL
              OR pollution_proximity_pct IS NULL
              OR population_vulnerability_pct IS NULL
            THEN NULL
            ELSE
                hazard_exposure_pct * %(hazard_weight)s
                + pollution_proximity_pct * %(pollution_weight)s
                + population_vulnerability_pct * %(vulnerability_weight)s
        END AS cumulative_burden_score,
        asthma_prevalence,
        is_water_tract,
        nri_risk_score,
        poverty_rate,
        limited_english_share,
        renter_share,
        age_65_plus_share,
        no_vehicle_share,
        median_household_income
    FROM components
),
quintiles AS (
    SELECT
        geoid,
        NTILE(5) OVER (ORDER BY cumulative_burden_score, geoid) AS burden_quintile
    FROM scored
    WHERE cumulative_burden_score IS NOT NULL
)
INSERT INTO tract_scores (
    geoid,
    hazard_exposure_pct,
    pollution_proximity_pct,
    population_vulnerability_pct,
    cumulative_burden_score,
    burden_quintile,
    asthma_prevalence,
    data_quality,
    scored
)
SELECT
    s.geoid,
    s.hazard_exposure_pct,
    s.pollution_proximity_pct,
    s.population_vulnerability_pct,
    s.cumulative_burden_score,
    q.burden_quintile,
    s.asthma_prevalence,
    COALESCE(
        NULLIF(
            CONCAT_WS(
                ';',
                CASE WHEN s.is_water_tract THEN 'water_tract' END,
                CASE WHEN s.nri_risk_score IS NULL
                      AND s.hazard_exposure_pct IS NULL THEN 'missing_nri' END,
                CASE WHEN s.poverty_rate IS NULL
                       OR s.limited_english_share IS NULL
                       OR s.renter_share IS NULL
                       OR s.age_65_plus_share IS NULL
                       OR s.no_vehicle_share IS NULL
                       OR s.median_household_income IS NULL
                     THEN 'missing_acs' END,
                CASE WHEN p.geoid IS NULL THEN 'missing_places' END,
                CASE WHEN s.cumulative_burden_score IS NULL THEN 'incomplete_score' END
            ),
            ''
        ),
        'ok'
    ) AS data_quality,
    s.cumulative_burden_score IS NOT NULL AS scored
FROM scored s
LEFT JOIN quintiles q ON q.geoid = s.geoid
LEFT JOIN places_tract p ON p.geoid = s.geoid;
