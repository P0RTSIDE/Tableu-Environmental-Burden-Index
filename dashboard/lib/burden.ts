export type MapMeasure =
  | "cumulative"
  | "hazard"
  | "pollution"
  | "vulnerability"
  | "poverty"
  | "pollutionBurden"
  | "asthmaEr"
  | "copd"
  | "asthma"
  | "sb535";

export type TractRow = {
  geoid: string;
  county_name: string;
  is_water_tract: boolean;
  total_population: number | null;
  adult_population: number | null;
  median_household_income: number | null;
  poverty_rate: number | null;
  hispanic_share: number | null;
  white_nh_share: number | null;
  black_nh_share: number | null;
  asian_nh_share: number | null;
  limited_english_share: number | null;
  renter_share: number | null;
  facility_count_5km: number | null;
  asthma_prevalence: number | null;
  copd_prevalence: number | null;
  pollution_percentile: number | null;
  asthma_ed_rate: number | null;
  heart_attack_ed_rate: number | null;
  low_birth_weight_pct: number | null;
  diabetes_prevalence: number | null;
  sb535_dac: boolean;
  sb535_type: string | null;
  hazard_exposure_pct: number | null;
  pollution_proximity_pct: number | null;
  population_vulnerability_pct: number | null;
  cumulative_burden_score: number | null;
  burden_quintile: number | null;
  data_quality: string;
  scored: boolean;
};

export type FacilityRow = {
  facility_id: string;
  facility_name: string;
  city: string;
  county_name: string;
  latitude: number;
  longitude: number;
  industry_sector: string;
  total_releases_lb: number;
};

export const MAP_MEASURES: { id: MapMeasure; label: string }[] = [
  { id: "cumulative", label: "Cumulative burden" },
  { id: "hazard", label: "Hazard exposure" },
  { id: "pollution", label: "Pollution proximity" },
  { id: "vulnerability", label: "Population vulnerability" },
  { id: "poverty", label: "Poverty rate" },
  { id: "pollutionBurden", label: "Pollution burden" },
  { id: "asthmaEr", label: "Asthma ER visits" },
  { id: "copd", label: "COPD rate" },
  { id: "asthma", label: "Asthma rate" },
  { id: "sb535", label: "SB 535 designation" },
];

export const QUINTILE_LABELS: Record<number, string> = {
  1: "Lowest burden",
  2: "Lower burden",
  3: "Middle burden",
  4: "Higher burden",
  5: "Highest burden",
};

export const QUINTILE_COLORS: Record<number, string> = {
  1: "#deebf7",
  2: "#9ecae1",
  3: "#4292c6",
  4: "#2171b5",
  5: "#084594",
};

export const UNSCORED_COLOR = "#d9d9d9";

export const DEMOGRAPHIC_COLORS = {
  q1: "#c7e9c0",
  q5: "#238b45",
  state: "#756bb1",
};

export function parseNumber(value: string | undefined): number | null {
  if (value == null) return null;
  const text = value.trim();
  if (text === "" || text === "None" || text === "nan") return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

export function parseBoolean(value: string | undefined): boolean {
  return value === "True" || value === "true" || value === "1";
}

export function parseTract(
  row: Record<string, string>,
  designations: Map<string, string> = new Map(),
): TractRow {
  const geoid = row.geoid;
  const sb535Type = designations.get(geoid) ?? null;
  return {
    geoid,
    county_name: row.county_name,
    is_water_tract: parseBoolean(row.is_water_tract),
    total_population: parseNumber(row.total_population),
    adult_population: parseNumber(row.adult_population),
    median_household_income: parseNumber(row.median_household_income),
    poverty_rate: parseNumber(row.poverty_rate),
    hispanic_share: parseNumber(row.hispanic_share),
    white_nh_share: parseNumber(row.white_nh_share),
    black_nh_share: parseNumber(row.black_nh_share),
    asian_nh_share: parseNumber(row.asian_nh_share),
    limited_english_share: parseNumber(row.limited_english_share),
    renter_share: parseNumber(row.renter_share),
    facility_count_5km: parseNumber(row.facility_count_5km),
    asthma_prevalence: parseNumber(row.asthma_prevalence),
    copd_prevalence: parseNumber(row.copd_prevalence),
    pollution_percentile: parseNumber(row.pollution_percentile),
    asthma_ed_rate: parseNumber(row.asthma_ed_rate),
    heart_attack_ed_rate: parseNumber(row.heart_attack_ed_rate),
    low_birth_weight_pct: parseNumber(row.low_birth_weight_pct),
    diabetes_prevalence: parseNumber(row.diabetes_prevalence),
    sb535_dac: sb535Type != null,
    sb535_type: sb535Type,
    hazard_exposure_pct: parseNumber(row.hazard_exposure_pct),
    pollution_proximity_pct: parseNumber(row.pollution_proximity_pct),
    population_vulnerability_pct: parseNumber(row.population_vulnerability_pct),
    cumulative_burden_score: parseNumber(row.cumulative_burden_score),
    burden_quintile: parseNumber(row.burden_quintile),
    data_quality: row.data_quality,
    scored: parseBoolean(row.scored),
  };
}

export function parseFacility(row: Record<string, string>): FacilityRow {
  return {
    facility_id: row.facility_id,
    facility_name: row.facility_name,
    city: row.city,
    county_name: row.county_name,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    industry_sector: row.industry_sector,
    total_releases_lb: Number(row.total_releases_lb),
  };
}

export function weightedAverage(
  rows: TractRow[],
  value: (row: TractRow) => number | null,
  weight: (row: TractRow) => number | null,
): number | null {
  let numerator = 0;
  let denominator = 0;
  for (const row of rows) {
    const measure = value(row);
    const size = weight(row);
    if (measure == null || size == null) continue;
    numerator += measure * size;
    denominator += size;
  }
  return denominator > 0 ? numerator / denominator : null;
}

export function mean(
  rows: TractRow[],
  value: (row: TractRow) => number | null,
): number | null {
  let total = 0;
  let count = 0;
  for (const row of rows) {
    const measure = value(row);
    if (measure == null) continue;
    total += measure;
    count += 1;
  }
  return count > 0 ? total / count : null;
}

export function formatScore(value: number | null): string {
  return value == null ? "No value" : value.toFixed(1);
}

export function formatPercentShare(value: number | null): string {
  return value == null ? "No value" : `${(value * 100).toFixed(1)}%`;
}

export function formatAsthma(value: number | null): string {
  return value == null ? "No value" : `${value.toFixed(1)}%`;
}

export function formatRate(value: number | null): string {
  return value == null ? "No value" : `${value.toFixed(1)} per 10,000`;
}

export function formatPercentPoints(value: number | null): string {
  return value == null ? "No value" : `${value.toFixed(1)}%`;
}

export function formatGap(
  value: number | null,
  format: (value: number | null) => string,
): string {
  if (value == null) return "No value";
  const rounded = Number(value.toFixed(1));
  if (rounded === 0) return format(0);
  return `${rounded > 0 ? "+" : ""}${format(rounded)}`;
}

export function formatIncome(value: number | null): string {
  if (value == null) return "No value";
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export function quintileLabel(quintile: number | null): string {
  if (quintile == null) return "No score";
  return QUINTILE_LABELS[quintile] ?? "No score";
}

export function measureValue(row: TractRow, measure: MapMeasure): number | null {
  if (measure === "cumulative") return row.cumulative_burden_score;
  if (measure === "hazard") return row.hazard_exposure_pct;
  if (measure === "pollution") return row.pollution_proximity_pct;
  if (measure === "vulnerability") return row.population_vulnerability_pct;
  if (measure === "poverty") return row.poverty_rate;
  if (measure === "pollutionBurden") return row.pollution_percentile;
  if (measure === "asthmaEr") return row.asthma_ed_rate;
  if (measure === "copd") return row.copd_prevalence;
  if (measure === "sb535") return row.sb535_dac ? 1 : 0;
  return row.asthma_prevalence;
}

export function colorForMeasure(
  row: TractRow,
  measure: MapMeasure,
): string {
  if (measure === "cumulative") {
    if (!row.scored || row.burden_quintile == null) return UNSCORED_COLOR;
    return QUINTILE_COLORS[row.burden_quintile] ?? UNSCORED_COLOR;
  }
  if (measure === "sb535") {
    return row.sb535_dac ? QUINTILE_COLORS[5] : "#dbe4ee";
  }
  const value = measureValue(row, measure);
  if (value == null) return UNSCORED_COLOR;
  if (measure === "poverty") {
    if (value < 0.052) return QUINTILE_COLORS[1];
    if (value < 0.082) return QUINTILE_COLORS[2];
    if (value < 0.122) return QUINTILE_COLORS[3];
    if (value < 0.186) return QUINTILE_COLORS[4];
    return QUINTILE_COLORS[5];
  }
  if (measure === "asthmaEr") {
    if (value < 22.7) return QUINTILE_COLORS[1];
    if (value < 30.9) return QUINTILE_COLORS[2];
    if (value < 40.4) return QUINTILE_COLORS[3];
    if (value < 51.0) return QUINTILE_COLORS[4];
    return QUINTILE_COLORS[5];
  }
  if (measure === "copd") {
    if (value < 3.8) return QUINTILE_COLORS[1];
    if (value < 4.5) return QUINTILE_COLORS[2];
    if (value < 5.3) return QUINTILE_COLORS[3];
    if (value < 6.4) return QUINTILE_COLORS[4];
    return QUINTILE_COLORS[5];
  }
  if (measure === "asthma") {
    if (value < 8.5) return QUINTILE_COLORS[1];
    if (value < 9.2) return QUINTILE_COLORS[2];
    if (value < 9.8) return QUINTILE_COLORS[3];
    if (value < 10.6) return QUINTILE_COLORS[4];
    return QUINTILE_COLORS[5];
  }
  if (value < 20) return QUINTILE_COLORS[1];
  if (value < 40) return QUINTILE_COLORS[2];
  if (value < 60) return QUINTILE_COLORS[3];
  if (value < 80) return QUINTILE_COLORS[4];
  return QUINTILE_COLORS[5];
}

export function legendForMeasure(
  measure: MapMeasure,
): { color: string; label: string }[] {
  if (measure === "sb535") {
    return [
      { color: QUINTILE_COLORS[5], label: "2026 SB 535 designated tract" },
      { color: "#dbe4ee", label: "Not on the 2026 list" },
    ];
  }
  if (measure === "poverty") {
    return [
      { color: QUINTILE_COLORS[1], label: "Poverty under 5.2%" },
      { color: QUINTILE_COLORS[2], label: "5.2% to under 8.2%" },
      { color: QUINTILE_COLORS[3], label: "8.2% to under 12.2%" },
      { color: QUINTILE_COLORS[4], label: "12.2% to under 18.6%" },
      { color: QUINTILE_COLORS[5], label: "18.6% and higher" },
      { color: UNSCORED_COLOR, label: "No value" },
    ];
  }
  if (measure === "asthmaEr") {
    return [
      { color: QUINTILE_COLORS[1], label: "Under 22.7 per 10,000" },
      { color: QUINTILE_COLORS[2], label: "22.7 to under 30.9" },
      { color: QUINTILE_COLORS[3], label: "30.9 to under 40.4" },
      { color: QUINTILE_COLORS[4], label: "40.4 to under 51.0" },
      { color: QUINTILE_COLORS[5], label: "51.0 and higher" },
      { color: UNSCORED_COLOR, label: "No value" },
    ];
  }
  if (measure === "copd") {
    return [
      { color: QUINTILE_COLORS[1], label: "COPD under 3.8%" },
      { color: QUINTILE_COLORS[2], label: "3.8% to under 4.5%" },
      { color: QUINTILE_COLORS[3], label: "4.5% to under 5.3%" },
      { color: QUINTILE_COLORS[4], label: "5.3% to under 6.4%" },
      { color: QUINTILE_COLORS[5], label: "6.4% and higher" },
      { color: UNSCORED_COLOR, label: "No value" },
    ];
  }
  if (measure === "asthma") {
    return [
      { color: QUINTILE_COLORS[1], label: "Asthma under 8.5%" },
      { color: QUINTILE_COLORS[2], label: "8.5% to under 9.2%" },
      { color: QUINTILE_COLORS[3], label: "9.2% to under 9.8%" },
      { color: QUINTILE_COLORS[4], label: "9.8% to under 10.6%" },
      { color: QUINTILE_COLORS[5], label: "10.6% and higher" },
      { color: UNSCORED_COLOR, label: "No value" },
    ];
  }
  if (measure === "cumulative") {
    return [
      ...[1, 2, 3, 4, 5].map((quintile) => ({
        color: QUINTILE_COLORS[quintile],
        label: QUINTILE_LABELS[quintile],
      })),
      { color: UNSCORED_COLOR, label: "No score" },
    ];
  }
  return [
    { color: QUINTILE_COLORS[1], label: "Percentile under 20" },
    { color: QUINTILE_COLORS[2], label: "20 to under 40" },
    { color: QUINTILE_COLORS[3], label: "40 to under 60" },
    { color: QUINTILE_COLORS[4], label: "60 to under 80" },
    { color: QUINTILE_COLORS[5], label: "80 and higher" },
    { color: UNSCORED_COLOR, label: "No value" },
  ];
}
