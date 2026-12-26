"use client";

import { useEffect, useRef } from "react";
import {
  Map as MapLibreMap,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from "maplibre-gl";

setWorkerUrl("/maplibre-gl-worker.mjs");
import "maplibre-gl/dist/maplibre-gl.css";
import {
  FacilityRow,
  MapMeasure,
  TractRow,
  colorForMeasure,
  formatAsthma,
  formatPercentShare,
  formatScore,
  quintileLabel,
} from "@/lib/burden";

type TractMapProps = {
  tracts: TractRow[];
  boundaries: GeoJSON.FeatureCollection;
  facilities: FacilityRow[];
  measure: MapMeasure;
  showTri: boolean;
  selectedCounty: string | null;
  highlightQuintile: number | null;
  onCountySelect: (county: string | null) => void;
};

function enrichBoundaries(
  boundaries: GeoJSON.FeatureCollection,
  tracts: TractRow[],
  measure: MapMeasure,
  selectedCounty: string | null,
  highlightQuintile: number | null,
): GeoJSON.FeatureCollection {
  const byGeoid = new Map(tracts.map((tract) => [tract.geoid, tract]));
  return {
    type: "FeatureCollection",
    features: boundaries.features.map((feature) => {
      const geoid = String(feature.properties?.geoid ?? "");
      const tract = byGeoid.get(geoid);
      const inCounty = !selectedCounty || tract?.county_name === selectedCounty;
      const inQuintile =
        highlightQuintile == null || tract?.burden_quintile === highlightQuintile;
      return {
        ...feature,
        properties: {
          ...feature.properties,
          fill: tract ? colorForMeasure(tract, measure) : "#d9d9d9",
          opacity: inCounty && inQuintile ? 0.86 : 0.18,
        },
      };
    }),
  };
}

function facilityCollection(facilities: FacilityRow[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: facilities.map((facility) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [facility.longitude, facility.latitude],
      },
      properties: {
        name: facility.facility_name,
        city: facility.city,
        industry: facility.industry_sector,
        releases: facility.total_releases_lb,
      },
    })),
  };
}

export default function TractMap({
  tracts,
  boundaries,
  facilities,
  measure,
  showTri,
  selectedCounty,
  highlightQuintile,
  onCountySelect,
}: TractMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const tractsRef = useRef(tracts);
  const onCountySelectRef = useRef(onCountySelect);

  useEffect(() => {
    tractsRef.current = tracts;
    onCountySelectRef.current = onCountySelect;
  }, [tracts, onCountySelect]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          basemap: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap",
          },
        },
        layers: [
          {
            id: "basemap",
            type: "raster",
            source: "basemap",
          },
        ],
      },
      attributionControl: { compact: true },
    });
    const fitCalifornia = () => {
      map.resize();
      map.fitBounds(
        [
          [-124.55, 32.4],
          [-114.05, 42.1],
        ],
        { padding: { top: 20, bottom: 36, left: 16, right: 16 }, duration: 0 },
      );
    };
    fitCalifornia();
    map.on("load", fitCalifornia);
    const resizeObserver = new ResizeObserver(() => fitCalifornia());
    resizeObserver.observe(containerRef.current);
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;

    map.on("load", () => {
      map.addSource("tracts", {
        type: "geojson",
        data: enrichBoundaries(
          boundaries,
          tracts,
          measure,
          selectedCounty,
          highlightQuintile,
        ),
      });
      map.addLayer({
        id: "tract-fill",
        type: "fill",
        source: "tracts",
        paint: {
          "fill-color": ["get", "fill"],
          "fill-opacity": ["get", "opacity"],
        },
      });
      map.addLayer({
        id: "tract-line",
        type: "line",
        source: "tracts",
        paint: {
          "line-color": "#ffffff",
          "line-width": 0.3,
          "line-opacity": 0.7,
        },
      });
      map.addSource("facilities", {
        type: "geojson",
        data: facilityCollection(facilities),
      });
      map.addLayer({
        id: "facility-circles",
        type: "circle",
        source: "facilities",
        layout: { visibility: showTri ? "visible" : "none" },
        paint: {
          "circle-color": "#4a4a4a",
          "circle-opacity": 0.75,
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["get", "releases"],
            0,
            3,
            1000,
            5,
            100000,
            9,
            1000000,
            14,
          ],
        },
      });
    });

    map.on("click", "tract-fill", (event: MapLayerMouseEvent) => {
      const geoid = String(event.features?.[0]?.properties?.geoid ?? "");
      const tract = tractsRef.current.find((row) => row.geoid === geoid);
      if (tract) onCountySelectRef.current(tract.county_name);
    });

    map.on("mousemove", "tract-fill", (event: MapLayerMouseEvent) => {
      map.getCanvas().style.cursor = "pointer";
      const geoid = String(event.features?.[0]?.properties?.geoid ?? "");
      const tract = tractsRef.current.find((row) => row.geoid === geoid);
      const tooltip = tooltipRef.current;
      if (!tract || !tooltip) return;
      const povertyText =
        tract.poverty_rate == null
          ? "Poverty rate is unavailable for this tract."
          : `Poverty rate ${formatPercentShare(tract.poverty_rate)}.`;
      const copdText =
        tract.copd_prevalence == null
          ? "COPD rate is unavailable for this tract."
          : `COPD rate ${formatAsthma(tract.copd_prevalence)}.`;
      const designationText = tract.sb535_dac
        ? "This tract is on the 2026 SB 535 disadvantaged community list."
        : "This tract is not on the 2026 SB 535 disadvantaged community list.";
      tooltip.style.display = "block";
      tooltip.style.left = `${event.point.x + 12}px`;
      tooltip.style.top = `${event.point.y + 12}px`;
      tooltip.textContent = `Tract ${tract.geoid} in ${tract.county_name}. ${quintileLabel(tract.burden_quintile)}. Cumulative score ${formatScore(tract.cumulative_burden_score)}. Hazard ${formatScore(tract.hazard_exposure_pct)}, pollution proximity ${formatScore(tract.pollution_proximity_pct)}, vulnerability ${formatScore(tract.population_vulnerability_pct)}. ${povertyText} ${copdText} ${designationText}`;
    });

    map.on("mouseleave", "tract-fill", () => {
      map.getCanvas().style.cursor = "";
      if (tooltipRef.current) tooltipRef.current.style.display = "none";
    });

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // Map instance is created once. Later updates rewrite the GeoJSON sources.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const source = map.getSource("tracts") as GeoJSONSource | undefined;
    source?.setData(
      enrichBoundaries(
        boundaries,
        tracts,
        measure,
        selectedCounty,
        highlightQuintile,
      ),
    );
  }, [boundaries, tracts, measure, selectedCounty, highlightQuintile]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("facility-circles")) return;
    map.setLayoutProperty(
      "facility-circles",
      "visibility",
      showTri ? "visible" : "none",
    );
  }, [showTri]);

  return (
    <div className="relative h-full min-h-[320px] w-full overflow-hidden rounded-xl">
      <div ref={containerRef} className="h-full w-full" />
      <div
        ref={tooltipRef}
        className="pointer-events-none absolute z-10 hidden max-w-xs rounded-md bg-white/95 px-3 py-2 text-xs leading-5 text-slate-800 shadow-md ring-1 ring-slate-200"
      />
    </div>
  );
}
