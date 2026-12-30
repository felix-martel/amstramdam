import type * as GeoJSON from "geojson";

export type GameStatus =
  | "not-launched"
  | "before-start"
  | "running"
  | "correction"
  | "finished";

export interface LevelDescription {
  index: number;
  name: string;
}

export interface DatasetInfo {
  map_id: string;
  name: string;
  default_level: number;
  levels: LevelDescription[];
}

export interface DatasetGroup {
  group: string | null;
  maps: DatasetInfo[];
}

export interface AvailableGame {
  name: string;
  map: string;
  players: number;
  difficulty: number;
}

export interface AppConfig {
  is_staging: boolean;
  version: string;
}

export interface LobbyPageData {
  datasets: DatasetGroup[];
  games: AvailableGame[];
  appConfig: AppConfig;
}

export type TargetGeometry =
  | GeoJSON.Polygon
  | GeoJSON.MultiPolygon
  | GeoJSON.LineString
  | GeoJSON.MultiLineString;

export type BorderDisplayStyle = "outline" | "reference";

export interface Coordinates {
  lon: number;
  lat: number;
}

export interface AnswerCoordinates extends Coordinates {
  name: string;
  /** English name, when it differs from the French one. Same for the other `_en` fields. */
  name_en?: string;
  geometry?: TargetGeometry;
  haloGeometry?: TargetGeometry;
}

export interface GameParams {
  map: string;
  bbox: [[number, number], [number, number]];
  ssl_disabled: boolean;
  difficulty: number;
  tiles: string;
  allow_zoom: boolean;
  duration: number;
  borders: GeoJSON.Feature | GeoJSON.FeatureCollection | null;
  borders_url?: string | null;
  borders_style?: BorderDisplayStyle;
  hide_basemap_layers?: string[];
}

export interface LeaderboardEntry {
  player: string;
  score: number;
  dist: number | "-";
  delta: number | "-";
}

export interface GuessRecord {
  player: string;
  guess: Coordinates;
  answer?: AnswerCoordinates;
  dist?: number;
  delta?: number;
  score?: number;
  st?: number;
  sd?: number;
  inside?: boolean;
  closest?: Coordinates;
}

export interface ScoreNotification {
  dist: number;
  delta: number;
  score: number;
  sd: number;
  st: number;
  answer: AnswerCoordinates;
  guess: Coordinates;
  total_score: number;
  inside?: boolean;
  closest?: Coordinates;
}

export interface PlaceSummary {
  location: string;
  location_en?: string;
  hint: string;
  lon: number;
  lat: number;
  geometry?: TargetGeometry;
  haloGeometry?: TargetGeometry;
}

export interface GameSummaryData {
  places: PlaceSummary[];
  records: Array<Array<{ guess: Coordinates; player: string; dist?: number; inside?: boolean }>>;
}

export interface InitPayload {
  player: string;
  launched: boolean;
  pseudo: string | null;
  game: string;
  current: number;
  runs: number;
  diff: number;
  game_name: string;
  leaderboard: LeaderboardEntry[];
  pseudos: Record<string, string>;
}

export interface LaunchStatusPayload {
  game: string;
  runs: number;
  diff: number;
  by: string;
  small_scale: boolean;
}

export interface RunningStatusPayload {
  hint: string;
  hint_en?: string;
  current: number;
  total: number;
}

export interface CorrectionStatusPayload {
  results: GuessRecord[];
  answer: AnswerCoordinates;
  leaderboard: LeaderboardEntry[];
  done: boolean;
  /** Seconds before the next run (or the final ranking) starts. */
  wait_time: number;
}

export interface FinishedStatusPayload {
  leaderboard: LeaderboardEntry[];
  full: GameSummaryData;
}

export type StatusUpdateEvent =
  | { status: "before-start"; payload: LaunchStatusPayload }
  | { status: "running"; payload: RunningStatusPayload }
  | { status: "correction"; payload: CorrectionStatusPayload }
  | { status: "finished"; payload: FinishedStatusPayload }
  | { status: "not-launched"; payload: Record<string, unknown> };

export interface NewPlayerPayload {
  player: string;
  pseudo: string | null;
  score: LeaderboardEntry;
}

export interface NewGuessPayload {
  player: string;
  dist: number;
  delta: number;
  score: number;
}

export interface NewNamePayload {
  player: string;
  pseudo: string;
}

export interface GameChangePayload {
  name: string;
  url: string;
  map_name: string;
  player: string;
}

export interface ChatSocketPayload {
  author: string;
  message: string;
}

export interface GeometryPoint {
  coords: [number, number];
  data: {
    rank: number;
    group: number;
  };
  geometry?: TargetGeometry;
}

export interface DatasetGeometryResponse {
  dataset: string;
  bbox: [[number, number], [number, number]];
  points: GeometryPoint[];
  stats: Record<string, unknown>;
}

export type ChatNotificationContent =
  | { type: "notif-launch" | "notif-relaunch"; from: string }
  | { type: "notif-winner" | "notif-new-score"; player: string; score: number }
  | { type: "notif-new-hint"; hint: string; hint_en?: string };

export type ChatItem =
  | {
      type: "message";
      author: string;
      messages: string[];
      time: number;
    }
  | {
      type: "notification";
      time: number;
      content: ChatNotificationContent;
    };

export interface CreateGameFormValues {
  map: string;
  difficulty: number;
  public: boolean;
}
