"use client";

import dynamic from "next/dynamic";
import Papa from "papaparse";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DEMOGRAPHIC_COLORS,
  FacilityRow,
  MAP_MEASURES,
  MapMeasure,
  QUINTILE_COLORS,
  QUINTILE_LABELS,
  TractRow,
  formatGap,
  formatIncome,
  formatPercentPoints,
  formatPercentShare,
  formatRate,
  formatScore,
  legendForMeasure,
  mean,
  parseFacility,
  parseTract,
  weightedAverage,
} from "@/lib/burden";
import { AB617_COMMUNITIES, POLICY_DECISIONS } from "@/lib/policy";

const TractMap = dynamic(() => import("@/components/tract-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[320px] items-center justify-center rounded-xl bg-slate-100 text-sm text-slate-600">
      Loading the tract map
    </div>
  ),
});

type LoadState = "loading" | "ready" | "error";

function scoredRows(rows: TractRow[], county: string | null): TractRow[] {
  return rows.filter(
    (row) => row.scored && (!county || row.county_name === county),
  );
}

const POLLUTION_QUINTILE_LABELS: Record<number, string> = {
  1: "Lowest pollution burden",
  2: "Lower pollution burden",
  3: "Middle pollution burden",
  4: "Higher pollution burden",
  5: "Highest pollution burden",
};

const HEALTH_MEASURES = [
  {
    id: "asthmaEr",
    label: "Asthma ER visits",
    unit: "Age-adjusted visits per 10,000",
    format: formatRate,
    value: (row: TractRow) => row.asthma_ed_rate,
    weight: (row: TractRow) => row.total_population,
  },
  {
    id: "heartAttack",
    label: "Heart attack ER visits",
    unit: "Age-adjusted visits per 10,000",
    format: formatRate,
    value: (row: TractRow) => row.heart_attack_ed_rate,
    weight: (row: TractRow) => row.total_population,
  },
  {
    id: "lbw",
    label: "Low birth weight",
    unit: "Percent of births",
    format: formatPercentPoints,
    value: (row: TractRow) => row.low_birth_weight_pct,
    weight: (row: TractRow) => row.total_population,
  },
  {
    id: "diabetes",
    label: "Diabetes prevalence",
    unit: "Percent of adults",
    format: formatPercentPoints,
    value: (row: TractRow) => row.diabetes_prevalence,
    weight: (row: TractRow) => row.adult_population,
  },
  {
    id: "asthmaPrev",
    label: "Asthma prevalence",
    unit: "Percent of adults",
    format: formatPercentPoints,
    value: (row: TractRow) => row.asthma_prevalence,
    weight: (row: TractRow) => row.adult_population,
  },
  {
    id: "copd",
    label: "COPD prevalence",
    unit: "Percent of adults",
    format: formatPercentPoints,
    value: (row: TractRow) => row.copd_prevalence,
    weight: (row: TractRow) => row.adult_population,
  },
] as const;

function summarizeHealth(
  rows: TractRow[],
  pollutionQuintileByGeoid: Map<string, number>,
) {
  return HEALTH_MEASURES.map((measure) => {
    const byQuintile = [1, 2, 3, 4, 5].map((quintile) => {
      const group = rows.filter(
        (row) => pollutionQuintileByGeoid.get(row.geoid) === quintile,
      );
      return {
        quintile,
        value: weightedAverage(group, measure.value, measure.weight),
      };
    });
    const low = byQuintile.find((item) => item.quintile === 1)?.value ?? null;
    const high = byQuintile.find((item) => item.quintile === 5)?.value ?? null;
    return {
      ...measure,
      byQuintile,
      low,
      high,
      gap: low != null && high != null ? high - low : null,
    };
  });
}

function spearman(
  rows: TractRow[],
  left: (row: TractRow) => number | null,
  right: (row: TractRow) => number | null,
): number | null {
  const pairs = rows
    .map((row) => [left(row), right(row)] as const)
    .filter(
      (pair): pair is readonly [number, number] =>
        pair[0] != null && pair[1] != null,
    );
  if (pairs.length < 3) return null;

  const rank = (values: number[]) => {
    const order = values
      .map((value, index) => ({ value, index }))
      .sort((a, b) => a.value - b.value || a.index - b.index);
    const ranks = new Array<number>(values.length);
    let start = 0;
    while (start < order.length) {
      let end = start;
      while (
        end + 1 < order.length &&
        order[end + 1].value === order[start].value
      ) {
        end += 1;
      }
      const average = (start + end) / 2 + 1;
      for (let index = start; index <= end; index += 1) {
        ranks[order[index].index] = average;
      }
      start = end + 1;
    }
    return ranks;
  };

  const leftRanks = rank(pairs.map((pair) => pair[0]));
  const rightRanks = rank(pairs.map((pair) => pair[1]));
  const leftMean =
    leftRanks.reduce((total, value) => total + value, 0) / leftRanks.length;
  const rightMean =
    rightRanks.reduce((total, value) => total + value, 0) / rightRanks.length;
  let numerator = 0;
  let leftSpread = 0;
  let rightSpread = 0;
  for (let index = 0; index < leftRanks.length; index += 1) {
    const leftDelta = leftRanks[index] - leftMean;
    const rightDelta = rightRanks[index] - rightMean;
    numerator += leftDelta * rightDelta;
    leftSpread += leftDelta * leftDelta;
    rightSpread += rightDelta * rightDelta;
  }
  const denominator = Math.sqrt(leftSpread * rightSpread);
  return denominator === 0 ? null : numerator / denominator;
}

function rankGroups(
  rows: TractRow[],
  value: (row: TractRow) => number | null,
  groups: number,
): Map<string, number> {
  const ranked = rows
    .filter((row) => value(row) != null)
    .sort((left, right) => {
      const delta = (value(left) ?? 0) - (value(right) ?? 0);
      return delta !== 0 ? delta : left.geoid.localeCompare(right.geoid);
    });
  const assigned = new Map<string, number>();
  ranked.forEach((row, index) => {
    assigned.set(
      row.geoid,
      Math.min(groups, Math.floor((index * groups) / ranked.length) + 1),
    );
  });
  return assigned;
}

function QuintileBars({
  rows,
  highlightQuintile,
  onSelect,
  format,
  maxValue,
}: {
  rows: { quintile: number; value: number | null }[];
  highlightQuintile: number | null;
  onSelect: (quintile: number) => void;
  format: (value: number | null) => string;
  maxValue: number;
}) {
  return (
    <div className="space-y-3">
      {rows.map((item) => (
        <button
          key={item.quintile}
          type="button"
          className="block w-full text-left"
          onClick={() => onSelect(item.quintile)}
        >
          <div className="mb-1 flex items-center justify-between text-xs text-slate-700">
            <span>{QUINTILE_LABELS[item.quintile]}</span>
            <span>{format(item.value)}</span>
          </div>
          <div className="h-3 rounded-full bg-slate-100">
            <div
              className="h-3 rounded-full"
              style={{
                width: `${((item.value ?? 0) / maxValue) * 100}%`,
                background: QUINTILE_COLORS[item.quintile],
                outline:
                  highlightQuintile === item.quintile
                    ? "2px solid #0f172a"
                    : undefined,
              }}
            />
          </div>
        </button>
      ))}
    </div>
  );
}

export default function BurdenDashboard() {
  const [status, setStatus] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [tracts, setTracts] = useState<TractRow[]>([]);
  const [facilities, setFacilities] = useState<FacilityRow[]>([]);
  const [boundaries, setBoundaries] = useState<GeoJSON.FeatureCollection | null>(
    null,
  );
  const [measure, setMeasure] = useState<MapMeasure>("cumulative");
  const [showTri, setShowTri] = useState(false);
  const [selectedCounty, setSelectedCounty] = useState<string | null>(null);
  const [highlightQuintile, setHighlightQuintile] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [csvResponse, geoResponse, triResponse, dacResponse] =
          await Promise.all([
            fetch("/data/tract_burden.csv"),
            fetch("/data/tract_boundaries.geojson"),
            fetch("/data/tri_facilities.csv"),
            fetch("/data/sb535_dac_2026.csv"),
          ]);
        if (
          !csvResponse.ok ||
          !geoResponse.ok ||
          !triResponse.ok ||
          !dacResponse.ok
        ) {
          throw new Error("The dashboard data files could not be opened.");
        }
        const [csvText, geojson, triText, dacText] = await Promise.all([
          csvResponse.text(),
          geoResponse.json(),
          triResponse.text(),
          dacResponse.text(),
        ]);
        const tractParsed = Papa.parse<Record<string, string>>(csvText, {
          header: true,
          skipEmptyLines: true,
        });
        const facilityParsed = Papa.parse<Record<string, string>>(triText, {
          header: true,
          skipEmptyLines: true,
        });
        const dacParsed = Papa.parse<Record<string, string>>(dacText, {
          header: true,
          skipEmptyLines: true,
        });
        if (
          tractParsed.errors.length ||
          facilityParsed.errors.length ||
          dacParsed.errors.length
        ) {
          throw new Error("The dashboard tables could not be read.");
        }
        const designations = new Map(
          dacParsed.data
            .filter((row) => row.geoid && row.dac_type)
            .map((row) => [row.geoid, row.dac_type]),
        );
        if (cancelled) return;
        setTracts(tractParsed.data.map((row) => parseTract(row, designations)));
        setFacilities(facilityParsed.data.map(parseFacility));
        setBoundaries(geojson as GeoJSON.FeatureCollection);
        setStatus("ready");
      } catch (caught) {
        if (cancelled) return;
        setError(
          caught instanceof Error
            ? caught.message
            : "The dashboard could not load.",
        );
        setStatus("error");
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const counties = useMemo(
    () =>
      Array.from(new Set(tracts.map((tract) => tract.county_name))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [tracts],
  );

  const statewideScored = useMemo(() => scoredRows(tracts, null), [tracts]);
  const viewScored = useMemo(
    () => scoredRows(tracts, selectedCounty),
    [tracts, selectedCounty],
  );

  const povertyByQuintile = useMemo(() => {
    return [1, 2, 3, 4, 5].map((quintile) => {
      const rows = viewScored.filter((row) => row.burden_quintile === quintile);
      return {
        quintile,
        value: weightedAverage(
          rows,
          (row) => row.poverty_rate,
          (row) => row.total_population,
        ),
      };
    });
  }, [viewScored]);

  const pollutionQuintileByGeoid = useMemo(
    () => rankGroups(statewideScored, (row) => row.pollution_percentile, 5),
    [statewideScored],
  );
  const povertyBandByGeoid = useMemo(
    () => rankGroups(statewideScored, (row) => row.poverty_rate, 3),
    [statewideScored],
  );

  const healthByPollution = useMemo(
    () => summarizeHealth(viewScored, pollutionQuintileByGeoid),
    [pollutionQuintileByGeoid, viewScored],
  );
  const statewideHealthByPollution = useMemo(
    () => summarizeHealth(statewideScored, pollutionQuintileByGeoid),
    [pollutionQuintileByGeoid, statewideScored],
  );

  const healthWithinPoverty = useMemo(() => {
    const bands = [
      { id: 1, label: "Lower poverty third" },
      { id: 2, label: "Middle poverty third" },
      { id: 3, label: "Higher poverty third" },
    ];
    return bands.map((band) => ({
      ...band,
      measures: HEALTH_MEASURES.slice(0, 4).map((measure) => {
        const rows = viewScored.filter(
          (row) => povertyBandByGeoid.get(row.geoid) === band.id,
        );
        const low = weightedAverage(
          rows.filter((row) => pollutionQuintileByGeoid.get(row.geoid) === 1),
          measure.value,
          measure.weight,
        );
        const high = weightedAverage(
          rows.filter((row) => pollutionQuintileByGeoid.get(row.geoid) === 5),
          measure.value,
          measure.weight,
        );
        return {
          id: measure.id,
          label: measure.label,
          format: measure.format,
          low,
          high,
          gap: low != null && high != null ? high - low : null,
        };
      }),
    }));
  }, [pollutionQuintileByGeoid, povertyBandByGeoid, viewScored]);

  const pollutionIncome = useMemo(() => {
    const lowRows = viewScored.filter(
      (row) => pollutionQuintileByGeoid.get(row.geoid) === 1,
    );
    const highRows = viewScored.filter(
      (row) => pollutionQuintileByGeoid.get(row.geoid) === 5,
    );
    return {
      low: weightedAverage(
        lowRows,
        (row) => row.median_household_income,
        (row) => row.total_population,
      ),
      high: weightedAverage(
        highRows,
        (row) => row.median_household_income,
        (row) => row.total_population,
      ),
    };
  }, [pollutionQuintileByGeoid, viewScored]);

  const designationByQuintile = useMemo(() => {
    return [1, 2, 3, 4, 5].map((quintile) => {
      const rows = viewScored.filter((row) => row.burden_quintile === quintile);
      const designated = rows.filter((row) => row.sb535_dac);
      return {
        quintile,
        tracts: rows.length,
        designated: designated.length,
        share: rows.length > 0 ? designated.length / rows.length : null,
        population: designated.reduce(
          (total, row) => total + (row.total_population ?? 0),
          0,
        ),
      };
    });
  }, [viewScored]);

  const demographics = useMemo(() => {
    const groups = [
      {
        id: "q1",
        label: "Lowest burden",
        rows: viewScored.filter((row) => row.burden_quintile === 1),
        color: DEMOGRAPHIC_COLORS.q1,
      },
      {
        id: "q5",
        label: "Highest burden",
        rows: viewScored.filter((row) => row.burden_quintile === 5),
        color: DEMOGRAPHIC_COLORS.q5,
      },
      {
        id: "state",
        label: selectedCounty ? "County scored tracts" : "Statewide scored tracts",
        rows: viewScored,
        color: DEMOGRAPHIC_COLORS.state,
      },
    ];
    const metrics = [
      {
        label: "Average of tract median incomes",
        format: formatIncome,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.median_household_income,
            (row) => row.total_population,
          ),
      },
      {
        label: "Poverty",
        format: formatPercentShare,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.poverty_rate,
            (row) => row.total_population,
          ),
      },
      {
        label: "Hispanic or Latino",
        format: formatPercentShare,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.hispanic_share,
            (row) => row.total_population,
          ),
      },
      {
        label: "White, non-Hispanic",
        format: formatPercentShare,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.white_nh_share,
            (row) => row.total_population,
          ),
      },
      {
        label: "Black, non-Hispanic",
        format: formatPercentShare,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.black_nh_share,
            (row) => row.total_population,
          ),
      },
      {
        label: "Asian, non-Hispanic",
        format: formatPercentShare,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.asian_nh_share,
            (row) => row.total_population,
          ),
      },
      {
        label: "Limited English households",
        format: formatPercentShare,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.limited_english_share,
            (row) => row.total_population,
          ),
      },
      {
        label: "Renters",
        format: formatPercentShare,
        value: (rows: TractRow[]) =>
          weightedAverage(
            rows,
            (row) => row.renter_share,
            (row) => row.total_population,
          ),
      },
    ];
    return { groups, metrics };
  }, [selectedCounty, viewScored]);

  const topTracts = useMemo(() => {
    return [...viewScored]
      .sort(
        (left, right) =>
          (right.cumulative_burden_score ?? -1) -
          (left.cumulative_burden_score ?? -1),
      )
      .slice(0, 10);
  }, [viewScored]);

  const policyCards = useMemo(() => {
    const lowest = statewideScored.filter((row) => row.burden_quintile === 1);
    const highest = statewideScored.filter((row) => row.burden_quintile === 5);
    const triLow = mean(lowest, (row) => row.facility_count_5km);
    const triHigh = mean(highest, (row) => row.facility_count_5km);
    const designatedShare = (rows: TractRow[]) =>
      rows.length === 0
        ? null
        : rows.filter((row) => row.sb535_dac).length / rows.length;
    const designationLow = designatedShare(lowest);
    const designationHigh = designatedShare(highest);
    const triAlignment = spearman(
      statewideScored,
      (row) => row.cumulative_burden_score,
      (row) => row.facility_count_5km,
    );
    const designationAlignment = spearman(
      statewideScored,
      (row) => row.cumulative_burden_score,
      (row) => (row.sb535_dac ? 1 : 0),
    );
    const notes: Record<string, string> = {
      epcra:
        triLow == null || triHigh == null
          ? "This dashboard has no TRI proximity result for this decision."
          : `Highest-burden tracts average ${triHigh.toFixed(1)} TRI facilities within 5 km. Lowest-burden tracts average ${triLow.toFixed(1)}. The burden score uses TRI facility proximity.`,
      sb535:
        designationLow == null || designationHigh == null
          ? "This dashboard has no designation result for this decision."
          : `${(designationHigh * 100).toFixed(1)}% of highest-burden tracts are on the 2026 disadvantaged community list. ${(designationLow * 100).toFixed(1)}% of lowest-burden tracts are on the list.`,
      designation:
        designationLow == null || designationHigh == null
          ? "This dashboard has no designation result for this decision."
          : `${(designationHigh * 100).toFixed(1)}% of highest-burden tracts are on the 2026 disadvantaged community list. ${(designationLow * 100).toFixed(1)}% of lowest-burden tracts are on the list.`,
      ab32: "This dashboard has no tract result for this decision.",
      ab1550: "This dashboard has no tract result for this decision.",
      ab617: "This dashboard has no tract result for this decision.",
    };
    const alignment: Record<string, number | null> = {
      epcra: triAlignment,
      sb535: designationAlignment,
      designation: designationAlignment,
      ab32: null,
      ab1550: null,
      ab617: null,
    };
    return [...POLICY_DECISIONS]
      .map((item) => ({
        ...item,
        note: notes[item.id],
        alignment: alignment[item.id],
      }))
      .sort((left, right) => {
        const leftScore =
          left.alignment == null ? null : Math.abs(left.alignment);
        const rightScore =
          right.alignment == null ? null : Math.abs(right.alignment);
        if (leftScore == null && rightScore == null) {
          return Number(left.year) - Number(right.year);
        }
        if (leftScore == null) return 1;
        if (rightScore == null) return -1;
        if (rightScore !== leftScore) return rightScore - leftScore;
        return Number(right.year) - Number(left.year);
      });
  }, [statewideScored]);

  const toggleQuintile = (quintile: number) => {
    setHighlightQuintile((current) => (current === quintile ? null : quintile));
  };

  if (status === "loading") {
    return (
      <main className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4">
        <p className="text-sm text-slate-600">Loading California tract data</p>
      </main>
    );
  }

  if (status === "error" || !boundaries) {
    return (
      <main className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4">
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>The dashboard could not load</CardTitle>
            <CardDescription>
              {error ?? "Please refresh the page and try again."}
            </CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  if (tracts.length === 0) {
    return (
      <main className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-4">
        <p className="text-sm text-slate-600">No tract rows were found.</p>
      </main>
    );
  }

  const povertyMax = Math.max(
    0.2,
    ...povertyByQuintile.map((item) => item.value ?? 0),
  );
  const q1Poverty =
    povertyByQuintile.find((item) => item.quintile === 1)?.value ?? null;
  const q5Poverty =
    povertyByQuintile.find((item) => item.quintile === 5)?.value ?? null;
  const q1Designation = designationByQuintile.find((item) => item.quintile === 1);
  const q5Designation = designationByQuintile.find((item) => item.quintile === 5);
  const legend = legendForMeasure(measure);

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-4 py-5 md:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
          Who Bears California&apos;s Environmental Burden?
        </h1>
        <p className="text-sm text-slate-700 md:text-base">
          A tract map of hazard, pollution proximity, and the capacity of
          communities to cope.
        </p>
        <p className="max-w-3xl text-sm leading-6 text-slate-600">
          Each shape is a 2020 California census tract. Darker blue means a
          higher value for the selected map measure. Use the dropdown to color
          the map by burden, poverty, pollution burden, asthma ER visits, or
          the 2026 SB 535 designation. Click a county to filter the charts, and
          click a poverty bar to highlight those burden tracts on the map.
        </p>
      </header>

      <div className="flex flex-col gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="text-sm font-medium text-slate-700" htmlFor="map-measure">
            Color the map by
          </label>
          <Select
            value={measure}
            items={Object.fromEntries(MAP_MEASURES.map((item) => [item.id, item.label]))}
            onValueChange={(value) => {
              if (value) setMeasure(value as MapMeasure);
            }}
          >
            <SelectTrigger id="map-measure" className="w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MAP_MEASURES.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <Switch
              checked={showTri}
              onCheckedChange={(checked) => setShowTri(Boolean(checked))}
            />
            Show TRI facilities
          </label>
          <Select
            value={selectedCounty ?? "all"}
            items={{
              all: "All counties",
              ...Object.fromEntries(counties.map((county) => [county, county])),
            }}
            onValueChange={(value) =>
              setSelectedCounty(!value || value === "all" ? null : value)
            }
          >
            <SelectTrigger className="w-full sm:w-56">
              <SelectValue placeholder="All counties" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All counties</SelectItem>
              {counties.map((county) => (
                <SelectItem key={county} value={county}>
                  {county}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {(selectedCounty || highlightQuintile) && (
            <Button
              variant="outline"
              onClick={() => {
                setSelectedCounty(null);
                setHighlightQuintile(null);
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      </div>
      <p className="text-sm leading-6 text-slate-600">
        TRI facilities are industrial sites that report toxic chemical releases
        to the U.S. EPA Toxics Release Inventory. Turn on the switch to show
        the 2025 California facility locations on the map.
      </p>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
        <Card className="min-h-[420px] lg:min-h-[640px]">
          <CardHeader>
            <CardTitle>Overview map</CardTitle>
            <CardDescription>
              {selectedCounty
                ? `Showing ${selectedCounty}. Click another county to change the filter.`
                : "Click a tract to filter the charts to that county."}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-[480px] lg:h-[560px]">
            <TractMap
              tracts={tracts}
              boundaries={boundaries}
              facilities={facilities}
              measure={measure}
              showTri={showTri}
              selectedCounty={selectedCounty}
              highlightQuintile={highlightQuintile}
              onCountySelect={setSelectedCounty}
            />
          </CardContent>
          <div className="flex flex-wrap gap-2 px-4 pb-4">
            {legend.map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-1.5 text-xs text-slate-700"
              >
                <span
                  className="size-3 rounded-sm"
                  style={{ background: item.color }}
                />
                {item.label}
              </span>
            ))}
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Does burden track poverty?</CardTitle>
              <CardDescription>
                Population-weighted poverty rate by burden quintile
                {selectedCounty ? ` in ${selectedCounty}` : ""}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <QuintileBars
                rows={povertyByQuintile}
                highlightQuintile={highlightQuintile}
                onSelect={toggleQuintile}
                format={formatPercentShare}
                maxValue={povertyMax}
              />
              <p className="text-xs leading-5 text-slate-600">
                Poverty is one of the six indicators in the population
                vulnerability component. Lowest-burden tracts:{" "}
                {formatPercentShare(q1Poverty)}. Highest-burden tracts:{" "}
                {formatPercentShare(q5Poverty)}.
              </p>
            </CardContent>
          </Card>

        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Does pollution burden track health?</CardTitle>
          <CardDescription>
            Health measures by CalEnviroScreen pollution burden quintile
            {selectedCounty ? ` in ${selectedCounty}` : ""}. These health
            measures stay outside this dashboard&apos;s burden score. The
            comparison uses pollution burden because the overall
            CalEnviroScreen score already includes these health measures.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-sm leading-6 text-slate-700">
            Lowest pollution-burden tracts have a population-weighted average of
            tract median incomes of {formatIncome(pollutionIncome.low)}. Highest
            pollution-burden tracts have {formatIncome(pollutionIncome.high)}.
            The tables below also compare high and low pollution tracts inside
            the same poverty third.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {healthByPollution.slice(0, 4).map((measure) => {
              const maxValue = Math.max(
                1,
                ...measure.byQuintile.map((item) => item.value ?? 0),
              );
              return (
                <div key={measure.id} className="space-y-2">
                  <p className="text-sm font-medium text-slate-900">
                    {measure.label}
                  </p>
                  <p className="text-xs text-slate-600">{measure.unit}</p>
                  {measure.byQuintile.map((item) => (
                    <div key={item.quintile}>
                      <div className="mb-1 flex items-center justify-between text-xs text-slate-700">
                        <span>{POLLUTION_QUINTILE_LABELS[item.quintile]}</span>
                        <span>{measure.format(item.value)}</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-slate-100">
                        <div
                          className="h-2.5 rounded-full"
                          style={{
                            width: `${((item.value ?? 0) / maxValue) * 100}%`,
                            background: QUINTILE_COLORS[item.quintile],
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>

          <div>
            <h3 className="text-sm font-medium text-slate-900">
              All health measures tested
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Asthma ER visits, heart attack ER visits, and low birth weight
              are included because pollution can plausibly affect them.
              Diabetes, asthma prevalence, and COPD prevalence are included
              as well.
            </p>
            <div className="mt-3 space-y-3 md:hidden">
              {healthByPollution.map((measure) => (
                <div
                  key={measure.id}
                  className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200"
                >
                  <p className="font-medium text-slate-900">{measure.label}</p>
                  <p>Lowest pollution: {measure.format(measure.low)}</p>
                  <p>Highest pollution: {measure.format(measure.high)}</p>
                  <p>Gap: {formatGap(measure.gap, measure.format)}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Measure</TableHead>
                    <TableHead>Lowest pollution</TableHead>
                    <TableHead>Highest pollution</TableHead>
                    <TableHead>Gap</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {healthByPollution.map((measure) => (
                    <TableRow key={measure.id}>
                      <TableCell>{measure.label}</TableCell>
                      <TableCell>{measure.format(measure.low)}</TableCell>
                      <TableCell>{measure.format(measure.high)}</TableCell>
                      <TableCell>{formatGap(measure.gap, measure.format)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-medium text-slate-900">
              Same comparison inside poverty thirds
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Each cell is the highest pollution-burden value minus the lowest
              pollution-burden value among tracts in that poverty third.
            </p>
            <div className="mt-3 space-y-3 md:hidden">
              {healthWithinPoverty.map((band) => (
                <div
                  key={band.id}
                  className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200"
                >
                  <p className="font-medium text-slate-900">{band.label}</p>
                  {band.measures.map((measure) => (
                    <p key={measure.id}>
                      {measure.label}: {formatGap(measure.gap, measure.format)}
                    </p>
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-3 hidden overflow-x-auto md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Poverty third</TableHead>
                    <TableHead>Asthma ER visits</TableHead>
                    <TableHead>Heart attack ER visits</TableHead>
                    <TableHead>Low birth weight</TableHead>
                    <TableHead>Diabetes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {healthWithinPoverty.map((band) => (
                    <TableRow key={band.id}>
                      <TableCell>{band.label}</TableCell>
                      {band.measures.map((measure) => (
                        <TableCell key={measure.id}>
                          {formatGap(measure.gap, measure.format)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Who lives in the highest-burden tracts?</CardTitle>
          <CardDescription>
            Population-weighted demographic comparison
            {selectedCounty ? ` for ${selectedCounty}` : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {demographics.metrics.map((metric) => (
            <div key={metric.label} className="space-y-1">
              <p className="text-xs font-medium text-slate-700">{metric.label}</p>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {demographics.groups.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-md px-2 py-1.5 text-slate-800"
                    style={{ background: `${group.color}33` }}
                  >
                    <div className="text-[11px] text-slate-600">{group.label}</div>
                    <div className="font-medium">
                      {metric.format(metric.value(group.rows))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <p className="text-xs leading-5 text-slate-600">
            Income is a population-weighted average of tract median incomes.
            It is a comparison measure for these groups.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Highest-burden tracts</CardTitle>
          <CardDescription>
            Top 10 scored tracts by cumulative burden
            {selectedCounty ? ` in ${selectedCounty}` : " statewide"}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {topTracts.length === 0 ? (
            <p className="text-sm text-slate-600">
              No scored tracts are available for this filter.
            </p>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {topTracts.map((tract) => (
                  <div
                    key={tract.geoid}
                    className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200"
                  >
                    <p className="font-medium text-slate-900">{tract.geoid}</p>
                    <p>{tract.county_name}</p>
                    <p>Score {formatScore(tract.cumulative_burden_score)}</p>
                    <p>Poverty {formatPercentShare(tract.poverty_rate)}</p>
                    <p>Asthma ER visits {formatRate(tract.asthma_ed_rate)}</p>
                    <p>{tract.sb535_dac ? "SB 535 designated" : "Not on the SB 535 list"}</p>
                  </div>
                ))}
              </div>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tract</TableHead>
                      <TableHead>County</TableHead>
                      <TableHead>Score</TableHead>
                      <TableHead>Poverty</TableHead>
                      <TableHead>Asthma ER visits</TableHead>
                      <TableHead>SB 535</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {topTracts.map((tract) => (
                      <TableRow key={tract.geoid}>
                        <TableCell>{tract.geoid}</TableCell>
                        <TableCell>{tract.county_name}</TableCell>
                        <TableCell>{formatScore(tract.cumulative_burden_score)}</TableCell>
                        <TableCell>{formatPercentShare(tract.poverty_rate)}</TableCell>
                        <TableCell>{formatRate(tract.asthma_ed_rate)}</TableCell>
                        <TableCell>
                          {tract.sb535_dac ? "Designated" : "Not designated"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <section className="grid gap-3 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Pollution proximity is the widest gap</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-slate-700">
            Highest-burden tracts have a mean pollution proximity percentile of{" "}
            {formatScore(mean(statewideScored.filter((row) => row.burden_quintile === 5), (row) => row.pollution_proximity_pct))}
            . Lowest-burden tracts have{" "}
            {formatScore(mean(statewideScored.filter((row) => row.burden_quintile === 1), (row) => row.pollution_proximity_pct))}
            .
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Highest-burden tracts have higher poverty</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-slate-700">
            Population-weighted poverty is{" "}
            {formatPercentShare(
              weightedAverage(
                statewideScored.filter((row) => row.burden_quintile === 5),
                (row) => row.poverty_rate,
                (row) => row.total_population,
              ),
            )}{" "}
            in highest-burden tracts and{" "}
            {formatPercentShare(
              weightedAverage(
                statewideScored.filter((row) => row.burden_quintile === 1),
                (row) => row.poverty_rate,
                (row) => row.total_population,
              ),
            )}{" "}
            in lowest-burden tracts.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Asthma ER visits rise with pollution burden</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-slate-700">
            Age-adjusted asthma ER visits are{" "}
            {formatRate(
              statewideHealthByPollution.find((measure) => measure.id === "asthmaEr")
                ?.high ?? null,
            )}{" "}
            in the highest pollution-burden tracts and{" "}
            {formatRate(
              statewideHealthByPollution.find((measure) => measure.id === "asthmaEr")
                ?.low ?? null,
            )}{" "}
            in the lowest pollution-burden tracts. Asthma prevalence and COPD
            prevalence stay nearly flat across the same pollution groups.
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Policy decisions linked to these communities</CardTitle>
          <CardDescription>
            These laws and designations set reporting rules, community programs,
            and climate funding priorities. The tract burden score comes from
            hazard, pollution proximity, and population vulnerability data.
            Decisions are ordered by how closely the available tract results
            line up with burden.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 md:grid-cols-2">
            {policyCards.map((item) => (
              <div
                key={item.title}
                className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200"
              >
                <p className="text-xs font-medium text-slate-500">{item.year}</p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {item.title}
                </p>
                <p className="mt-1 text-sm leading-6 text-slate-700">
                  {item.detail}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  {item.note}
                </p>
                <a
                  className="mt-2 inline-block text-xs text-slate-600 underline"
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.source}
                </a>
              </div>
            ))}
          </div>

          <div>
            <h3 className="text-sm font-medium text-slate-900">
              2026 SB 535 designation by burden quintile
              {selectedCounty ? ` in ${selectedCounty}` : ""}
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              CalEPA uses CalEnviroScreen to name disadvantaged communities for
              SB 535. This comparison shows how that 2026 list lines up with
              this dashboard&apos;s burden quintiles.
            </p>
            <div className="mt-3 space-y-3">
              {designationByQuintile.map((item) => (
                <button
                  key={item.quintile}
                  type="button"
                  className="block w-full text-left"
                  onClick={() => toggleQuintile(item.quintile)}
                >
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-700">
                    <span>{QUINTILE_LABELS[item.quintile]}</span>
                    <span>
                      {item.share == null
                        ? "No scored tracts"
                        : `${(item.share * 100).toFixed(1)}% of tracts`}
                    </span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100">
                    <div
                      className="h-3 rounded-full"
                      style={{
                        width: `${((item.share ?? 0) * 100).toFixed(1)}%`,
                        background: QUINTILE_COLORS[item.quintile],
                        outline:
                          highlightQuintile === item.quintile
                            ? "2px solid #0f172a"
                            : undefined,
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-600">
              {q5Designation && q1Designation
                ? `${q5Designation.designated.toLocaleString("en-US")} of ${q5Designation.tracts.toLocaleString("en-US")} highest-burden tracts are designated, covering ${q5Designation.population.toLocaleString("en-US")} people. ${q1Designation.designated.toLocaleString("en-US")} of ${q1Designation.tracts.toLocaleString("en-US")} lowest-burden tracts are designated, covering ${q1Designation.population.toLocaleString("en-US")} people.`
                : "Designation counts are unavailable for this filter."}
            </p>
          </div>

          <div>
            <h3 className="text-sm font-medium text-slate-900">
              AB 617 selected communities
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              CARB selected these 19 communities for local air monitoring or
              emissions reduction plans. The list names those communities and
              their air districts.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {AB617_COMMUNITIES.map((community) => (
                <div
                  key={community.name}
                  className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700 ring-1 ring-slate-200"
                >
                  <div className="font-medium text-slate-900">{community.name}</div>
                  <div className="text-xs text-slate-600">{community.district}</div>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <footer className="space-y-2 pb-6 text-xs leading-5 text-slate-600">
        <p>
          Sources: 2020 Census TIGER/Line tract boundaries; FEMA National Risk
          Index December 2025 v1.20; ACS 2020-2024 5-year estimates; CDC PLACES
          December 2025 release with 2023 BRFSS asthma and COPD estimates; EPA
          TRI reporting year 2025; CalEnviroScreen 5.0 pollution burden, PM2.5,
          ozone, asthma ER visits, heart attack ER visits, low birth weight, and
          diabetes; NASA FIRMS VIIRS NOAA-20 fire detections for 2025; NOAA HMS
          smoke polygons for 2025; CalEPA 2026 SB 535 disadvantaged community
          census tracts.
        </p>
        <p>
          The cumulative burden score is the equal-weight average of three
          statewide percentile components: hazard exposure, pollution proximity,
          and population vulnerability. Each component averages the statewide
          percentile ranks of its indicators. Poverty is one of the vulnerability
          indicators. Health measures stay outside the score. Demographic and
          poverty comparisons use ACS tract population as the weight. Asthma ER
          visits, heart attack ER visits, and low birth weight use ACS tract
          population as the weight. Diabetes, asthma prevalence, and COPD
          prevalence use PLACES adult population as the weight.
        </p>
        <p>
          The layers use different years. Tract averages describe the tract.
          People in the same tract can have different exposures and health
          outcomes. TRI proximity measures facility location near a tract. The
          poverty, health, and SB 535 comparisons are tract-level associations.
          Health comparisons are grouped by pollution burden. A
          population-weighted average of tract median incomes is a comparison
          measure for the group. Low birth weight uses tract population as the
          weight because birth counts are not in this export. The policy list
          records laws and designations
          that measure burden, require facility reporting, or direct funding and
          local air programs.
        </p>
      </footer>
    </main>
  );
}
