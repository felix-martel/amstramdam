import { Effect } from "effect";
import { geodesicDistanceKm, type InvalidCoordinatesError, normalizeCoordinates } from "./geo";
import type { GuessRecord, MetricSummary } from "./protocol";

export interface ScoringOptions {
  readonly scoreMultiplier: number;
  readonly distParam: number;
  readonly timeParam: number;
  readonly precisionMode: boolean;
  readonly nonLinear: boolean;
}

export interface PlaceTarget {
  readonly place: string;
  readonly hint: string;
  readonly lon: number;
  readonly lat: number;
}

export function timeScore(delta: number, timeParam: number, precisionMode: boolean): number {
  if (precisionMode) return 0;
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
): number {
  const safeDistParam = Math.max(distParam, 1e-6);
  const base = scoreMultiplier * Math.max(0, 1 - dist / safeDistParam);
  return nonLinear ? base + nonLinearBonus(dist, safeDistParam, scoreMultiplier) : base;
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
  const dist = geodesicDistanceKm(
    { lon: input.target.lon, lat: input.target.lat },
    normalized,
  );
  const sd = distScore(
    dist,
    input.options.distParam,
    input.options.scoreMultiplier,
    input.options.nonLinear,
  );
  const st = sd * timeScore(delta, input.options.timeParam, input.options.precisionMode);
  const score = Math.round(st + sd);
  const msg = formatScoreMessage(dist, delta, sd, st, score);

  return {
    player: input.player,
    dist,
    delta,
    score,
    msg,
    guess: normalized,
    answer: {
      name: input.target.place,
      lon: input.target.lon,
      lat: input.target.lat,
    },
    st,
    sd,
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
