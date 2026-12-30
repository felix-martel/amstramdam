import type * as GeoJSON from "geojson";
import maplibregl, { type LayerSpecification, type StyleSpecification } from "maplibre-gl";
import mlcontour from "maplibre-contour";
import type { BorderDisplayStyle, Coordinates } from "../types/game";

export const OPENFREEMAP_PLANET_URL = "https://tiles.openfreemap.org/planet";
export const OPENFREEMAP_RELIEF_URL =
  "https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png";
export const OPENFREEMAP_GLYPHS_URL = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
export const AWS_TERRARIUM_URL =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export const CREDITS = `Map tiles by <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &amp; <a href="https://github.com/tilezen/joerd" target="_blank" rel="noopener">Mapzen Terrain</a>.
Data by <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL) and
<a href="https://simplemaps.com/data/world-cities" target="_blank" rel="noopener">World Cities Database</a> (CC BY 4.0)`;

export const CREDITS_SHORT = `Credits: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OSM</a> &amp; <a href="https://github.com/felix-martel/amstramdam" target="_blank" rel="noopener">more</a>`;

/** Default world bounding box in backend [lat, lon] corner format. */
export const defaultBounds: [[number, number], [number, number]] = [
  [66.95, 179.2166],
  [-54.2806, -178.1583],
];

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

export interface IconOptions {
  labelOnly?: boolean;
  extraClasses?: string[];
  small?: boolean;
}

/**
 * Create a DOM marker element for MapLibre. Uses textContent for labels so
 * player/place names are never interpreted as HTML.
 */
export function createMarkerElement(
  color = "red",
  name = "",
  { labelOnly = false, extraClasses = [], small = false }: IconOptions = {},
): HTMLDivElement {
  const el = document.createElement("div");
  const iconColor = labelOnly ? "transparent" : color;
  const classes = [...extraClasses, "ams-icon", iconColor];
  if (small) {
    classes.push("small");
  }
  el.className = classes.filter(Boolean).join(" ");

  if (name) {
    const label = document.createElement("span");
    label.className = "icon-label";
    label.textContent = name;
    el.appendChild(label);
  }
  return el;
}

/**
 * Convert backend [[lat1, lon1], [lat2, lon2]] bbox pairs into MapLibre
 * [[west, south], [east, north]] LngLatBoundsLike tuples with safe Mercator
 * latitude clamping.
 */
export function toLngLatBounds(
  bbox: [[number, number], [number, number]],
): [[number, number], [number, number]] {
  const [[lat1, lon1], [lat2, lon2]] = bbox;
  const clampLat = (lat: number): number => Math.max(-85, Math.min(85, lat));
  return [
    [Math.min(lon1, lon2), clampLat(Math.min(lat1, lat2))],
    [Math.max(lon1, lon2), clampLat(Math.max(lat1, lat2))],
  ];
}

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const earthRadiusKm = 6371;
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLon * sinLon;
  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Build a geodesic circle polygon around `center` for GeoJSON overlay rendering.
 */
export function geodesicCirclePolygon(
  center: Coordinates,
  radiusKm: number,
  steps = 72,
): GeoJSON.Polygon {
  const safeRadiusKm = Math.max(0.01, radiusKm);
  const latRad = (center.lat * Math.PI) / 180;
  const dLat = (safeRadiusKm / 6371) * (180 / Math.PI);
  const dLon = dLat / Math.max(0.15, Math.cos(latRad));
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([
      center.lon + dLon * Math.cos(theta),
      Math.max(-85, Math.min(85, center.lat + dLat * Math.sin(theta))),
    ]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

/**
 * World copy number k such that 360*k - 180 <= lon < 360*k + 180.
 */
export function getWorldId(point: Coordinates): number {
  return Math.floor((point.lon + 180) / 360);
}

export function moveToWorld(point: Coordinates, worldId: number): Coordinates {
  return {
    lat: point.lat,
    lon: point.lon + (worldId - getWorldId(point)) * 360,
  };
}

/**
 * Shift `point` horizontally by multiples of 360 deg so it lies on the nearest
 * world copy to `reference` (prevents antimeridian lines spanning the map).
 */
export function moveToSameWorld(point: Coordinates, reference: Coordinates): Coordinates {
  const world = getWorldId(reference);
  const moved = moveToWorld(point, world);
  if (moved.lon > reference.lon + 180) {
    moved.lon -= 360;
  } else if (moved.lon < reference.lon - 180) {
    moved.lon += 360;
  }
  return moved;
}

let cachedContourUrl: string | undefined;

function getContourTileUrl(): string {
  if (cachedContourUrl) return cachedContourUrl;
  const canUseWorkers =
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function";

  if (!canUseWorkers) {
    cachedContourUrl = "contours://dem/{z}/{x}/{y}";
    return cachedContourUrl;
  }

  const demSource = new mlcontour.DemSource({
    url: AWS_TERRARIUM_URL,
    encoding: "terrarium",
    maxzoom: 12,
    worker: true,
  });
  demSource.setupMaplibre(maplibregl);
  cachedContourUrl = demSource.contourProtocolUrl({
    thresholds: {
      7: [300, 1200],
      8: [200, 1000],
      9: [100, 500],
      11: [50, 200],
      13: [20, 100],
    },
    elevationKey: "ele",
    levelKey: "level",
    contourLayer: "contours",
  });
  return cachedContourUrl;
}

export interface MonolithStyleOptions {
  /** Keep false during gameplay so no place names ever appear on the map. */
  showLabels?: boolean;
  borders?: GeoJSON.Feature | GeoJSON.FeatureCollection | null;
  bordersStyle?: BorderDisplayStyle;
  hideBasemapLayers?: ReadonlyArray<string>;
}

export const OVERLAY_SOURCE_ID = "ams-overlay";
export const BORDERS_SOURCE_ID = "ams-borders";

/**
 * D3 Monolith Topo style: B&W sculpted terrain (Natural Earth z0-6 seamlessly
 * crossfading into AWS Terrarium GPU Igor hillshade z4.5-15), live vector
 * topographic contours (z7+), monochrome woodlands/parks, slate-ink seas,
 * cobalt rivers, graphite roads, and crisp borders.
 */
export function buildMonolithTopoStyle({
  showLabels = false,
  borders = null,
  bordersStyle = "outline",
  hideBasemapLayers = [],
}: MonolithStyleOptions = {}): StyleSpecification {
  const hiddenSet = new Set(hideBasemapLayers);
  const borderData: GeoJSON.FeatureCollection =
    borders === null
      ? { type: "FeatureCollection", features: [] }
      : borders.type === "FeatureCollection"
        ? borders
        : { type: "FeatureCollection", features: [borders] };

  const layers: LayerSpecification[] = [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#F4F3EF" },
    },
    {
      id: "landcover_grass",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom: 5,
      filter: ["in", ["get", "class"], ["literal", ["grass", "farmland", "sand"]]],
      paint: {
        "fill-color": "#EDEDEA",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.25, 8, 0.5],
      },
    },
    {
      id: "landcover_wood",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom: 5,
      filter: ["==", ["get", "class"], "wood"],
      paint: {
        "fill-color": "#E4E6EA",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.4, 7, 0.72, 11, 0.6],
      },
    },
    {
      id: "landcover_ice",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom: 4,
      filter: ["==", ["get", "class"], "ice"],
      paint: { "fill-color": "#FAFBFD", "fill-opacity": 0.75 },
    },
    {
      id: "park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      minzoom: 5,
      paint: {
        "fill-color": "#DDE1E8",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.35, 8, 0.62, 12, 0.78],
      },
    },
    {
      id: "landuse_urban",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 10,
      filter: ["==", ["get", "class"], "residential"],
      paint: {
        "fill-color": "#E5E7ED",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.35, 12, 0.72],
      },
    },
    {
      id: "relief_low",
      type: "raster",
      source: "ne2_shaded",
      maxzoom: 8,
      paint: {
        "raster-saturation": -1,
        "raster-contrast": 0.28,
        "raster-brightness-min": 0.14,
        "raster-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.58, 4.5, 0.48, 6.2, 0],
      },
    },
    {
      id: "relief_dem",
      type: "hillshade",
      source: "terrain_dem",
      minzoom: 4.5,
      paint: {
        "hillshade-method": "igor",
        "hillshade-shadow-color": "#2C3344",
        "hillshade-highlight-color": "#FFFFFF",
        "hillshade-illumination-direction": 315,
        "hillshade-exaggeration": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4.5,
          0.15,
          6.5,
          0.56,
          12,
          0.48,
          14.5,
          0.25,
        ],
      },
    },
    {
      id: "contours_minor",
      type: "line",
      source: "contours",
      "source-layer": "contours",
      minzoom: 7,
      filter: ["==", ["get", "level"], 0],
      paint: {
        "line-color": "#A9B0BE",
        "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.45, 11, 0.65],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.35, 9, 0.55, 13, 0.4],
      },
    },
    {
      id: "contours_major",
      type: "line",
      source: "contours",
      "source-layer": "contours",
      minzoom: 7,
      filter: [">", ["get", "level"], 0],
      paint: {
        "line-color": "#6E768A",
        "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.75, 11, 1.15],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.5, 9, 0.72, 13, 0.55],
      },
    },
    {
      id: "water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      paint: { "fill-color": "#1C2130" },
    },
    {
      id: "water_outline",
      type: "line",
      source: "openmaptiles",
      "source-layer": "water",
      paint: {
        "line-color": "#111520",
        "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.5, 6, 0.9, 12, 1.2],
        "line-opacity": 0.85,
      },
    },
    {
      id: "waterway_major",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      minzoom: 3,
      filter: ["in", ["get", "class"], ["literal", ["river", "canal"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#2B46E0",
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 3, 0.5, 7, 1.15, 11, 2.3],
        "line-opacity": 0.82,
      },
    },
    {
      id: "waterway_stream",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      minzoom: 8,
      filter: ["!", ["in", ["get", "class"], ["literal", ["river", "canal"]]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#2B46E0",
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 12, 1.0],
        "line-opacity": 0.5,
      },
    },
    {
      id: "building",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 12,
      paint: {
        "fill-color": "#CCD1DC",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.3, 14, 0.7],
      },
    },
    {
      id: "roads_minor",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 10,
      filter: ["in", ["get", "class"], ["literal", ["minor", "service", "tertiary"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#C2C7D2",
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 10, 0.35, 14, 1.4],
      },
    },
    {
      id: "roads_secondary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 8,
      filter: ["==", ["get", "class"], "secondary"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#6A7182",
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 8, 0.45, 11, 1.15, 14, 2.2],
        "line-opacity": 0.65,
      },
    },
    {
      id: "roads_primary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 6.5,
      filter: ["in", ["get", "class"], ["literal", ["primary", "trunk"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#6A7182",
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 6.5, 0.5, 9, 0.95, 12, 1.85],
        "line-opacity": 0.82,
      },
    },
    {
      id: "roads_motorway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 5.5,
      filter: ["==", ["get", "class"], "motorway"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#262B38",
        "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 5.5, 0.55, 8, 1.15, 12, 2.4],
        "line-opacity": 0.88,
      },
    },
    {
      id: "rail",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      minzoom: 7,
      filter: ["in", ["get", "class"], ["literal", ["rail", "transit"]]],
      paint: {
        "line-color": "#5D4B9B",
        "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.5, 11, 0.85, 14, 1.25],
        "line-dasharray": [3, 2],
        "line-opacity": 0.65,
      },
    },
    {
      id: "boundary_subnational",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      minzoom: 5,
      filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
      paint: {
        "line-color": "#868D9E",
        "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 9, 0.95],
        "line-dasharray": [3, 3],
        "line-opacity": 0.58,
      },
    },
    {
      id: "boundary_country",
      type: "line",
      source: "openmaptiles",
      "source-layer": "boundary",
      filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#181B24",
        "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.65, 5, 1.35, 10, 2.1],
        "line-opacity": 0.78,
      },
    },
    {
      id: "ams_dataset_borders",
      type: "line",
      source: BORDERS_SOURCE_ID,
      layout: { "line-cap": "round", "line-join": "round" },
      paint:
        bordersStyle === "reference"
          ? {
              "line-color": "#6E768A",
              "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.65, 6, 1.0, 10, 1.4],
              "line-dasharray": [3, 3],
              "line-opacity": 0.62,
            }
          : {
              "line-color": "#1D2B64",
              "line-width": 2.4,
              "line-opacity": 0.85,
            },
    },
    {
      id: "ams_circles_fill",
      type: "fill",
      source: OVERLAY_SOURCE_ID,
      filter: ["==", ["get", "kind"], "circle"],
      paint: {
        "fill-color": ["coalesce", ["get", "color"], "red"],
        "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.14],
      },
    },
    {
      id: "ams_circles_stroke",
      type: "line",
      source: OVERLAY_SOURCE_ID,
      filter: ["==", ["get", "kind"], "circle"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "red"],
        "line-width": ["coalesce", ["get", "strokeWidth"], 2],
        "line-opacity": ["coalesce", ["get", "strokeOpacity"], 0.9],
      },
    },
    {
      id: "ams_target_polygon_fill",
      type: "fill",
      source: OVERLAY_SOURCE_ID,
      filter: ["==", ["get", "kind"], "target-polygon"],
      paint: {
        "fill-color": ["coalesce", ["get", "color"], "blue"],
        "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.18],
      },
    },
    {
      id: "ams_target_polygon_stroke",
      type: "line",
      source: OVERLAY_SOURCE_ID,
      filter: ["==", ["get", "kind"], "target-polygon"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "blue"],
        "line-width": ["coalesce", ["get", "strokeWidth"], 2.4],
        "line-opacity": ["coalesce", ["get", "strokeOpacity"], 0.95],
      },
    },
    {
      id: "ams_target_line_casing",
      type: "line",
      source: OVERLAY_SOURCE_ID,
      filter: ["==", ["get", "kind"], "target-line"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#FFFFFF",
        "line-width": ["coalesce", ["get", "casingWidth"], 6.5],
        "line-opacity": ["coalesce", ["get", "strokeOpacity"], 0.92],
      },
    },
    {
      id: "ams_target_line",
      type: "line",
      source: OVERLAY_SOURCE_ID,
      filter: ["==", ["get", "kind"], "target-line"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "blue"],
        "line-width": ["coalesce", ["get", "strokeWidth"], 3.4],
        "line-opacity": ["coalesce", ["get", "strokeOpacity"], 0.98],
      },
    },
    {
      id: "ams_lines",
      type: "line",
      source: OVERLAY_SOURCE_ID,
      filter: ["==", ["get", "kind"], "line"],
      paint: {
        "line-color": ["coalesce", ["get", "color"], "purple"],
        "line-width": ["coalesce", ["get", "strokeWidth"], 1.8],
        "line-opacity": ["coalesce", ["get", "strokeOpacity"], 0.75],
      },
    },
  ];

  const filteredLayers =
    hiddenSet.size > 0 ? layers.filter((layer) => !hiddenSet.has(layer.id)) : layers;

  if (showLabels) {
    filteredLayers.push(
      {
        id: "editor_labels_country",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        maxzoom: 7,
        filter: ["==", ["get", "class"], "country"],
        layout: {
          "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-transform": "uppercase",
          "text-letter-spacing": 0.12,
          "text-size": ["interpolate", ["linear"], ["zoom"], 1, 9, 5, 12],
        },
        paint: {
          "text-color": "#141822",
          "text-halo-color": "#F4F3EF",
          "text-halo-width": 1.6,
          "text-opacity": 0.78,
        },
      },
      {
        id: "editor_labels_place",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        minzoom: 3,
        filter: ["in", ["get", "class"], ["literal", ["city", "town", "village"]]],
        layout: {
          "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10, 12, 13.5],
        },
        paint: {
          "text-color": "#141822",
          "text-halo-color": "#F4F3EF",
          "text-halo-width": 1.6,
          "text-opacity": 0.88,
        },
      },
    );
  }

  return {
    version: 8,
    ...(showLabels ? { glyphs: OPENFREEMAP_GLYPHS_URL } : {}),
    sources: {
      openmaptiles: { type: "vector", url: OPENFREEMAP_PLANET_URL },
      ne2_shaded: {
        type: "raster",
        tiles: [OPENFREEMAP_RELIEF_URL],
        tileSize: 256,
        maxzoom: 6,
      },
      terrain_dem: {
        type: "raster-dem",
        tiles: [AWS_TERRARIUM_URL],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 12,
      },
      contours: {
        type: "vector",
        tiles: [getContourTileUrl()],
        maxzoom: 14,
      },
      [BORDERS_SOURCE_ID]: {
        type: "geojson",
        data: borderData,
      },
      [OVERLAY_SOURCE_ID]: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: filteredLayers,
  };
}
