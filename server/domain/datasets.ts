import { type GeometryKind, getGeometryKind, type TargetGeometry } from "./geo";
import type { CompiledLevel, CompiledMap, CompiledPlace, EditorDatasetAsset } from "./protocol";

export interface DatasetGeometryPreview {
  readonly dataset: string;
  readonly bbox: [[number, number], [number, number]];
  readonly points: ReadonlyArray<{
    readonly coords: readonly [number, number];
    readonly data: { readonly rank: number; readonly group: number };
    readonly geometry?: TargetGeometry;
  }>;
  readonly stats: Record<string, never>;
}

export function selectLevel(map: CompiledMap, levelIndex?: number): CompiledLevel {
  const idx = levelIndex ?? map.default_level;
  const clamped = Math.max(0, Math.min(idx, map.levels.length - 1));
  return map.levels[clamped];
}

function weightedSampleFromPool(
  eligible: ReadonlyArray<{ readonly place: CompiledPlace; readonly weight: number }>,
  count: number,
  rng: () => number,
): Array<CompiledPlace> {
  const targetCount = Math.min(count, eligible.length);
  if (targetCount <= 0) return [];
  const keyed = eligible.map(({ place, weight }) => ({
    key: Math.log(Math.max(rng(), 1e-300)) / weight,
    place,
  }));
  keyed.sort((a, b) => b.key - a.key);
  return keyed.slice(0, targetCount).map((entry) => entry.place);
}

function shuffleInPlace<T>(items: Array<T>, rng: () => number): Array<T> {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Weighted sample of up to `count` distinct places without replacement,
 * using Efraimidis-Spirakis in log-space (exact match for Python GameMap.sample).
 * When a level contains multiple geometry kinds (points, polygons, lines),
 * stratifies across kinds (by `geometryQuotas` or equal shares) so every game
 * has a balanced mix and comparable scores.
 */
export function samplePlaces(
  level: CompiledLevel,
  count: number,
  rng: () => number = Math.random,
): Array<CompiledPlace> {
  const eligible: Array<{ place: CompiledPlace; weight: number }> = [];
  for (const place of level.places) {
    if (place.group < level.minGroup || place.group > level.maxGroup) continue;
    const weight = level.weights[String(place.group)] ?? 0;
    if (weight > 0) {
      eligible.push({ place, weight });
    }
  }
  if (eligible.length === 0) {
    throw new Error("Dataset level has no sampleable points");
  }

  const targetCount = Math.min(count, eligible.length);
  const byKind = new Map<GeometryKind, Array<{ place: CompiledPlace; weight: number }>>();
  for (const entry of eligible) {
    const kind = getGeometryKind(entry.place.geometry);
    const list = byKind.get(kind);
    if (list) list.push(entry);
    else byKind.set(kind, [entry]);
  }

  // Homogeneous map: classic Efraimidis-Spirakis draw
  if (byKind.size <= 1) {
    const chosen = weightedSampleFromPool(eligible, targetCount, rng);
    return shuffleInPlace(chosen, rng);
  }

  // Mixed-geometry map: allocate deterministic quotas across present kinds
  const kinds = [...byKind.keys()];
  const quotas = level.geometryQuotas;
  const rawShares: Array<{ kind: GeometryKind; share: number }> = kinds.map((kind) => ({
    kind,
    share: quotas && typeof quotas[kind] === "number" && quotas[kind]! > 0 ? quotas[kind]! : 1,
  }));
  const totalShare = rawShares.reduce((acc, s) => acc + s.share, 0);

  const allocations = new Map<GeometryKind, number>();
  let assigned = 0;
  const remainders: Array<{ kind: GeometryKind; frac: number }> = [];
  for (const { kind, share } of rawShares) {
    const exact = (targetCount * share) / totalShare;
    const cap = byKind.get(kind)!.length;
    const base = Math.min(cap, Math.floor(exact));
    allocations.set(kind, base);
    assigned += base;
    remainders.push({ kind, frac: exact - Math.floor(exact) });
  }
  remainders.sort((a, b) => b.frac - a.frac);
  let remaining = targetCount - assigned;
  while (remaining > 0) {
    let progressed = false;
    for (const { kind } of remainders) {
      if (remaining <= 0) break;
      const cur = allocations.get(kind) ?? 0;
      const cap = byKind.get(kind)!.length;
      if (cur < cap) {
        allocations.set(kind, cur + 1);
        remaining -= 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  const chosen: Array<CompiledPlace> = [];
  for (const [kind, n] of allocations.entries()) {
    const pool = byKind.get(kind)!;
    chosen.push(...weightedSampleFromPool(pool, n, rng));
  }
  return shuffleInPlace(chosen, rng);
}

export function buildGeometryPreview(
  map: CompiledMap,
  maxPoints = 400,
  rng: () => number = Math.random,
): DatasetGeometryPreview {
  const level = selectLevel(map);
  const rows = [...level.places];
  if (maxPoints > 0 && rows.length > maxPoints) {
    for (let i = rows.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    rows.length = maxPoints;
  }

  return {
    dataset: map.name,
    bbox: level.bbox,
    points: rows.map((p) => ({
      coords: [p.lat, p.lon] as const,
      data: { rank: p.group, group: p.group },
      ...(p.haloGeometry ? { geometry: p.haloGeometry } : p.geometry ? { geometry: p.geometry } : {}),
    })),
    stats: {},
  };
}

function escapeCsvField(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function exportEditedCsv(
  asset: EditorDatasetAsset,
  changes: {
    readonly create?: ReadonlyArray<Record<string, unknown>>;
    readonly update?: Readonly<Record<string, Record<string, unknown>>>;
  },
): string {
  const exportColumns = asset.columns.filter((c) => c !== "pid");
  const rowsByPid = new Map<number, Record<string, unknown>>();
  const order: number[] = [];

  for (const row of asset.points) {
    const pid = Number(row.pid);
    rowsByPid.set(pid, { ...row });
    order.push(pid);
  }

  for (const [pidStr, patch] of Object.entries(changes.update ?? {})) {
    const pid = Number(pidStr);
    const existing = rowsByPid.get(pid);
    if (!existing) continue;
    for (const [col, val] of Object.entries(patch)) {
      if (exportColumns.includes(col)) {
        existing[col] = val;
      }
    }
  }

  for (const item of changes.create ?? []) {
    const nextPid = order.length > 0 ? Math.max(...order) + 1 : 0;
    const pid = item.pid !== undefined ? Number(item.pid) : nextPid;
    const newRow: Record<string, unknown> = { pid };
    for (const col of exportColumns) {
      newRow[col] = item[col] ?? "";
    }
    if (!rowsByPid.has(pid)) {
      order.push(pid);
    }
    rowsByPid.set(pid, newRow);
  }

  const lines: string[] = [exportColumns.map(escapeCsvField).join(",")];
  for (const pid of order) {
    const row = rowsByPid.get(pid);
    if (!row) continue;
    lines.push(exportColumns.map((col) => escapeCsvField(row[col])).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
