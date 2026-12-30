import { Effect } from "effect";
import { selectLevel, samplePlaces } from "./datasets";
import { cleanNickname, generateRandomIdentifier, isValidNickname, pickRandom } from "./names";
import {
  type Answer,
  type BorderDisplayStyle,
  type ClientGamePageParams,
  type CompiledMap,
  type CompiledPlace,
  DEFAULT_GAME_SETTINGS,
  type GameCreateParams,
  type GameSettings,
  type GameStatus,
  type GuessRecord,
  InvalidGameActionError,
  type LeaderboardEntry,
} from "./protocol";
import { safeMedian, scoreGuess, toAnswer } from "./scoring";

export interface RunState {
  readonly place: CompiledPlace;
  readonly startedAtMs: number | null;
  readonly records: Array<GuessRecord>;
  readonly answeredPlayers: Array<string>;
}

export interface RoomAlarmSchedule {
  readonly kind: "launch-run" | "end-run" | "terminate" | "expire";
  readonly runId: number;
  readonly atMs: number;
}

/**
 * Fully JSON-serializable room state stored in Durable Object SQLite storage.
 * Survives WebSocket hibernation and isolate eviction cleanly.
 */
export interface GameRoomState {
  readonly name: string;
  readonly createdAtMs: number;
  readonly params: GameCreateParams;
  readonly settings: GameSettings;
  readonly mapDisplayName: string;
  readonly distParam: number;
  readonly smallScale: boolean;
  readonly tiles: string;
  readonly bbox: [[number, number], [number, number]];
  readonly borders: Record<string, unknown> | null;
  readonly bordersKey: string | null;
  readonly bordersStyle: BorderDisplayStyle;
  readonly hideBasemapLayers: ReadonlyArray<string>;
  readonly players: Array<string>;
  readonly nicknames: Record<string, string>;
  readonly runs: Array<RunState>;
  readonly currRunId: number;
  readonly records: Array<Array<GuessRecord>>;
  readonly scores: Record<string, number>;
  readonly distances: Record<string, Array<number>>;
  readonly delays: Record<string, Array<number>>;
  readonly launched: boolean;
  readonly done: boolean;
  readonly status: GameStatus;
  readonly pendingAlarm: RoomAlarmSchedule | null;
}

export interface PlaceHint {
  readonly hint: string;
  /** English version, when it differs from the French one. */
  readonly hint_en?: string;
}

export function formatPlaceHint(place: CompiledPlace): PlaceHint {
  const format = (name: string, hint: string) => (hint ? `${name} (${hint})` : name);
  const hint = format(place.place, place.hint);
  const hintEn = format(place.placeEn ?? place.place, place.hintEn ?? place.hint);
  return hintEn === hint ? { hint } : { hint, hint_en: hintEn };
}

export function createRoomState(input: {
  readonly name: string;
  readonly params: GameCreateParams;
  readonly map: CompiledMap;
  readonly nowMs: number;
  readonly settings?: GameSettings;
  readonly players?: ReadonlyArray<string>;
  readonly nicknames?: Readonly<Record<string, string>>;
  readonly rng?: () => number;
}): GameRoomState {
  const settings = input.settings ?? DEFAULT_GAME_SETTINGS;
  const level = selectLevel(input.map, input.params.level);
  const clampedLevel = Math.max(0, Math.min(input.params.level, input.map.levels.length - 1));
  const distParam = Math.max(level.distance, 1);
  const sampled = samplePlaces(level, input.params.nRuns, input.rng);

  const preservedPlayers = input.players ? [...input.players] : [];
  const preservedNicknames: Record<string, string> = {};
  const scores: Record<string, number> = {};
  const distances: Record<string, Array<number>> = {};
  const delays: Record<string, Array<number>> = {};

  for (const pid of preservedPlayers) {
    if (input.nicknames?.[pid]) {
      preservedNicknames[pid] = input.nicknames[pid];
    }
    scores[pid] = 0;
    distances[pid] = [];
    delays[pid] = [];
  }

  return {
    name: input.name,
    createdAtMs: input.nowMs,
    params: { ...input.params, level: clampedLevel },
    settings,
    mapDisplayName: input.map.name,
    distParam,
    smallScale: distParam < 15,
    tiles: level.tiles,
    bbox: level.bbox,
    borders: level.borders,
    bordersKey: level.bordersKey ?? null,
    bordersStyle: level.bordersStyle ?? "outline",
    hideBasemapLayers: level.hideBasemapLayers ?? [],
    players: preservedPlayers,
    nicknames: preservedNicknames,
    runs: sampled.map((place) => ({
      place,
      startedAtMs: null,
      records: [],
      answeredPlayers: [],
    })),
    currRunId: 0,
    records: [],
    scores,
    distances,
    delays,
    launched: false,
    done: false,
    status: "not-launched",
    pendingAlarm: null,
  };
}

export function getClientPageParams(
  room: GameRoomState,
  sslDisabled: boolean,
): ClientGamePageParams {
  return {
    map: room.params.datasetName,
    bbox: room.bbox,
    ssl_disabled: sslDisabled,
    difficulty: room.params.level,
    tiles: room.tiles,
    allow_zoom: room.settings.allowZoom,
    duration: room.params.runDuration,
    borders: room.borders,
    borders_url: room.bordersKey ? `/${room.bordersKey}` : null,
    borders_style: room.bordersStyle,
    hide_basemap_layers: room.hideBasemapLayers,
  };
}

function pickAvailableNickname(
  nicknames: Readonly<Record<string, string>>,
  pool: ReadonlyArray<string>,
  rng: () => number = Math.random,
): string {
  const taken = new Set(Object.values(nicknames));
  const available = pool.filter((name) => !taken.has(name));
  if (available.length > 0) {
    return pickRandom(available, rng);
  }
  if (pool.length > 0) {
    return pickRandom(pool, rng);
  }
  return `Joueur_${generateRandomIdentifier(4)}`;
}

export function addOrReconnectPlayer(
  room: GameRoomState,
  options: {
    readonly existingPlayerId?: string | null;
    readonly requestedPseudo?: unknown;
    readonly nicknamePool: ReadonlyArray<string>;
    readonly rng?: () => number;
  },
): { readonly room: GameRoomState; readonly playerId: string; readonly pseudo: string } {
  const cleanedPseudo = isValidNickname(options.requestedPseudo)
    ? cleanNickname(options.requestedPseudo)
    : null;

  if (options.existingPlayerId && room.players.includes(options.existingPlayerId)) {
    const playerId = options.existingPlayerId;
    const pseudo =
      cleanedPseudo ??
      room.nicknames[playerId] ??
      pickAvailableNickname(room.nicknames, options.nicknamePool, options.rng);
    return {
      room: {
        ...room,
        nicknames: { ...room.nicknames, [playerId]: pseudo },
      },
      playerId,
      pseudo,
    };
  }

  let playerId = `${room.name}_${generateRandomIdentifier(16)}`;
  while (room.players.includes(playerId)) {
    playerId = `${room.name}_${generateRandomIdentifier(16)}`;
  }

  const pseudo =
    cleanedPseudo ?? pickAvailableNickname(room.nicknames, options.nicknamePool, options.rng);

  return {
    room: {
      ...room,
      players: [...room.players, playerId],
      nicknames: { ...room.nicknames, [playerId]: pseudo },
      scores: { ...room.scores, [playerId]: room.scores[playerId] ?? 0 },
      distances: { ...room.distances, [playerId]: room.distances[playerId] ?? [] },
      delays: { ...room.delays, [playerId]: room.delays[playerId] ?? [] },
    },
    playerId,
    pseudo,
  };
}

export function removePlayer(
  room: GameRoomState,
  playerId: string,
): { readonly room: GameRoomState; readonly removed: boolean; readonly allAnsweredNow: boolean } {
  if (!room.players.includes(playerId)) {
    return { room, removed: false, allAnsweredNow: false };
  }

  const players = room.players.filter((p) => p !== playerId);
  const { [playerId]: _droppedName, ...nicknames } = room.nicknames;
  const { [playerId]: _droppedScore, ...scores } = room.scores;
  const { [playerId]: _droppedDist, ...distances } = room.distances;
  const { [playerId]: _droppedDelay, ...delays } = room.delays;

  const nextRoom: GameRoomState = {
    ...room,
    players,
    nicknames,
    scores,
    distances,
    delays,
  };

  const currentRun = nextRoom.runs[nextRoom.currRunId];
  const allAnsweredNow =
    nextRoom.status === "running" &&
    players.length > 0 &&
    currentRun !== undefined &&
    players.every((p) => currentRun.answeredPlayers.includes(p));

  return { room: nextRoom, removed: true, allAnsweredNow };
}

export function renamePlayer(
  room: GameRoomState,
  playerId: string,
  rawName: unknown,
  nicknamePool: ReadonlyArray<string>,
  rng: () => number = Math.random,
): { readonly room: GameRoomState; readonly pseudo: string } | null {
  if (!room.players.includes(playerId)) return null;
  const pseudo = isValidNickname(rawName)
    ? cleanNickname(rawName)
    : pickAvailableNickname(room.nicknames, nicknamePool, rng);

  return {
    room: {
      ...room,
      nicknames: { ...room.nicknames, [playerId]: pseudo },
    },
    pseudo,
  };
}

export const launchRoom = Effect.fnUntraced(function* (
  room: GameRoomState,
): Effect.fn.Return<GameRoomState, InvalidGameActionError> {
  if (room.launched) {
    return yield* new InvalidGameActionError({ reason: `Game ${room.name} is already launched` });
  }
  return {
    ...room,
    launched: true,
    status: "before-start",
  };
});

export const startCurrentRun = Effect.fnUntraced(function* (
  room: GameRoomState,
  nowMs: number,
): Effect.fn.Return<{ readonly room: GameRoomState; readonly hint: PlaceHint }, InvalidGameActionError> {
  if (room.done) {
    return yield* new InvalidGameActionError({ reason: "Game is already complete" });
  }
  const current = room.runs[room.currRunId];
  if (!current) {
    return yield* new InvalidGameActionError({ reason: "Invalid run index" });
  }

  const runs = room.runs.map((run, idx) =>
    idx === room.currRunId ? { ...run, startedAtMs: nowMs } : run,
  );
  return {
    room: {
      ...room,
      status: "running",
      runs,
    },
    hint: formatPlaceHint(current.place),
  };
});

export const submitGuess = Effect.fnUntraced(function* (input: {
  readonly room: GameRoomState;
  readonly playerId: string;
  readonly lon: number;
  readonly lat: number;
  readonly nowMs: number;
}) {
  const { room, playerId, lon, lat, nowMs } = input;
  if (room.status !== "running") {
    return yield* new InvalidGameActionError({ reason: "Game is not running" });
  }
  if (!room.players.includes(playerId)) {
    return yield* new InvalidGameActionError({ reason: `Unknown player ${playerId}` });
  }
  const current = room.runs[room.currRunId];
  if (!current || current.startedAtMs === null) {
    return yield* new InvalidGameActionError({ reason: "Run has not started yet" });
  }
  if (current.answeredPlayers.includes(playerId)) {
    return yield* new InvalidGameActionError({ reason: "Player already answered this run" });
  }

  const record = yield* scoreGuess({
    player: playerId,
    guessLon: lon,
    guessLat: lat,
    target: current.place,
    elapsedSeconds: (nowMs - current.startedAtMs) / 1000,
    options: {
      scoreMultiplier: room.settings.scoreMultiplier,
      distParam: room.distParam,
      timeParam: room.settings.maxDurationForTimeBonus,
      nonLinear: room.settings.addNonLinearBonus,
    },
  });

  const updatedRun: RunState = {
    ...current,
    records: [...current.records, record],
    answeredPlayers: [...current.answeredPlayers, playerId],
  };

  const runs = room.runs.map((run, idx) => (idx === room.currRunId ? updatedRun : run));
  const nextRoom: GameRoomState = { ...room, runs };
  const runDone =
    nextRoom.players.length > 0 &&
    nextRoom.players.every((p) => updatedRun.answeredPlayers.includes(p));
  const totalScore = (room.scores[playerId] ?? 0) + record.score;

  return {
    room: nextRoom,
    record,
    totalScore,
    runDone,
  };
});

export function getPlayerScore(room: GameRoomState, playerId: string): LeaderboardEntry {
  return {
    player: playerId,
    score: room.scores[playerId] ?? 0,
    dist: safeMedian(room.distances[playerId] ?? []),
    delta: safeMedian(room.delays[playerId] ?? []),
  };
}

export function getLeaderboard(room: GameRoomState): Array<LeaderboardEntry> {
  return room.players
    .map((p) => getPlayerScore(room, p))
    .sort((a, b) => b.score - a.score);
}

export function getFinalResults(room: GameRoomState) {
  return {
    records: room.records.map((runRecs) =>
      runRecs.map((rec) => ({
        guess: rec.guess,
        player: rec.player,
        dist: rec.dist,
        ...(rec.inside ? { inside: rec.inside } : {}),
      })),
    ),
    places: room.runs.map((run) => ({
      location: run.place.place,
      ...(run.place.placeEn ? { location_en: run.place.placeEn } : {}),
      hint: run.place.hint,
      lon: run.place.lon,
      lat: run.place.lat,
      ...(run.place.geometry ? { geometry: run.place.geometry } : {}),
      ...(run.place.haloGeometry ? { haloGeometry: run.place.haloGeometry } : {}),
    })),
  };
}

/** Seconds the results of a run stay on screen: more players, more to read. */
export function resultsDurationSeconds(playerCount: number): number {
  if (playerCount <= 1) return 2.5;
  return playerCount <= 3 ? 4 : 7;
}

export function finishCurrentRun(room: GameRoomState): {
  readonly room: GameRoomState;
  readonly answer: Answer;
  readonly records: ReadonlyArray<GuessRecord>;
  readonly leaderboard: ReadonlyArray<LeaderboardEntry>;
  readonly done: boolean;
} {
  const current = room.runs[room.currRunId];
  const runRecords = current.records;

  const scores = { ...room.scores };
  const distances: Record<string, Array<number>> = { ...room.distances };
  const delays: Record<string, Array<number>> = { ...room.delays };

  for (const rec of runRecords) {
    scores[rec.player] = (scores[rec.player] ?? 0) + rec.score;
    distances[rec.player] = [...(distances[rec.player] ?? []), rec.dist];
    delays[rec.player] = [...(delays[rec.player] ?? []), rec.delta];
  }

  const nextRunIndex = room.currRunId + 1;
  const done = nextRunIndex >= room.runs.length;
  const currRunId = done ? room.runs.length - 1 : nextRunIndex;

  const nextRoom: GameRoomState = {
    ...room,
    status: "correction",
    records: [...room.records, runRecords],
    scores,
    distances,
    delays,
    currRunId,
    done,
  };

  return {
    room: nextRoom,
    answer: toAnswer(current.place),
    records: runRecords,
    leaderboard: getLeaderboard(nextRoom),
    done,
  };
}

export function terminateRoom(room: GameRoomState): {
  readonly room: GameRoomState;
  readonly leaderboard: ReadonlyArray<LeaderboardEntry>;
  readonly full: ReturnType<typeof getFinalResults>;
} {
  const terminated: GameRoomState = { ...room, status: "finished" };
  return {
    room: terminated,
    leaderboard: getLeaderboard(terminated),
    full: getFinalResults(terminated),
  };
}

export function isRoomExpired(room: GameRoomState, nowMs: number): boolean {
  if (room.params.isPermanent || room.players.length > 0) return false;
  const ttlMs = room.settings.gameExpirationHours * 3600 * 1000;
  return room.createdAtMs + ttlMs < nowMs;
}
