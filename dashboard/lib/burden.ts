export type MapMeasure =
  | "cumulative"
  | "hazard"
  | "pollution"
  | "vulnerability"
  | "asthma";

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
  asthma_prevalence: number | null;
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
  { id: "asthma", label: "Asthma rate" },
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

export function parseTract(row: Record<string, string>): TractRow {
  return {
    geoid: row.geoid,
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
    asthma_prevalence: parseNumber(row.asthma_prevalence),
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
  const value = measureValue(row, measure);
  if (value == null) return UNSCORED_COLOR;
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
