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
  formatAsthma,
  formatIncome,
  formatPercentShare,
  formatScore,
  mean,
  parseFacility,
  parseTract,
  weightedAverage,
} from "@/lib/burden";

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
        const [csvResponse, geoResponse, triResponse] = await Promise.all([
          fetch("/data/tract_burden.csv"),
          fetch("/data/tract_boundaries.geojson"),
          fetch("/data/tri_facilities.csv"),
        ]);
        if (!csvResponse.ok || !geoResponse.ok || !triResponse.ok) {
          throw new Error("The dashboard data files could not be opened.");
        }
        const [csvText, geojson, triText] = await Promise.all([
          csvResponse.text(),
          geoResponse.json(),
          triResponse.text(),
        ]);
        const tractParsed = Papa.parse<Record<string, string>>(csvText, {
          header: true,
          skipEmptyLines: true,
        });
        const facilityParsed = Papa.parse<Record<string, string>>(triText, {
          header: true,
          skipEmptyLines: true,
        });
        if (tractParsed.errors.length || facilityParsed.errors.length) {
          throw new Error("The dashboard tables could not be read.");
        }
        if (cancelled) return;
        setTracts(tractParsed.data.map(parseTract));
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

  const statewideAsthma = useMemo(
    () =>
      weightedAverage(
        statewideScored,
        (row) => row.asthma_prevalence,
        (row) => row.adult_population,
      ),
    [statewideScored],
  );

  const asthmaByQuintile = useMemo(() => {
    return [1, 2, 3, 4, 5].map((quintile) => {
      const rows = viewScored.filter((row) => row.burden_quintile === quintile);
      return {
        quintile,
        value: weightedAverage(
          rows,
          (row) => row.asthma_prevalence,
          (row) => row.adult_population,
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

  const q5Asthma = asthmaByQuintile.find((item) => item.quintile === 5)?.value ?? null;
  const asthmaGap =
    q5Asthma != null && statewideAsthma != null ? q5Asthma - statewideAsthma : null;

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

  const asthmaMax = Math.max(
    10,
    ...asthmaByQuintile.map((item) => item.value ?? 0),
    statewideAsthma ?? 0,
  );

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
          higher burden quintile. Use the dropdown to color the map by the
          overall score, one component, or the adult asthma rate. Click a county
          to filter the charts, and click a quintile bar to highlight those
          tracts on the map.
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
              statewideAsthma={statewideAsthma}
              onCountySelect={setSelectedCounty}
            />
          </CardContent>
          <div className="flex flex-wrap gap-2 px-4 pb-4">
            {[1, 2, 3, 4, 5].map((quintile) => (
              <span
                key={quintile}
                className="inline-flex items-center gap-1.5 text-xs text-slate-700"
              >
                <span
                  className="size-3 rounded-sm"
                  style={{ background: QUINTILE_COLORS[quintile] }}
                />
                {QUINTILE_LABELS[quintile]}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-700">
              <span className="size-3 rounded-sm bg-[#d9d9d9]" />
              No score
            </span>
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Does burden track health?</CardTitle>
              <CardDescription>
                Adult-weighted asthma rate by burden quintile
                {selectedCounty ? ` in ${selectedCounty}` : ""}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {asthmaByQuintile.map((item) => (
                <button
                  key={item.quintile}
                  type="button"
                  className="block w-full text-left"
                  onClick={() =>
                    setHighlightQuintile((current) =>
                      current === item.quintile ? null : item.quintile,
                    )
                  }
                >
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-700">
                    <span>{QUINTILE_LABELS[item.quintile]}</span>
                    <span>{formatAsthma(item.value)}</span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-100">
                    <div
                      className="h-3 rounded-full"
                      style={{
                        width: `${((item.value ?? 0) / asthmaMax) * 100}%`,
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
              <p className="text-xs leading-5 text-slate-600">
                Statewide adult-weighted average among scored tracts:{" "}
                {formatAsthma(statewideAsthma)}. Highest-burden tracts sit{" "}
                {asthmaGap == null
                  ? "an unknown amount"
                  : `${asthmaGap >= 0 ? "+" : ""}${asthmaGap.toFixed(2)}`}{" "}
                percentage points from that average.
              </p>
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
        </div>
      </section>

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
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tract</TableHead>
                  <TableHead>County</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Hazard</TableHead>
                  <TableHead>Pollution</TableHead>
                  <TableHead>Vulnerability</TableHead>
                  <TableHead>Asthma</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {topTracts.map((tract) => (
                  <TableRow key={tract.geoid}>
                    <TableCell>{tract.geoid}</TableCell>
                    <TableCell>{tract.county_name}</TableCell>
                    <TableCell>{formatScore(tract.cumulative_burden_score)}</TableCell>
                    <TableCell>{formatScore(tract.hazard_exposure_pct)}</TableCell>
                    <TableCell>
                      {formatScore(tract.pollution_proximity_pct)}
                    </TableCell>
                    <TableCell>
                      {formatScore(tract.population_vulnerability_pct)}
                    </TableCell>
                    <TableCell>{formatAsthma(tract.asthma_prevalence)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
            <CardTitle>Highest-burden tracts have lower income</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-slate-700">
            The population-weighted average of tract median incomes is{" "}
            {formatIncome(
              weightedAverage(
                statewideScored.filter((row) => row.burden_quintile === 5),
                (row) => row.median_household_income,
                (row) => row.total_population,
              ),
            )}{" "}
            in highest-burden tracts and{" "}
            {formatIncome(
              weightedAverage(
                statewideScored.filter((row) => row.burden_quintile === 1),
                (row) => row.median_household_income,
                (row) => row.total_population,
              ),
            )}{" "}
            in lowest-burden tracts.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Asthma rises slightly with burden</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-slate-700">
            Adult-weighted asthma is{" "}
            {formatAsthma(
              weightedAverage(
                statewideScored.filter((row) => row.burden_quintile === 5),
                (row) => row.asthma_prevalence,
                (row) => row.adult_population,
              ),
            )}{" "}
            in highest-burden tracts and{" "}
            {formatAsthma(statewideAsthma)} statewide.
          </CardContent>
        </Card>
      </section>

      <footer className="space-y-2 pb-6 text-xs leading-5 text-slate-600">
        <p>
          Sources: 2020 Census TIGER/Line tract boundaries; FEMA National Risk
          Index December 2025 v1.20; ACS 2020-2024 5-year estimates; CDC PLACES
          December 2025 release with 2023 BRFSS asthma estimates; EPA TRI
          reporting year 2025; CalEnviroScreen 5.0 PM2.5 and ozone for 2022-2024;
          NASA FIRMS VIIRS NOAA-20 fire detections for 2025; NOAA HMS smoke
          polygons for 2025.
        </p>
        <p>
          The cumulative burden score is the equal-weight average of three
          statewide percentile components: hazard exposure, pollution proximity,
          and population vulnerability. Each component averages the statewide
          percentile ranks of its indicators. Asthma stays outside the score.
          Demographic comparisons use ACS tract population as the weight. Asthma
          comparisons use PLACES adult population as the weight.
        </p>
        <p>
          The layers use different years. Tract averages describe the tract.
          People in the same tract can have different exposures and health
          outcomes. TRI proximity measures facility location near a tract. The
          asthma comparison is a tract-level association. A population-weighted
          average of tract median incomes is a comparison measure for the group.
        </p>
      </footer>
    </main>
  );
}
