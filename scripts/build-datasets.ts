import { createHash } from "node:crypto";
import { globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  computeGeometryBbox,
  computeVisualCenter,
  type GeometryKind,
  geodesicDistanceKm,
  simplifyGeometry,
  type TargetGeometry,
} from "../server/domain/geo";
import type {
  BorderDisplayStyle,
  CompiledLevel,
  CompiledMap,
  CompiledPlace,
  DatasetGroup,
  DatasetInfo,
  EditorDatasetAsset,
} from "../server/domain/protocol";

const ROOT = resolve(import.meta.dirname, "..");
const MIN_MAP_POINTS = 10;

const PROTECTED = new Set(["file", "name", "map_id", "default_level", "preset"]);
const DEFAULTS: Record<string, unknown> = {
  col_group: "group",
  col_hint: "admin",
  col_lat: "lat",
  col_lon: "lng",
  col_place: "city",
  col_rank: "population",
  default_level: 0,
  file: "data/places.world.csv",
  filters: [],
  harshness: 0.7,
  levels: [
    { label: "Facile", weights: [1] },
    { label: "Moyen", weights: [1, 1] },
    { label: "Difficile", weights: [1, 1, 0.5] },
  ],
  single_group: false,
  use_hint: true,
  tiles: "flat",
  map_borders: false,
  map_borders_file: null,
  map_borders_filter_key: null,
  map_borders_filter_value: null,
  reference_borders: null,
  hide_basemap_layers: [],
  simplify_tolerance: 0.02,
  halo_tolerance: 0.05,
  sources: null,
  geometry_quotas: null,
};

interface CsvTable {
  readonly columns: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<Record<string, unknown>>;
}

function parseCsvRecords(content: string): Array<Array<string>> {
  const records: Array<Array<string>> = [];
  let row: Array<string> = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (content[i + 1] === "\n") i += 1;
      row.push(field);
      records.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      records.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }
  return records;
}

const tableCache = new Map<string, CsvTable>();

function loadCsvTable(relPath: string): CsvTable {
  const cached = tableCache.get(relPath);
  if (cached) return cached;

  const rawText = readFileSync(resolve(ROOT, relPath), "utf-8");
  const records = parseCsvRecords(rawText);
  if (records.length === 0) {
    const empty: CsvTable = { columns: ["pid"], rows: [] };
    tableCache.set(relPath, empty);
    return empty;
  }

  const header = records[0].map((h, i) => (i === 0 ? h.replace(/^\uFEFF/, "") : h));
  const keepIndices: Array<{ idx: number; name: string }> = [];
  for (let i = 0; i < header.length; i += 1) {
    if (header[i] !== "") {
      keepIndices.push({ idx: i, name: header[i] });
    }
  }
  const hasPid = keepIndices.some((c) => c.name === "pid");
  const columns = hasPid
    ? keepIndices.map((c) => c.name)
    : [...keepIndices.map((c) => c.name), "pid"];

  const rows: Array<Record<string, unknown>> = [];
  for (let r = 1; r < records.length; r += 1) {
    const line = records[r];
    if (line.length === 1 && line[0] === "") continue;
    const obj: Record<string, unknown> = {};
    for (const { idx, name } of keepIndices) {
      obj[name] = line[idx] ?? "";
    }
    if (!hasPid) {
      obj.pid = r - 1;
    }
    rows.push(obj);
  }

  const table: CsvTable = { columns, rows };
  tableCache.set(relPath, table);
  return table;
}

function readCodes(relPath: string): Record<string, string> {
  const content = readFileSync(resolve(ROOT, relPath), "utf-8");
  const codes: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split("\t");
    if (parts.length !== 2) continue;
    codes[parts[1]] = parts[0];
  }
  return codes;
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

function hasLevels(descr: Record<string, unknown>): boolean {
  return Object.keys(descr).some((k) => k.endsWith("*")) || "levels" in descr;
}

function countLevels(descr: Record<string, unknown>): number {
  const starredLengths = new Set<number>();
  for (const [key, val] of Object.entries(descr)) {
    if (key.endsWith("*") && Array.isArray(val)) {
      starredLengths.add(val.length);
    }
  }
  const nStarred = starredLengths.size === 1 ? [...starredLengths][0] : -1;
  if (starredLengths.size > 1) {
    throw new Error(`Starred length mismatch in map ${String(descr.name)}`);
  }
  const explicitLevels = Array.isArray(descr.levels) ? descr.levels.length : 0;
  if (nStarred <= 0 && explicitLevels <= 0) return -1;
  if (nStarred > 0 && explicitLevels > 0 && nStarred !== explicitLevels) {
    throw new Error(`Level length mismatch in map ${String(descr.name)}`);
  }
  return Math.max(nStarred, explicitLevels);
}

function distributableDescr(descr: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(descr)) {
    if (k !== "levels" && !PROTECTED.has(k)) {
      out[k] = v;
    }
  }
  return out;
}

function baseDescr(descr: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(descr)) {
    if (k !== "levels") out[k] = v;
  }
  return out;
}

function distribute(raw: Record<string, unknown>): Record<string, unknown> {
  const descr = deepClone(raw);
  const nLevels = countLevels(descr);
  if (nLevels === -1) return descr;

  const starredLevels: Array<Record<string, unknown>> = Array.from({ length: nLevels }, () => ({}));
  for (const key of Object.keys(descr)) {
    if (!key.endsWith("*")) continue;
    const baseKey = key.slice(0, -1);
    const values = descr[key] as Array<unknown>;
    delete descr[key];
    for (let i = 0; i < values.length; i += 1) {
      starredLevels[i][baseKey] = values[i];
    }
  }

  const explicitLevels: Array<Record<string, unknown>> = Array.isArray(descr.levels)
    ? (descr.levels as Array<Record<string, unknown> | null>).map((l) => l ?? {})
    : Array.from({ length: nLevels }, () => ({}));

  const base = distributableDescr(descr);
  const merged = starredLevels.map((lvlA, i) => ({
    ...base,
    ...lvlA,
    ...explicitLevels[i],
  }));

  const out = baseDescr(descr);
  out.levels = merged;
  return out;
}

function mergeDescriptor(
  descr: Record<string, unknown>,
  defaults: Record<string, unknown>,
): Record<string, unknown> {
  const distributedDefault = distribute(defaults);
  const defaultLevels = (distributedDefault.levels ?? []) as Array<Record<string, unknown>>;

  if (!hasLevels(descr)) {
    const common = distributableDescr(descr);
    return {
      ...baseDescr(distributedDefault),
      ...baseDescr(descr),
      levels: defaultLevels.map((lvl) => ({ ...lvl, ...common })),
    };
  }

  const distributedDescr = distribute(descr);
  const base = { ...baseDescr(distributedDefault), ...baseDescr(distributedDescr) };
  const common = distributableDescr(base);
  const levels = (distributedDescr.levels ?? []) as Array<Record<string, unknown>>;
  const alignedDefaults =
    levels.length === defaultLevels.length ? defaultLevels : levels.map(() => ({}));

  base.levels = levels.map((lvl, i) => ({
    ...alignedDefaults[i],
    ...common,
    ...lvl,
  }));
  return base;
}

function preprocess(descr: Record<string, unknown>): Record<string, unknown> {
  if (descr.single_group === true && !hasLevels(descr)) {
    descr["weights*"] = [[1]];
    descr["label*"] = ["Normal"];
  }
  return descr;
}

function resolveDescriptor(
  raw: Record<string, unknown>,
  presets: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  const working = deepClone(raw);
  const presetName = working.preset;
  delete working.preset;
  const preset =
    typeof presetName === "string" && presets[presetName] ? presets[presetName] : {};
  const presetProcessed = mergeDescriptor(preset, presets.default);
  return mergeDescriptor(working, presetProcessed);
}

interface FilterSpec {
  readonly column: string;
  readonly values?: unknown;
  readonly method?: string;
}

function applyFilters(
  rows: ReadonlyArray<Record<string, unknown>>,
  columns: ReadonlyArray<string>,
  filters: ReadonlyArray<FilterSpec>,
): Array<Record<string, unknown>> {
  if (filters.length === 0) return [...rows];
  const colSet = new Set(columns);
  const compiled = filters.map((flt) => {
    if (!colSet.has(flt.column)) {
      throw new Error(`Unknown filter column ${flt.column}`);
    }
    const method = flt.method ?? (Array.isArray(flt.values) ? "isin" : "eq");
    if (method === "isin") {
      return {
        col: flt.column,
        method: "isin" as const,
        target: new Set((flt.values as Array<unknown>).map(String)),
      };
    }
    return { col: flt.column, method: "eq" as const, target: String(flt.values) };
  });

  return rows.filter((row) =>
    compiled.every((c) => {
      const cell = String(row[c.col] ?? "");
      return c.method === "isin" ? c.target.has(cell) : cell === c.target;
    }),
  );
}

const bordersCache = new Map<string, Record<string, unknown>>();
const borderAssets = new Map<string, string>();

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function registerBorderAsset(geojson: Record<string, unknown> | null): string | null {
  if (!geojson) return null;
  const serialized = JSON.stringify(geojson);
  const hash = sha256(serialized).slice(0, 12);
  const key = `borders/${hash}.json`;
  if (!borderAssets.has(key)) {
    borderAssets.set(key, serialized);
  }
  return key;
}

function isTargetGeometry(geom: unknown): geom is TargetGeometry {
  if (!geom || typeof geom !== "object") return false;
  const type = (geom as { type?: unknown }).type;
  return (
    type === "Polygon" ||
    type === "MultiPolygon" ||
    type === "LineString" ||
    type === "MultiLineString"
  );
}

interface RawGeoJsonFeature {
  readonly type: "Feature";
  readonly properties?: Record<string, unknown> | null;
  readonly geometry?: unknown;
}

const geojsonCache = new Map<string, ReadonlyArray<RawGeoJsonFeature>>();

function loadGeoJsonFeatures(relPath: string): ReadonlyArray<RawGeoJsonFeature> {
  const cached = geojsonCache.get(relPath);
  if (cached) return cached;
  const parsed = JSON.parse(readFileSync(resolve(ROOT, relPath), "utf-8")) as {
    features?: ReadonlyArray<RawGeoJsonFeature>;
  };
  const features = parsed.features ?? [];
  geojsonCache.set(relPath, features);
  return features;
}

function simplifyGeoJsonForBorders(
  geojson: Record<string, unknown>,
  toleranceDeg = 0.02,
): Record<string, unknown> {
  if (geojson.type === "Feature") {
    const geom = (geojson as { geometry?: unknown }).geometry;
    return {
      type: "Feature",
      properties: {},
      geometry: isTargetGeometry(geom) ? simplifyGeometry(geom, toleranceDeg, 3) : geom,
    };
  }
  if (geojson.type === "FeatureCollection") {
    const features = ((geojson.features ?? []) as ReadonlyArray<RawGeoJsonFeature>)
      .filter((f) => isTargetGeometry(f.geometry))
      .map((f) => ({
        type: "Feature",
        properties: {},
        geometry: simplifyGeometry(f.geometry as TargetGeometry, toleranceDeg, 3),
      }));
    return { type: "FeatureCollection", features };
  }
  return geojson;
}

function loadBorders(
  filename: string | null | undefined,
  filterKey: string | null | undefined,
  filterValue: string | null | undefined,
): Record<string, unknown> | null {
  if (!filename) return null;
  let geojson = bordersCache.get(filename);
  if (!geojson) {
    geojson = JSON.parse(readFileSync(resolve(ROOT, filename), "utf-8")) as Record<string, unknown>;
    bordersCache.set(filename, geojson);
  }
  if (!filterKey || filterValue === null || filterValue === undefined) {
    return simplifyGeoJsonForBorders(geojson, 0.02);
  }
  const features = (geojson.features ?? []) as Array<Record<string, unknown>>;
  for (const feature of features) {
    const props = feature.properties as Record<string, unknown> | undefined;
    if (props && props[filterKey] === filterValue) {
      return simplifyGeoJsonForBorders(feature, 0.015);
    }
  }
  return null;
}

function parseFloatStrict(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseIntDefault(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function isGeoJsonPath(path: string): boolean {
  return path.endsWith(".geojson") || path.endsWith(".json");
}

function compileSourcePlaces(
  sourceParams: Record<string, unknown>,
  levelParams: Record<string, unknown>,
): {
  readonly places: Array<CompiledPlace>;
  readonly rawRows: Array<Record<string, unknown>>;
  readonly columns: ReadonlyArray<string>;
} {
  const file = String(sourceParams.file ?? levelParams.file);
  const filters = (sourceParams.filters ?? levelParams.filters ?? []) as ReadonlyArray<FilterSpec>;
  const colPlace = String(sourceParams.col_place ?? levelParams.col_place);
  const colHint = String(sourceParams.col_hint ?? levelParams.col_hint);
  const colGroup = String(sourceParams.col_group ?? levelParams.col_group);
  const useHintFlag = Boolean(sourceParams.use_hint ?? levelParams.use_hint);
  const singleGroupFlag = Boolean(sourceParams.single_group ?? levelParams.single_group);

  if (isGeoJsonPath(file)) {
    const rawFeatures = loadGeoJsonFeatures(file);
    const propKeys = new Set<string>();
    for (const f of rawFeatures) {
      if (f.properties) {
        for (const k of Object.keys(f.properties)) propKeys.add(k);
      }
    }
    const columns = [...propKeys];
    const rows = rawFeatures.map((f, idx) => ({
      ...(f.properties ?? {}),
      __featureIdx: idx,
    }));
    const filtered = applyFilters(rows, columns, filters);

    const simplifyTol = Number(sourceParams.simplify_tolerance ?? levelParams.simplify_tolerance ?? 0.02);
    const haloTol = Number(
      sourceParams.halo_tolerance ?? levelParams.halo_tolerance ?? Math.max(simplifyTol * 2.5, 0.04),
    );
    const useHint = useHintFlag && propKeys.has(colHint);
    const singleGroup = singleGroupFlag || !propKeys.has(colGroup);

    const places: Array<CompiledPlace> = [];
    for (const row of filtered) {
      const f = rawFeatures[Number(row.__featureIdx)];
      if (!f || !isTargetGeometry(f.geometry)) continue;
      const place = String(row[colPlace] ?? "").trim();
      if (!place) continue;
      const hint = useHint ? String(row[colHint] ?? "").trim() : "";
      const group = singleGroup ? 0 : parseIntDefault(row[colGroup], 0);
      const geometry = simplifyGeometry(f.geometry, simplifyTol, 4);
      const haloGeometry = simplifyGeometry(f.geometry, haloTol, 3, 0.01);
      const center = computeVisualCenter(geometry);
      places.push({
        place,
        hint,
        lon: Math.round(center.lon * 10_000) / 10_000,
        lat: Math.round(center.lat * 10_000) / 10_000,
        group,
        geometry,
        haloGeometry,
      });
    }
    return { places, rawRows: [], columns };
  }

  const table = loadCsvTable(file);
  const filteredRows = applyFilters(table.rows, table.columns, filters);
  const colLon = String(sourceParams.col_lon ?? levelParams.col_lon);
  const colLat = String(sourceParams.col_lat ?? levelParams.col_lat);
  const colSet = new Set(table.columns);

  const useHint = useHintFlag && colSet.has(colHint);
  const singleGroup = singleGroupFlag || !colSet.has(colGroup);

  const places: Array<CompiledPlace> = [];
  for (const row of filteredRows) {
    const lon = parseFloatStrict(row[colLon]);
    const lat = parseFloatStrict(row[colLat]);
    if (lon === null || lat === null) continue;
    const place = String(row[colPlace] ?? "").trim();
    const hint = useHint ? String(row[colHint] ?? "").trim() : "";
    const group = singleGroup ? 0 : parseIntDefault(row[colGroup], 0);
    places.push({ place, hint, lon, lat, group });
  }
  return { places, rawRows: filteredRows, columns: table.columns };
}

function compileLevel(
  mapDescr: Record<string, unknown>,
  levelParams: Record<string, unknown>,
): {
  readonly compiled: CompiledLevel;
  readonly sampleableCount: number;
  readonly rawRows: Array<Record<string, unknown>>;
  readonly columns: ReadonlyArray<string>;
} {
  const sourcesSpec = levelParams.sources as ReadonlyArray<Record<string, unknown>> | null | undefined;
  const places: Array<CompiledPlace> = [];
  let rawRows: Array<Record<string, unknown>> = [];
  let columns: ReadonlyArray<string> = [];

  if (Array.isArray(sourcesSpec) && sourcesSpec.length > 0) {
    for (const src of sourcesSpec) {
      const part = compileSourcePlaces(src, levelParams);
      places.push(...part.places);
      if (rawRows.length === 0 && part.rawRows.length > 0) {
        rawRows = part.rawRows;
        columns = part.columns;
      }
    }
  } else {
    const single = compileSourcePlaces({ file: mapDescr.file }, levelParams);
    places.push(...single.places);
    rawRows = single.rawRows;
    columns = single.columns;
  }

  const counts = new Map<number, number>();
  for (const p of places) {
    counts.set(p.group, (counts.get(p.group) ?? 0) + 1);
  }

  const minGroup = Number(levelParams.min_group ?? 0);
  const maxGroup =
    levelParams.max_group !== undefined && levelParams.max_group !== null
      ? Number(levelParams.max_group)
      : counts.size > 0
        ? Math.max(...counts.keys())
        : 0;

  const rawWeights: Array<number> = Array.isArray(levelParams.weights)
    ? (levelParams.weights as Array<number>)
    : Array.from({ length: Math.max(counts.size, 1) }, () => 1);

  const cropped = rawWeights.slice(minGroup, maxGroup + 1);
  const weightedPairs: Array<[number, number]> = cropped.map((w, idx) => {
    const grp = minGroup + idx;
    return [grp, Number(w) * (counts.get(grp) ?? 0)];
  });
  const totalWeight = weightedPairs.reduce((acc, [, w]) => acc + w, 0);
  const weights: Record<string, number> = {};
  if (totalWeight > 0) {
    for (const [grp, w] of weightedPairs) {
      if (w > 0) weights[String(grp)] = w / totalWeight;
    }
  }

  let sampleableCount = 0;
  for (const [grp, cnt] of counts.entries()) {
    if ((weights[String(grp)] ?? 0) > 0) sampleableCount += cnt;
  }

  let bbox: [[number, number], [number, number]] = [
    [0, 0],
    [0, 0],
  ];
  if (
    Array.isArray(levelParams.bbox) &&
    levelParams.bbox.length === 2 &&
    Array.isArray(levelParams.bbox[0]) &&
    Array.isArray(levelParams.bbox[1])
  ) {
    bbox = [
      [Number(levelParams.bbox[0][0]), Number(levelParams.bbox[0][1])],
      [Number(levelParams.bbox[1][0]), Number(levelParams.bbox[1][1])],
    ];
  } else if (places.length > 0) {
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    const extend = (lat: number, lon: number): void => {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    };
    for (const p of places) {
      if (p.geometry) {
        const [[gMaxLat, gMinLon], [gMinLat, gMaxLon]] = computeGeometryBbox(p.geometry);
        extend(gMaxLat, gMinLon);
        extend(gMinLat, gMaxLon);
      } else {
        extend(p.lat, p.lon);
      }
    }
    bbox = [
      [maxLat, minLon],
      [minLat, maxLon],
    ];
  }

  const charDist = geodesicDistanceKm(
    { lon: bbox[0][1], lat: bbox[0][0] },
    { lon: bbox[1][1], lat: bbox[1][0] },
  );
  const harshness = Number(levelParams.harshness ?? 0.7);
  const distance = charDist ** harshness;

  let borderGeoJson: Record<string, unknown> | null = null;
  let bordersStyle: BorderDisplayStyle = "outline";
  const refBorders = levelParams.reference_borders as string | null | undefined;

  if (refBorders === "self") {
    const geomFeatures = places
      .filter((p) => p.geometry)
      .map((p) => ({
        type: "Feature",
        properties: {},
        geometry: p.haloGeometry ?? p.geometry,
      }));
    if (geomFeatures.length > 0) {
      borderGeoJson = { type: "FeatureCollection", features: geomFeatures };
      bordersStyle = "reference";
    }
  } else if (typeof refBorders === "string" && refBorders.length > 0) {
    borderGeoJson = loadBorders(refBorders, null, null);
    bordersStyle = "reference";
  } else if (levelParams.map_borders) {
    borderGeoJson = loadBorders(
      levelParams.map_borders_file as string | null,
      levelParams.map_borders_filter_key as string | null,
      levelParams.map_borders_filter_value as string | null,
    );
    bordersStyle = "outline";
  }

  const bordersKey = registerBorderAsset(borderGeoJson);
  const hideBasemapLayers = Array.isArray(levelParams.hide_basemap_layers)
    ? (levelParams.hide_basemap_layers as ReadonlyArray<string>)
    : [];
  const rawQuotas = levelParams.geometry_quotas as
    | Partial<Record<GeometryKind, number>>
    | null
    | undefined;

  return {
    compiled: {
      label: String(levelParams.label ?? "Normal"),
      places,
      weights,
      minGroup,
      maxGroup,
      harshness,
      bbox,
      charDist,
      distance,
      tiles: String(levelParams.tiles ?? "flat"),
      borders: null,
      bordersKey,
      bordersStyle,
      ...(hideBasemapLayers.length > 0 ? { hideBasemapLayers } : {}),
      ...(rawQuotas ? { geometryQuotas: rawQuotas } : {}),
    },
    sampleableCount,
    rawRows,
    columns,
  };
}

function stripDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/æ/g, "ae")
    .replace(/Æ/g, "AE");
}

function buildNamePools(): void {
  const playerNames = Array.from(
    new Set(
      readFileSync(resolve(ROOT, "data/player_names.txt"), "utf-8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    ),
  );
  const gameNames = Array.from(
    new Set(
      readFileSync(resolve(ROOT, "data/game_names.txt"), "utf-8")
        .split(/\r?\n/)
        .map((l) => stripDiacritics(l.trim()))
        .filter(Boolean),
    ),
  );

  const output = `// Generated by scripts/build-datasets.ts — do not edit by hand.\nexport const PLAYER_NAMES: ReadonlyArray<string> = ${JSON.stringify(playerNames)};\nexport const GAME_NAMES: ReadonlyArray<string> = ${JSON.stringify(gameNames)};\n`;
  writeFileSync(resolve(ROOT, "server/domain/namePools.ts"), output, "utf-8");
}

function main(): void {
  const codes = readCodes("data/codes.txt");
  const rawCatalog = JSON.parse(
    readFileSync(resolve(ROOT, "datasets.json"), "utf-8"),
  ) as {
    presets: Record<string, Record<string, unknown>>;
    datasets: Array<{ group: string | null; maps: Array<Record<string, unknown>> }>;
  };

  const presets: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(rawCatalog.presets)) {
    presets[k] = preprocess(deepClone(v));
  }
  presets.default = mergeDescriptor(presets.default, DEFAULTS);

  // Output compiled datasets outside public/ so they live in R2, never in Worker assets.
  rmSync(resolve(ROOT, "public/datasets"), { recursive: true, force: true });
  const outBase = resolve(ROOT, ".datasets-build");
  rmSync(outBase, { recursive: true, force: true });
  mkdirSync(resolve(outBase, "maps"), { recursive: true });
  mkdirSync(resolve(outBase, "editor"), { recursive: true });
  mkdirSync(resolve(outBase, "borders"), { recursive: true });

  const fileHashes: Record<string, string> = {};
  const writeDatasetFile = (key: string, content: string): void => {
    writeFileSync(resolve(outBase, key), content, "utf-8");
    fileHashes[key] = sha256(content).slice(0, 16);
  };

  const manifestGroups: Array<DatasetGroup> = [];
  const fullGroups: Array<{ group: string | null; maps: Array<Record<string, unknown>> }> = [];
  let totalMaps = 0;

  for (const rawGroup of rawCatalog.datasets) {
    const expandedMaps: Array<{
      readonly descr: Record<string, unknown>;
      readonly compiled: CompiledMap;
      readonly editor: EditorDatasetAsset;
    }> = [];

    for (const rawEntry of rawGroup.maps) {
      const entry = deepClone(rawEntry);
      let rawMaps: Array<Record<string, unknown>> = [];

      if (entry.method === "generate_countries") {
        const args = entry.args as { base_file: string; column: string; preset: string };
        const table = loadCsvTable(args.base_file);
        const seen = new Set<string>();
        for (const row of table.rows) {
          const val = String(row[args.column] ?? "");
          if (val !== "" && !seen.has(val)) {
            seen.add(val);
            rawMaps.push({
              name: codes[val] ?? val,
              map_id: val,
              preset: args.preset,
              file: args.base_file,
              filters: [{ column: args.column, values: val }],
            });
          }
        }
      } else if ("spec_file" in entry || (typeof entry.file === "string" && entry.file.includes("*"))) {
        const isSpec = "spec_file" in entry;
        const pattern = String(isSpec ? entry.spec_file : entry.file);
        if (isSpec) delete entry.spec_file;
        const [prefix, suffix] = pattern.includes("*") ? pattern.split("*") : ["", ""];
        const files = globSync(pattern, { cwd: ROOT })
          .map((f) => f.replaceAll("\\", "/"))
          .sort();
        for (const fn of files) {
          const mergedEntry = isSpec
            ? {
                ...entry,
                ...(JSON.parse(readFileSync(resolve(ROOT, fn), "utf-8")) as Record<string, unknown>),
              }
            : { ...entry, file: fn };
          const code = suffix ? fn.slice(prefix.length, fn.length - suffix.length) : fn.slice(prefix.length);
          const displayName = codes[code] ?? code;
          const resolved: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(mergedEntry)) {
            resolved[k] =
              typeof v === "string"
                ? v.replaceAll("<id>", code).replaceAll("<name>", displayName)
                : v;
          }
          rawMaps.push(resolved);
        }
      } else {
        rawMaps = [entry];
      }

      const batch: typeof expandedMaps = [];
      for (const rawMap of rawMaps) {
        const merged = resolveDescriptor(preprocess(rawMap), presets);
        const levels = merged.levels as Array<Record<string, unknown>>;

        const validLevelPairs: Array<{
          readonly params: Record<string, unknown>;
          readonly built: ReturnType<typeof compileLevel>;
        }> = [];
        const possibleIndices: Array<number> = [];

        for (let idx = 0; idx < levels.length; idx += 1) {
          const built = compileLevel(merged, levels[idx]);
          if (built.compiled.places.length >= MIN_MAP_POINTS) {
            possibleIndices.push(idx);
          }
          if (built.sampleableCount >= MIN_MAP_POINTS) {
            validLevelPairs.push({ params: levels[idx], built });
          }
        }

        if (validLevelPairs.length === 0) {
          if (possibleIndices.length > 0) {
            merged.single_group = true;
            const fallback = {
              ...levels[possibleIndices[0]],
              single_group: true,
              weights: [1],
            };
            validLevelPairs.push({ params: fallback, built: compileLevel(merged, fallback) });
          } else {
            continue;
          }
        }

        const finalLevels = validLevelPairs.map((p) => p.params);
        merged.levels = finalLevels;
        let defaultLevel = Number(merged.default_level ?? 0);
        if (defaultLevel >= finalLevels.length) {
          defaultLevel = finalLevels.length - 1;
        }
        merged.default_level = defaultLevel;

        const mapId = String(merged.map_id);
        const mapName = String(merged.name);
        const defaultBuilt = validLevelPairs[defaultLevel].built;
        const defaultLevelParams = validLevelPairs[defaultLevel].params;

        const compiled: CompiledMap = {
          map_id: mapId,
          name: mapName,
          default_level: defaultLevel,
          levels: validLevelPairs.map((p) => p.built.compiled),
        };

        const editor: EditorDatasetAsset = {
          dataset: mapName,
          bbox: defaultBuilt.compiled.bbox,
          columns: defaultBuilt.columns,
          converter: {
            place: String(defaultLevelParams.col_place),
            hint: String(defaultLevelParams.col_hint),
            lon: String(defaultLevelParams.col_lon),
            lat: String(defaultLevelParams.col_lat),
            group: String(defaultLevelParams.col_group),
            rank: String(defaultLevelParams.col_rank),
          },
          points: defaultBuilt.rawRows,
        };

        batch.push({ descr: merged, compiled, editor });
      }

      batch.sort((a, b) => a.compiled.name.localeCompare(b.compiled.name, "en"));
      expandedMaps.push(...batch);
    }

    const infos: Array<DatasetInfo> = [];
    const fullItems: Array<Record<string, unknown>> = [];

    for (const item of expandedMaps) {
      totalMaps += 1;
      infos.push({
        map_id: item.compiled.map_id,
        name: item.compiled.name,
        default_level: item.compiled.default_level,
        levels: item.compiled.levels.map((lvl, index) => ({ index, name: lvl.label })),
      });
      fullItems.push(item.descr);

      writeDatasetFile(`maps/${item.compiled.map_id}.json`, JSON.stringify(item.compiled));
      writeDatasetFile(`editor/${item.compiled.map_id}.json`, JSON.stringify(item.editor));
    }

    manifestGroups.push({ group: rawGroup.group, maps: infos });
    fullGroups.push({ group: rawGroup.group, maps: fullItems });
  }

  for (const [key, content] of borderAssets.entries()) {
    writeDatasetFile(key, content);
  }

  writeDatasetFile("manifest.json", JSON.stringify(manifestGroups));
  writeDatasetFile("manifest-full.json", JSON.stringify(fullGroups));

  const sortedKeys = Object.keys(fileHashes).sort();
  const digest = sha256(sortedKeys.map((k) => `${k}:${fileHashes[k]}`).join("\n")).slice(0, 24);
  writeFileSync(
    resolve(outBase, "_sync-manifest.json"),
    JSON.stringify({ digest, files: fileHashes }),
    "utf-8",
  );
  buildNamePools();

  console.log(
    `Built ${totalMaps} compiled datasets + ${borderAssets.size} border files into .datasets-build/ (digest ${digest})`,
  );
}

main();
