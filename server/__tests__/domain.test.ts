import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { buildGeometryPreview, samplePlaces } from "../domain/datasets";
import {
  addOrReconnectPlayer,
  createRoomState,
  finishCurrentRun,
  getLeaderboard,
  isRoomExpired,
  launchRoom,
  removePlayer,
  renamePlayer,
  resultsDurationSeconds,
  startCurrentRun,
  submitGuess,
  terminateRoom,
} from "../domain/game";
import {
  computeVisualCenter,
  distanceToGeometryKm,
  geodesicDistanceKm,
  normalizeCoordinates,
  type TargetGeometry,
} from "../domain/geo";
import { cleanNickname, isValidNickname } from "../domain/names";
import {
  type CompiledLevel,
  type CompiledMap,
  type CompiledPlace,
  parseGameParams,
} from "../domain/protocol";
import { distScore, scoreGuess } from "../domain/scoring";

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

  it("computes point-in-polygon with holes, multipolygon islands, line distances, and concave visual centers", () => {
    // 2x2 deg square around (2, 46) with a 0.4x0.4 deg hole in the middle
    const donut: TargetGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [1, 45],
          [3, 45],
          [3, 47],
          [1, 47],
          [1, 45],
        ],
        [
          [1.8, 45.8],
          [2.2, 45.8],
          [2.2, 46.2],
          [1.8, 46.2],
          [1.8, 45.8],
        ],
      ],
    };
    const inRing = distanceToGeometryKm({ lon: 1.4, lat: 46.0 }, donut);
    expect(inRing.inside).toBe(true);
    expect(inRing.distKm).toBe(0);

    // Point inside the hole is outside the polygon
    const inHole = distanceToGeometryKm({ lon: 2.0, lat: 46.0 }, donut);
    expect(inHole.inside).toBe(false);
    expect(inHole.distKm).toBeGreaterThan(10);
    expect(inHole.distKm).toBeLessThan(25);

    // Outside to the east of x=3 at lat=46 (1 deg lon at 46N ≈ 77.5 km)
    const outsideEast = distanceToGeometryKm({ lon: 4.0, lat: 46.0 }, donut);
    expect(outsideEast.inside).toBe(false);
    expect(outsideEast.distKm).toBeGreaterThan(74);
    expect(outsideEast.distKm).toBeLessThan(81);
    expect(outsideEast.closest.lon).toBeCloseTo(3.0, 2);

    // C-shaped concave polygon: visual center must lie strictly inside, not in the bay
    const cShape: TargetGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [0, 45],
          [3, 45],
          [3, 45.8],
          [0.8, 45.8],
          [0.8, 47.2],
          [3, 47.2],
          [3, 48],
          [0, 48],
          [0, 45],
        ],
      ],
    };
    const center = computeVisualCenter(cShape);
    expect(distanceToGeometryKm(center, cShape).inside).toBe(true);

    // River line from (0, 47) to (4, 47): point at (2, 48) is ~111 km north
    const river: TargetGeometry = {
      type: "LineString",
      coordinates: [
        [0, 47],
        [4, 47],
      ],
    };
    const riverRes = distanceToGeometryKm({ lon: 2, lat: 48 }, river);
    expect(riverRes.inside).toBe(false);
    expect(riverRes.distKm).toBeGreaterThan(109);
    expect(riverRes.distKm).toBeLessThan(113);
    expect(riverRes.closest.lon).toBeCloseTo(2, 2);
    expect(riverRes.closest.lat).toBeCloseTo(47, 2);
  });
});

describe("protocol params & nicknames", () => {
  it("clamps difficulty, parses boolean flags, and ignores round settings from the client", () => {
    const params = parseGameParams({
      map: "france",
      difficulty: "99",
      public: "true",
      runs: "200",
      duration: "1",
      wait_time: "0",
    });
    expect(params.datasetName).toBe("france");
    expect(params.level).toBe(10);
    expect(params.isPublic).toBe(true);
    expect(params.nRuns).toBe(10);
    expect(params.runDuration).toBe(10);
  });

  it("cleans and truncates nicknames safely", () => {
    expect(isValidNickname("   ")).toBe(false);
    expect(isValidNickname("  Ada   Lovelace ")).toBe(true);
    expect(cleanNickname("  Ada   Lovelace ")).toBe("Ada Lovelace");
    expect(cleanNickname("a".repeat(30))).toBe(`${"a".repeat(20)}...`);
  });
});

describe("datasets", () => {
  it("samples distinct places without replacement and stratifies mixed geometry quotas", () => {
    const map = makeTestMap();
    const sampled = samplePlaces(map.levels[0], 10);
    expect(sampled).toHaveLength(4);
    expect(new Set(sampled.map((p) => p.place)).size).toBe(4);

    const sq: TargetGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [0, 45],
          [1, 45],
          [1, 46],
          [0, 46],
          [0, 45],
        ],
      ],
    };
    const ln: TargetGeometry = {
      type: "LineString",
      coordinates: [
        [0, 47],
        [2, 47],
      ],
    };
    const mixedLevel: CompiledLevel = {
      ...map.levels[0],
      weights: { "0": 1 },
      minGroup: 0,
      maxGroup: 0,
      geometryQuotas: { point: 4, polygon: 3, line: 3 },
      places: [
        ...Array.from({ length: 8 }, (_, i) => ({
          place: `City ${i}`,
          hint: "",
          lon: 2 + i * 0.1,
          lat: 48,
          group: 0,
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          place: `Dept ${i}`,
          hint: "",
          lon: 0.5,
          lat: 45.5,
          group: 0,
          geometry: sq,
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          place: `River ${i}`,
          hint: "",
          lon: 1,
          lat: 47,
          group: 0,
          geometry: ln,
        })),
      ],
    };
    const mixedDraw = samplePlaces(mixedLevel, 10);
    expect(mixedDraw).toHaveLength(10);
    expect(mixedDraw.filter((p) => !p.geometry)).toHaveLength(4);
    expect(mixedDraw.filter((p) => p.geometry?.type === "Polygon")).toHaveLength(3);
    expect(mixedDraw.filter((p) => p.geometry?.type === "LineString")).toHaveLength(3);
  });

  it("builds geometry preview with [lat, lon] coordinates", () => {
    const preview = buildGeometryPreview(makeTestMap(), 2);
    expect(preview.dataset).toBe("Test France");
    expect(preview.points).toHaveLength(2);
    expect(preview.points[0].coords).toHaveLength(2);
  });
});

describe("scoring & game state machine", () => {
  it("awards full distance score inside polygons, breaks ties by time, and drops steeply outside", async () => {
    const poly: TargetGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [1, 45],
          [3, 45],
          [3, 47],
          [1, 47],
          [1, 45],
        ],
      ],
    };
    const target = { place: "Zone", hint: "", lon: 2, lat: 46, geometry: poly };
    const options = { scoreMultiplier: 1000, distParam: 172, timeParam: 5, nonLinear: true };

    const fastInside = await Effect.runPromise(
      scoreGuess({
        player: "p1",
        guessLon: 1.5,
        guessLat: 45.5,
        target,
        elapsedSeconds: 1.0,
        options,
      }),
    );
    const slowInside = await Effect.runPromise(
      scoreGuess({
        player: "p2",
        guessLon: 2.0,
        guessLat: 46.0,
        target,
        elapsedSeconds: 2.5,
        options,
      }),
    );
    expect(fastInside.inside).toBe(true);
    expect(fastInside.dist).toBe(0);
    expect(fastInside.sd).toBeCloseTo(1200, 4);
    expect(slowInside.sd).toBeCloseTo(1200, 4);
    expect(fastInside.score).toBeGreaterThan(slowInside.score);

    // Continuous at border (d -> 0+) and steep drop right outside
    expect(distScore(0.0001, 172, 1000, true, "polygon")).toBeGreaterThan(1195);
    const at5kmPoly = distScore(5, 172, 1000, true, "polygon");
    const at5kmPoint = distScore(5, 172, 1000, true, "point");
    expect(at5kmPoly).toBeLessThan(at5kmPoint - 50);
    expect(distScore(172, 172, 1000, true, "polygon")).toBe(0);

    // River scoring: tighter decay radius than points and tiny click tolerance
    expect(distScore(1, 172, 1000, true, "line")).toBeCloseTo(1200, 4);
    expect(distScore(140, 172, 1000, true, "line")).toBe(0);
  });

  it("keeps results on screen longer when more players share them", () => {
    expect([1, 2, 3, 4, 12].map(resultsDurationSeconds)).toEqual([2.5, 4, 4, 7, 7]);
  });

  it("sends the English name of a place next to the French one, only when they differ", async () => {
    const map = makeTestMap();
    const playOnly = async (place: CompiledPlace) => {
      const level = { ...map.levels[0], places: [place] };
      const created = createRoomState({
        name: "Tyras",
        params: { ...parseGameParams({}), nRuns: 1 },
        map: { ...map, levels: [level] },
        nowMs: 0,
      });
      const { room, hint } = await Effect.runPromise(startCurrentRun(created, 0));
      const finished = finishCurrentRun(room);
      return { hint, answer: finished.answer, summary: terminateRoom(finished.room).full.places[0] };
    };
    const at = { lon: 0, lat: 51, group: 0 };

    const london = await playOnly({
      ...at,
      place: "Londres",
      placeEn: "London",
      hint: "Royaume-Uni",
      hintEn: "United Kingdom",
    });
    expect(london.hint).toEqual({
      hint: "Londres (Royaume-Uni)",
      hint_en: "London (United Kingdom)",
    });
    expect(london.answer).toMatchObject({ name: "Londres", name_en: "London" });
    expect(london.summary).toMatchObject({ location: "Londres", location_en: "London" });

    // Either half can be the same in both languages
    const oslo = await playOnly({ ...at, place: "Oslo", hint: "Norvège", hintEn: "Norway" });
    expect(oslo.hint).toEqual({ hint: "Oslo (Norvège)", hint_en: "Oslo (Norway)" });
    expect(oslo.answer).not.toHaveProperty("name_en");

    const paris = await playOnly({ ...at, place: "Paris", hint: "France" });
    expect(paris.hint).toEqual({ hint: "Paris (France)" });
  });

  it("runs a complete multi-player game lifecycle and guards duplicate guesses", async () => {
    const smallMap = makeTestMap(12);
    let room = createRoomState({
      name: "Tyras",
      params: { ...parseGameParams({ map: "test_fr", public: true }), nRuns: 2 },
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
