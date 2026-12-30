import { Predicate, Schema } from "effect";
import type { GeometryKind, TargetGeometry } from "./geo";

export const GameStatusSchema = Schema.Literals([
  "not-launched",
  "before-start",
  "running",
  "correction",
  "finished",
]);
export type GameStatus = Schema.Schema.Type<typeof GameStatusSchema>;

export const CoordinatesSchema = Schema.Struct({
  lon: Schema.Finite,
  lat: Schema.Finite,
});
export type Coordinates = Schema.Schema.Type<typeof CoordinatesSchema>;

export const BoundingBoxSchema = Schema.Tuple([
  Schema.Tuple([Schema.Number, Schema.Number]),
  Schema.Tuple([Schema.Number, Schema.Number]),
]);
export type BoundingBox = Schema.Schema.Type<typeof BoundingBoxSchema>;

export interface Answer {
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
  readonly geometry?: TargetGeometry;
  readonly haloGeometry?: TargetGeometry;
}

export interface GuessRecord {
  readonly player: string;
  readonly dist: number;
  readonly delta: number;
  readonly score: number;
  readonly msg: string;
  readonly guess: Coordinates;
  readonly answer: Answer;
  readonly st: number;
  readonly sd: number;
  readonly inside?: boolean;
  readonly closest?: Coordinates;
}

export const MetricSummarySchema = Schema.Union([Schema.Number, Schema.Literal("-")]);
export type MetricSummary = Schema.Schema.Type<typeof MetricSummarySchema>;

export const LeaderboardEntrySchema = Schema.Struct({
  player: Schema.String,
  score: Schema.Number,
  dist: MetricSummarySchema,
  delta: MetricSummarySchema,
});
export type LeaderboardEntry = Schema.Schema.Type<typeof LeaderboardEntrySchema>;

export const AvailableGameSchema = Schema.Struct({
  name: Schema.String,
  map: Schema.String,
  players: Schema.Number,
  difficulty: Schema.Number,
});
export type AvailableGame = Schema.Schema.Type<typeof AvailableGameSchema>;

export const LevelDescriptionSchema = Schema.Struct({
  index: Schema.Number,
  name: Schema.String,
});

export const DatasetInfoSchema = Schema.Struct({
  map_id: Schema.String,
  name: Schema.String,
  default_level: Schema.Number,
  levels: Schema.Array(LevelDescriptionSchema),
});
export type DatasetInfo = Schema.Schema.Type<typeof DatasetInfoSchema>;

export const DatasetGroupSchema = Schema.Struct({
  group: Schema.NullOr(Schema.String),
  maps: Schema.Array(DatasetInfoSchema),
});
export type DatasetGroup = Schema.Schema.Type<typeof DatasetGroupSchema>;

export type BorderDisplayStyle = "outline" | "reference";

export interface CompiledPlace {
  readonly place: string;
  readonly hint: string;
  readonly lon: number;
  readonly lat: number;
  readonly group: number;
  readonly geometry?: TargetGeometry;
  /** Coarser simplified geometry for fast 60fps Buffer Halo expansion. */
  readonly haloGeometry?: TargetGeometry;
}

export interface CompiledLevel {
  readonly label: string;
  readonly places: ReadonlyArray<CompiledPlace>;
  readonly weights: Readonly<Record<string, number>>;
  readonly minGroup: number;
  readonly maxGroup: number;
  readonly harshness: number;
  readonly bbox: [[number, number], [number, number]];
  readonly charDist: number;
  readonly distance: number;
  readonly tiles: string;
  readonly borders: Record<string, unknown> | null;
  /** R2 key for cached GeoJSON borders (served via /borders/<id>). */
  readonly bordersKey?: string | null;
  readonly bordersStyle?: BorderDisplayStyle;
  readonly hideBasemapLayers?: ReadonlyArray<string>;
  /** Optional per-geometry-kind quotas for stratified mixed-map sampling. */
  readonly geometryQuotas?: Readonly<Partial<Record<GeometryKind, number>>>;
}

export interface CompiledMap {
  readonly map_id: string;
  readonly name: string;
  readonly default_level: number;
  readonly levels: ReadonlyArray<CompiledLevel>;
}

export interface EditorDatasetAsset {
  readonly dataset: string;
  readonly bbox: [[number, number], [number, number]];
  readonly columns: ReadonlyArray<string>;
  readonly converter: Readonly<Record<string, string>>;
  readonly points: ReadonlyArray<Record<string, unknown>>;
}

export const MIN_RUNS = 1;
export const MAX_RUNS = 50;
export const MIN_DURATION = 2;
export const MAX_DURATION = 60;
export const MIN_WAIT_DURATION = 1;
export const MAX_WAIT_DURATION = 30;
export const LAUNCH_COUNTDOWN_SECONDS = 3;
export const MAX_CHAT_MESSAGE_LENGTH = 500;

export interface GameSettings {
  readonly scoreMultiplier: number;
  readonly nRuns: number;
  readonly runDuration: number;
  readonly waitDuration: number;
  readonly maxDurationForTimeBonus: number;
  readonly addNonLinearBonus: boolean;
  readonly allowZoom: boolean;
  readonly gameExpirationHours: number;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  scoreMultiplier: 1000,
  nRuns: 10,
  runDuration: 10,
  waitDuration: 5,
  maxDurationForTimeBonus: 5,
  addNonLinearBonus: true,
  allowZoom: false,
  gameExpirationHours: 6,
};

export interface GameCreateParams {
  readonly datasetName: string;
  readonly level: number;
  readonly isPublic: boolean;
  readonly isPermanent: boolean;
  readonly waitDuration: number;
  readonly nRuns: number;
  readonly runDuration: number;
}

export interface ClientGamePageParams {
  readonly map: string;
  readonly wait_time: number;
  readonly bbox: [[number, number], [number, number]];
  readonly ssl_disabled: boolean;
  readonly difficulty: number;
  readonly tiles: string;
  readonly allow_zoom: boolean;
  readonly duration: number;
  readonly borders: Record<string, unknown> | null;
  readonly borders_url: string | null;
  readonly borders_style: BorderDisplayStyle;
  readonly hide_basemap_layers: ReadonlyArray<string>;
}

export function parseBool(value: unknown, defaultValue = false): boolean {
  if (value === null || value === undefined) return defaultValue;
  if (Predicate.isBoolean(value)) return value;
  if (Predicate.isNumber(value)) return value !== 0;
  if (Predicate.isString(value)) {
    return ["1", "true", "on", "yes"].includes(value.trim().toLowerCase());
  }
  return defaultValue;
}

function parseIntClamped(value: unknown, fallback: number, min: number, max: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function parseGameParams(
  data: Record<string, unknown>,
  defaults: GameSettings = DEFAULT_GAME_SETTINGS,
): GameCreateParams {
  const rawMap = data.map;
  const datasetName =
    Predicate.isString(rawMap) && rawMap.trim().length > 0 ? rawMap.trim() : "world";

  return {
    datasetName,
    level: parseIntClamped(data.difficulty, 0, 0, 10),
    isPublic: parseBool(data.public, false),
    isPermanent: false,
    nRuns: parseIntClamped(data.runs, defaults.nRuns, MIN_RUNS, MAX_RUNS),
    runDuration: parseIntClamped(data.duration, defaults.runDuration, MIN_DURATION, MAX_DURATION),
    waitDuration: parseIntClamped(
      data.wait_time,
      defaults.waitDuration,
      MIN_WAIT_DURATION,
      MAX_WAIT_DURATION,
    ),
  };
}

// ── Client <-> Server WebSocket protocol ──

export const ClientMessageSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("connection"),
    payload: Schema.optional(
      Schema.Struct({
        pseudo: Schema.optional(Schema.NullOr(Schema.String)),
        player: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  }),
  Schema.Struct({
    type: Schema.Literal("launch"),
    payload: Schema.optional(Schema.Unknown),
  }),
  Schema.Struct({
    type: Schema.Literal("guess"),
    payload: CoordinatesSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("chat:send"),
    payload: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("name-change"),
    payload: Schema.Struct({
      name: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  }),
  Schema.Struct({
    type: Schema.Literal("request-game-change"),
    payload: Schema.Record(Schema.String, Schema.Unknown),
  }),
]);
export type ClientMessage = Schema.Schema.Type<typeof ClientMessageSchema>;

export interface ServerMessage {
  readonly type: string;
  readonly payload?: unknown;
}

export class UnknownDatasetError extends Schema.TaggedError<UnknownDatasetError>()(
  "UnknownDatasetError",
  {
    mapId: Schema.String,
  },
) {}

export class RoomNotFoundError extends Schema.TaggedError<RoomNotFoundError>()("RoomNotFoundError", {
  name: Schema.String,
}) {}

export class InvalidGameActionError extends Schema.TaggedError<InvalidGameActionError>()(
  "InvalidGameActionError",
  {
    reason: Schema.String,
  },
) {}
