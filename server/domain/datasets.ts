import type { CompiledLevel, CompiledMap, CompiledPlace, EditorDatasetAsset } from "./protocol";

export interface DatasetGeometryPreview {
  readonly dataset: string;
  readonly bbox: [[number, number], [number, number]];
  readonly points: ReadonlyArray<{
    readonly coords: readonly [number, number];
    readonly data: { readonly rank: number; readonly group: number };
  }>;
  readonly stats: Record<string, never>;
}

export function selectLevel(map: CompiledMap, levelIndex?: number): CompiledLevel {
  const idx = levelIndex ?? map.default_level;
  const clamped = Math.max(0, Math.min(idx, map.levels.length - 1));
  return map.levels[clamped];
}

/**
 * Weighted sample of up to `count` distinct places without replacement,
 * using Efraimidis-Spirakis in log-space (exact match for Python GameMap.sample).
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
  const keyed = eligible.map(({ place, weight }) => ({
    key: Math.log(Math.max(rng(), 1e-300)) / weight,
    place,
  }));
  keyed.sort((a, b) => b.key - a.key);

  const chosen = keyed.slice(0, targetCount).map((entry) => entry.place);
  // Fisher-Yates shuffle
  for (let i = chosen.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen;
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
