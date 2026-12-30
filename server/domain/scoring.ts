import { Effect } from "effect";
import {
  distanceToGeometryKm,
  type GeometryKind,
  geodesicDistanceKm,
  getGeometryKind,
  type InvalidCoordinatesError,
  normalizeCoordinates,
  type TargetGeometry,
} from "./geo";
import type { Answer, GuessRecord, MetricSummary } from "./protocol";

export interface ScoringOptions {
  readonly scoreMultiplier: number;
  readonly distParam: number;
  readonly timeParam: number;
  readonly nonLinear: boolean;
}

export interface PlaceTarget {
  readonly place: string;
  readonly placeEn?: string;
  readonly hint: string;
  readonly lon: number;
  readonly lat: number;
  readonly geometry?: TargetGeometry;
  readonly haloGeometry?: TargetGeometry;
}

/**
 * Steep sub-linear decay exponents outside non-point boundaries:
 * continuous at d = 0 (full score inside), dropping sharply right outside the
 * border to reward landing inside while still ranking far misses cleanly.
 */
export const SURFACE_OUTSIDE_EXPONENT = 0.55;
export const LINE_OUTSIDE_EXPONENT = 0.65;
export const LINE_DIST_FACTOR = 0.75;
export const LINE_HIT_TOLERANCE_RATIO = 0.015;

export function timeScore(delta: number, timeParam: number): number {
  const safeParam = Math.max(timeParam, 1e-6);
  return Math.max(0, 1 - delta / safeParam);
}

export function nonLinearBonus(dist: number, distParam: number, scoreMultiplier: number): number {
  const safeDistParam = Math.max(distParam, 1e-6);
  const maxBonus = 0.2 * scoreMultiplier;
  const bonusRadius = 0.2 * safeDistParam;
  const delta = Math.max(0, bonusRadius - dist);
  return (maxBonus / (bonusRadius * bonusRadius)) * delta * delta;
}

export function distScore(
  dist: number,
  distParam: number,
  scoreMultiplier: number,
  nonLinear: boolean,
  kind: GeometryKind = "point",
): number {
  const safeDistParam = Math.max(distParam, 1e-6);
  if (kind === "point") {
    const base = scoreMultiplier * Math.max(0, 1 - dist / safeDistParam);
    return nonLinear ? base + nonLinearBonus(dist, safeDistParam, scoreMultiplier) : base;
  }

  const maxScore = nonLinear ? 1.2 * scoreMultiplier : scoreMultiplier;
  if (kind === "polygon") {
    if (dist <= 0) return maxScore;
    const ratio = dist / safeDistParam;
    if (ratio >= 1) return 0;
    return maxScore * Math.max(0, 1 - ratio ** SURFACE_OUTSIDE_EXPONENT);
  }

  // Line (river, etc.): tiny click tolerance on the drawn stroke, tighter decay
  // radius (0.75 * D) to balance 1D perpendicular error against 2D point error.
  const hitTolerance = LINE_HIT_TOLERANCE_RATIO * safeDistParam;
  const effectiveDist = Math.max(0, dist - hitTolerance);
  if (effectiveDist <= 0) return maxScore;
  const lineDistParam = safeDistParam * LINE_DIST_FACTOR;
  const ratio = effectiveDist / lineDistParam;
  if (ratio >= 1) return 0;
  return maxScore * Math.max(0, 1 - ratio ** LINE_OUTSIDE_EXPONENT);
}

export function formatScoreMessage(
  dist: number,
  delta: number,
  sd: number,
  st: number,
  score: number,
): string {
  return `Distance: ${dist.toFixed(1)}km (+${sd.toFixed(0)} pts)\nTime: ${delta.toFixed(2)}s (+${st.toFixed(0)} pts)\n\nScore: +${score} pts\n`;
}

export function toAnswer(place: PlaceTarget): Answer {
  return {
    name: place.place,
    ...(place.placeEn ? { name_en: place.placeEn } : {}),
    lon: place.lon,
    lat: place.lat,
    ...(place.geometry ? { geometry: place.geometry } : {}),
    ...(place.haloGeometry ? { haloGeometry: place.haloGeometry } : {}),
  };
}

export const scoreGuess = Effect.fnUntraced(function* (input: {
  readonly player: string;
  readonly guessLon: number;
  readonly guessLat: number;
  readonly target: PlaceTarget;
  readonly elapsedSeconds: number;
  readonly options: ScoringOptions;
}): Effect.fn.Return<GuessRecord, InvalidCoordinatesError> {
  const normalized = yield* normalizeCoordinates(input.guessLon, input.guessLat);
  const delta = Math.max(0, input.elapsedSeconds);
  const kind = getGeometryKind(input.target.geometry);

  let dist: number;
  let inside = false;
  let closest: { readonly lon: number; readonly lat: number } | undefined;

  if (input.target.geometry) {
    const geomResult = distanceToGeometryKm(normalized, input.target.geometry);
    dist = geomResult.distKm;
    inside = geomResult.inside;
    closest = geomResult.closest;
    if (kind === "line" && dist <= LINE_HIT_TOLERANCE_RATIO * Math.max(input.options.distParam, 1e-6)) {
      inside = true;
    }
  } else {
    dist = geodesicDistanceKm(
      { lon: input.target.lon, lat: input.target.lat },
      normalized,
    );
  }

  const sd = distScore(
    dist,
    input.options.distParam,
    input.options.scoreMultiplier,
    input.options.nonLinear,
    kind,
  );
  const st = sd * timeScore(delta, input.options.timeParam);
  const score = Math.round(st + sd);
  const msg = formatScoreMessage(dist, delta, sd, st, score);

  return {
    player: input.player,
    dist,
    delta,
    score,
    msg,
    guess: normalized,
    answer: toAnswer(input.target),
    st,
    sd,
    ...(inside ? { inside } : {}),
    ...(closest ? { closest } : {}),
  };
});

export function safeMedian(values: ReadonlyArray<number>): MetricSummary {
  if (values.length === 0) return "-";
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}
