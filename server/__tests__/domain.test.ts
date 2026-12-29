import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { buildGeometryPreview, exportEditedCsv, samplePlaces } from "../domain/datasets";
import {
  addOrReconnectPlayer,
  createRoomState,
  finishCurrentRun,
  getLeaderboard,
  isRoomExpired,
  launchRoom,
  removePlayer,
  renamePlayer,
  startCurrentRun,
  submitGuess,
  terminateRoom,
} from "../domain/game";
import { geodesicDistanceKm, normalizeCoordinates } from "../domain/geo";
import { cleanNickname, isValidNickname } from "../domain/names";
import {
  type CompiledLevel,
  type CompiledMap,
  type EditorDatasetAsset,
  parseGameParams,
} from "../domain/protocol";
import { scoreGuess } from "../domain/scoring";

function makeTestMap(distance = 100): CompiledMap {
  const level: CompiledLevel = {
    label: "Facile",
    places: [
      { place: "Paris", hint: "Île-de-France", lon: 2.3522, lat: 48.8566, group: 0 },
      { place: "Lyon", hint: "Auvergne-Rhône-Alpes", lon: 4.8357, lat: 45.764, group: 0 },
      { place: "Marseille", hint: "PACA", lon: 5.3698, lat: 43.2965, group: 1 },
      { place: "Lille", hint: "Hauts-de-France", lon: 3.0573, lat: 50.6292, group: 1 },
    ],
    weights: { "0": 0.7, "1": 0.3 },
    minGroup: 0,
    maxGroup: 1,
    harshness: 0.7,
    bbox: [
      [50.6292, 2.3522],
      [43.2965, 5.3698],
    ],
    charDist: 850,
    distance,
    tiles: "flat",
    borders: null,
  };
  return {
    map_id: "test_fr",
    name: "Test France",
    default_level: 0,
    levels: [level],
  };
}

describe("geo", () => {
  it("normalizes antimeridian longitudes and rejects invalid coordinates", async () => {
    const wrapped = await Effect.runPromise(normalizeCoordinates(190, 48.8));
    expect(wrapped.lon).toBeCloseTo(-170, 6);
    expect(wrapped.lat).toBeCloseTo(48.8, 6);

    const errLat = await Effect.runPromise(Effect.flip(normalizeCoordinates(2, 95)));
    expect(errLat._tag).toBe("InvalidCoordinatesError");

    const errNan = await Effect.runPromise(Effect.flip(normalizeCoordinates(Number.NaN, 0)));
    expect(errNan._tag).toBe("InvalidCoordinatesError");
  });

  it("computes accurate WGS-84 geodesic distance", () => {
    const km = geodesicDistanceKm(
      { lon: 2.3522, lat: 48.8566 },
      { lon: 4.8357, lat: 45.764 },
    );
    expect(km).toBeGreaterThan(390);
    expect(km).toBeLessThan(395);
    expect(geodesicDistanceKm({ lon: 2.3522, lat: 48.8566 }, { lon: 2.3522, lat: 48.8566 })).toBe(0);
  });
});

describe("protocol params & nicknames", () => {
  it("clamps numeric params and parses boolean flags", () => {
    const params = parseGameParams({
      map: "france",
      difficulty: "99",
      public: "true",
      precision_mode: "on",
      runs: "200",
      duration: "1",
      wait_time: "0",
    });
    expect(params.datasetName).toBe("france");
    expect(params.level).toBe(10);
    expect(params.isPublic).toBe(true);
    expect(params.precisionMode).toBe(true);
    expect(params.nRuns).toBe(50);
    expect(params.runDuration).toBe(2);
    expect(params.waitDuration).toBe(1);
  });

  it("cleans and truncates nicknames safely", () => {
    expect(isValidNickname("   ")).toBe(false);
    expect(isValidNickname("  Ada   Lovelace ")).toBe(true);
    expect(cleanNickname("  Ada   Lovelace ")).toBe("Ada Lovelace");
    expect(cleanNickname("a".repeat(30))).toBe(`${"a".repeat(20)}...`);
  });
});

describe("datasets", () => {
  it("samples distinct places without replacement and clamps to available count", () => {
    const map = makeTestMap();
    const sampled = samplePlaces(map.levels[0], 10);
    expect(sampled).toHaveLength(4);
    expect(new Set(sampled.map((p) => p.place)).size).toBe(4);
  });

  it("builds geometry preview with [lat, lon] coordinates", () => {
    const preview = buildGeometryPreview(makeTestMap(), 2);
    expect(preview.dataset).toBe("Test France");
    expect(preview.points).toHaveLength(2);
    expect(preview.points[0].coords).toHaveLength(2);
  });

  it("exports edited CSV with updates and newly created points", () => {
    const asset: EditorDatasetAsset = {
      dataset: "Sample",
      bbox: [
        [49, 2],
        [45, 5],
      ],
      columns: ["city", "lat", "lng", "pid"],
      converter: { place: "city", lat: "lat", lon: "lng" },
      points: [
        { pid: 0, city: "Paris", lat: "48.85", lng: "2.35" },
        { pid: 1, city: "Lyon", lat: "45.76", lng: "4.83" },
      ],
    };
    const csv = exportEditedCsv(asset, {
      update: { "0": { city: "Paris, FR" } },
      create: [{ city: "Nice", lat: "43.7", lng: "7.26" }],
    });
    expect(csv).toContain('"Paris, FR",48.85,2.35');
    expect(csv).toContain("Lyon,45.76,4.83");
    expect(csv).toContain("Nice,43.7,7.26");
    expect(csv).not.toContain("pid");
  });
});

describe("scoring & game state machine", () => {
  it("disables time bonus in precision mode and includes non-linear bonus on exact hit", async () => {
    const target = { place: "Paris", hint: "", lon: 2.3522, lat: 48.8566 };
    const normal = await Effect.runPromise(
      scoreGuess({
        player: "p1",
        guessLon: 2.3522,
        guessLat: 48.8566,
        target,
        elapsedSeconds: 0,
        options: {
          scoreMultiplier: 1000,
          distParam: 500,
          timeParam: 5,
          precisionMode: false,
          nonLinear: true,
        },
      }),
    );
    expect(normal.sd).toBeCloseTo(1200, 4);
    expect(normal.st).toBeCloseTo(1200, 4);
    expect(normal.score).toBe(2400);

    const precision = await Effect.runPromise(
      scoreGuess({
        player: "p1",
        guessLon: 2.3522,
        guessLat: 48.8566,
        target,
        elapsedSeconds: 0,
        options: {
          scoreMultiplier: 1000,
          distParam: 500,
          timeParam: 5,
          precisionMode: true,
          nonLinear: true,
        },
      }),
    );
    expect(precision.st).toBe(0);
    expect(precision.score).toBe(1200);
  });

  it("runs a complete multi-player game lifecycle and guards duplicate guesses", async () => {
    const smallMap = makeTestMap(12);
    let room = createRoomState({
      name: "Tyras",
      params: parseGameParams({ map: "test_fr", runs: 2, public: true }),
      map: smallMap,
      nowMs: 1_000,
    });
    expect(room.smallScale).toBe(true);
    expect(room.runs).toHaveLength(2);

    const j1 = addOrReconnectPlayer(room, {
      requestedPseudo: "Alice",
      nicknamePool: ["Épicure", "Platon"],
    });
    room = j1.room;
    const j2 = addOrReconnectPlayer(room, {
      nicknamePool: ["Épicure", "Platon"],
    });
    room = j2.room;
    expect(room.players).toHaveLength(2);
    expect(j1.pseudo).toBe("Alice");

    const renamed = renamePlayer(room, j2.playerId, "Bob", ["Épicure"]);
    expect(renamed?.pseudo).toBe("Bob");
    room = renamed!.room;

    room = await Effect.runPromise(launchRoom(room));
    expect(room.status).toBe("before-start");

    const started = await Effect.runPromise(startCurrentRun(room, 5_000));
    room = started.room;
    expect(room.status).toBe("running");

    const target = room.runs[0].place;
    const g1 = await Effect.runPromise(
      submitGuess({
        room,
        playerId: j1.playerId,
        lon: target.lon,
        lat: target.lat,
        nowMs: 6_000,
      }),
    );
    expect(g1.runDone).toBe(false);
    expect(g1.record.score).toBeGreaterThan(1500);
    room = g1.room;

    // Duplicate guess from same player is rejected
    const dupErr = await Effect.runPromise(
      Effect.flip(
        submitGuess({
          room,
          playerId: j1.playerId,
          lon: target.lon,
          lat: target.lat,
          nowMs: 6_500,
        }),
      ),
    );
    expect(dupErr._tag).toBe("InvalidGameActionError");

    // Removing the only remaining unanswered player triggers allAnsweredNow
    const left = removePlayer(room, j2.playerId);
    expect(left.allAnsweredNow).toBe(true);
    room = left.room;

    const end1 = finishCurrentRun(room);
    expect(end1.done).toBe(false);
    expect(end1.leaderboard[0].player).toBe(j1.playerId);
    room = end1.room;

    // Run 2
    const started2 = await Effect.runPromise(startCurrentRun(room, 12_000));
    room = started2.room;
    const end2 = finishCurrentRun(room);
    expect(end2.done).toBe(true);
    room = end2.room;

    const finished = terminateRoom(room);
    expect(finished.room.status).toBe("finished");
    expect(finished.full.places).toHaveLength(2);
    expect(getLeaderboard(finished.room)[0].score).toBe(g1.record.score);

    // Room expiration only triggers when empty and past TTL
    expect(isRoomExpired(finished.room, 1_000 + 7 * 3600 * 1000)).toBe(false);
    const emptyRoom = removePlayer(finished.room, j1.playerId).room;
    expect(isRoomExpired(emptyRoom, 1_000 + 7 * 3600 * 1000)).toBe(true);
  });
});
