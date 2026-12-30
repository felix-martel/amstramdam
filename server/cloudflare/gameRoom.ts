import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  addOrReconnectPlayer,
  createRoomState,
  finishCurrentRun,
  type GameRoomState,
  getClientPageParams,
  getPlayerScore,
  getLeaderboard,
  isRoomExpired,
  launchRoom,
  removePlayer,
  renamePlayer,
  type RoomAlarmSchedule,
  startCurrentRun,
  submitGuess,
  terminateRoom,
} from "../domain/game";
import { PLAYER_NAMES } from "../domain/namePools";
import {
  type ClientGamePageParams,
  ClientMessageSchema,
  type CompiledMap,
  type GameCreateParams,
  type GuessRecord,
  LAUNCH_COUNTDOWN_SECONDS,
  MAX_CHAT_MESSAGE_LENGTH,
  parseGameParams,
  type ServerMessage,
} from "../domain/protocol";
import { Database } from "./database";
import LobbyDO from "./lobby";

const ROOM_KEY = "room";
const MAP_KEY = "map";

interface SocketAttachment {
  readonly playerId: string | null;
}

const decodeClientMessage = Schema.decodeUnknownOption(ClientMessageSchema);

function encodeServerMessage(msg: ServerMessage): string {
  return JSON.stringify(msg);
}

export default class GameRoomDO extends Cloudflare.DurableObject<GameRoomDO>()(
  "GameRoomDO",
  Effect.gen(function* () {
    const state = yield* Cloudflare.DurableObjectState;
    const env = yield* Cloudflare.WorkerEnvironment;
    const lobbyNs = yield* LobbyDO;
    const selfNs = yield* Cloudflare.DurableObjectScope;
    const db = yield* Cloudflare.D1.QueryDatabase(Database);

    return Effect.sync(() => {
      const lobby = lobbyNs.getByName("global");

      const loadRoom = Effect.fnUntraced(function* () {
        return yield* state.storage.get<GameRoomState>(ROOM_KEY);
      });

      const saveRoom = Effect.fnUntraced(function* (room: GameRoomState) {
        yield* state.storage.put(ROOM_KEY, room);
      });

      const scheduleAlarm = Effect.fnUntraced(function* (
        room: GameRoomState,
        schedule: RoomAlarmSchedule | null,
      ) {
        const nextRoom: GameRoomState = { ...room, pendingAlarm: schedule };
        yield* saveRoom(nextRoom);
        if (schedule === null) {
          yield* state.storage.deleteAlarm();
        } else {
          yield* state.storage.setAlarm(schedule.atMs);
        }
        return nextRoom;
      });

      const syncLobby = Effect.fnUntraced(function* (room: GameRoomState) {
        yield* lobby
          .upsertRoom({
            name: room.name,
            mapDisplayName: room.mapDisplayName,
            players: room.players.length,
            difficulty: room.params.level,
            isPublic: room.params.isPublic,
            isPermanent: room.params.isPermanent,
            createdAtMs: room.createdAtMs,
          })
          .pipe(Effect.ignore);
      });

      const broadcast = Effect.fnUntraced(function* (msg: ServerMessage) {
        const payload = encodeServerMessage(msg);
        const sockets = yield* state.getWebSockets();
        for (const ws of sockets) {
          yield* ws.send(payload).pipe(Effect.ignore);
        }
      });

      const sendTo = Effect.fnUntraced(function* (
        socket: Cloudflare.WebSocket,
        msg: ServerMessage,
      ) {
        yield* socket.send(encodeServerMessage(msg)).pipe(Effect.ignore);
      });

      const persistGuessesToD1 = Effect.fnUntraced(function* (
        room: GameRoomState,
        records: ReadonlyArray<GuessRecord>,
      ) {
        if (records.length === 0) return;
        const createdAt = Date.now();
        const stmts = records.map((rec) =>
          db
            .prepare(
              `INSERT INTO guesses
                (dataset_id, level, place_name, guess_lon, guess_lat, dist_km, delay_ms, score, precision_mode, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              room.params.datasetName,
              room.params.level,
              rec.answer.name,
              rec.guess.lon,
              rec.guess.lat,
              rec.dist,
              Math.round(rec.delta * 1000),
              rec.score,
              room.params.precisionMode ? 1 : 0,
              createdAt,
            ),
        );
        yield* db.batch(stmts);
      });

      const endCurrentRun = Effect.fn("GameRoomDO.endCurrentRun")(function* (expectedRunId: number) {
        const room = yield* loadRoom();
        if (!room || room.currRunId !== expectedRunId || room.done || room.status !== "running") {
          return;
        }

        const finished = finishCurrentRun(room);
        yield* broadcast({
          type: "status-update",
          payload: {
            status: finished.room.status,
            payload: {
              results: finished.records,
              answer: finished.answer,
              leaderboard: finished.leaderboard,
              done: finished.done,
            },
          },
        });

        // Persist anonymized guesses for future ghost clouds asynchronously
        yield* state.waitUntil(persistGuessesToD1(room, finished.records).pipe(Effect.ignore));

        const atMs = Date.now() + finished.room.params.waitDuration * 1000;
        if (finished.done) {
          yield* scheduleAlarm(finished.room, {
            kind: "terminate",
            runId: finished.room.currRunId,
            atMs,
          });
        } else {
          yield* scheduleAlarm(finished.room, {
            kind: "launch-run",
            runId: finished.room.currRunId,
            atMs,
          });
        }
      });

      const launchNextRun = Effect.fn("GameRoomDO.launchNextRun")(function* (expectedRunId: number) {
        const room = yield* loadRoom();
        if (!room || room.currRunId !== expectedRunId || room.done) {
          return;
        }

        const started = yield* startCurrentRun(room, Date.now()).pipe(
          Effect.catch(() => Effect.succeed(null)),
        );
        if (!started) return;

        yield* broadcast({
          type: "status-update",
          payload: {
            status: started.room.status,
            payload: {
              hint: started.hint,
              current: started.room.currRunId,
              total: started.room.runs.length,
            },
          },
        });

        yield* scheduleAlarm(started.room, {
          kind: "end-run",
          runId: started.room.currRunId,
          atMs: Date.now() + started.room.params.runDuration * 1000,
        });
      });

      const terminateAndRelaunch = Effect.fn("GameRoomDO.terminateAndRelaunch")(function* () {
        const room = yield* loadRoom();
        if (!room || !room.done) return;

        const ended = terminateRoom(room);
        yield* broadcast({
          type: "status-update",
          payload: {
            status: ended.room.status,
            payload: {
              leaderboard: ended.leaderboard,
              full: ended.full,
            },
          },
        });

        const compiledMap = yield* state.storage.get<CompiledMap>(MAP_KEY);
        if (!compiledMap) {
          yield* scheduleAlarm(ended.room, null);
          return;
        }

        const cloned = createRoomState({
          name: room.name,
          params: room.params,
          map: compiledMap,
          nowMs: Date.now(),
          settings: room.settings,
          players: room.players,
          nicknames: room.nicknames,
        });
        yield* scheduleAlarm(cloned, null);
        yield* syncLobby(cloned);
      });

      const destroyEmptyRoom = Effect.fn("GameRoomDO.destroyEmptyRoom")(function* (name: string) {
        yield* state.storage.deleteAlarm();
        yield* state.storage.delete(ROOM_KEY);
        yield* state.storage.delete(MAP_KEY);
        yield* lobby.removeRoom(name).pipe(Effect.ignore);
      });

      const handleDisconnect = Effect.fn("GameRoomDO.handleDisconnect")(function* (
        socket: Cloudflare.WebSocket,
      ) {
        const attachment = socket.deserializeAttachment<SocketAttachment>();
        const playerId = attachment?.playerId;
        socket.serializeAttachment({ playerId: null });
        if (!playerId) return;

        const room = yield* loadRoom();
        if (!room) return;

        const { room: nextRoom, removed, allAnsweredNow } = removePlayer(room, playerId);
        if (!removed) return;

        yield* broadcast({
          type: "player-left",
          payload: { player: playerId },
        });

        if (nextRoom.players.length === 0 && !nextRoom.params.isPermanent) {
          yield* destroyEmptyRoom(nextRoom.name);
          return;
        }

        yield* saveRoom(nextRoom);
        yield* syncLobby(nextRoom);

        if (allAnsweredNow) {
          yield* endCurrentRun(nextRoom.currRunId);
        }
      });

      const fetchCompiledMapFromAssets = Effect.fnUntraced(function* (mapId: string) {
        const assets = env.ASSETS as
          | { fetch: (input: string | Request) => Promise<Response> }
          | undefined;
        if (!assets) return null;
        const response = yield* Effect.promise(() =>
          assets.fetch(new Request(`https://assets.local/datasets/maps/${encodeURIComponent(mapId)}.json`)),
        );
        if (!response.ok) return null;
        return yield* Effect.promise(() => response.json() as Promise<CompiledMap>);
      });

      return {
        initRoom: Effect.fn("GameRoomDO.initRoom")(function* (input: {
          readonly name: string;
          readonly params: GameCreateParams;
          readonly map: CompiledMap;
          readonly nowMs: number;
        }) {
          const room = createRoomState({
            name: input.name,
            params: input.params,
            map: input.map,
            nowMs: input.nowMs,
          });
          yield* state.storage.put(MAP_KEY, input.map);
          const ttlMs = room.settings.gameExpirationHours * 3600 * 1000;
          yield* scheduleAlarm(room, {
            kind: "expire",
            runId: 0,
            atMs: input.nowMs + ttlMs,
          });
          yield* syncLobby(room);
          return { name: room.name };
        }),

        getPageParams: Effect.fn("GameRoomDO.getPageParams")(function* (sslDisabled: boolean) {
          const room = yield* loadRoom();
          if (!room) return null as ClientGamePageParams | null;
          if (isRoomExpired(room, Date.now())) {
            yield* destroyEmptyRoom(room.name);
            return null as ClientGamePageParams | null;
          }
          return getClientPageParams(room, sslDisabled);
        }),

        fetch: Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          if (request.method === "POST") {
            const webReq = yield* HttpServerRequest.toWeb(request);
            const input = (yield* Effect.promise(() => webReq.json())) as {
              readonly name: string;
              readonly params: GameCreateParams;
              readonly map: CompiledMap;
              readonly nowMs: number;
            };
            const room = createRoomState({
              name: input.name,
              params: input.params,
              map: input.map,
              nowMs: input.nowMs,
            });
            yield* state.storage.put(MAP_KEY, input.map);
            const ttlMs = room.settings.gameExpirationHours * 3600 * 1000;
            yield* scheduleAlarm(room, {
              kind: "expire",
              runId: 0,
              atMs: input.nowMs + ttlMs,
            });
            yield* syncLobby(room);
            return HttpServerResponse.jsonUnsafe({ name: room.name });
          }

          const [response, socket] = yield* Cloudflare.upgrade();
          socket.serializeAttachment<SocketAttachment>({ playerId: null });
          return response;
        }).pipe(
          Effect.catch(() =>
            Effect.succeed(HttpServerResponse.text("WebSocket upgrade required", { status: 426 })),
          ),
        ),

        webSocketMessage: Effect.fn("GameRoomDO.webSocketMessage")(
          function* (socket: Cloudflare.WebSocket, rawMessage: string | ArrayBuffer) {
            const text =
              typeof rawMessage === "string"
                ? rawMessage
                : new TextDecoder().decode(rawMessage);
            let parsed: unknown;
            try {
              parsed = JSON.parse(text);
            } catch {
              return;
            }

            const decoded = decodeClientMessage(parsed);
            if (Option.isNone(decoded)) return;
            const msg = decoded.value;

            const room = yield* loadRoom();
            if (!room) {
              yield* sendTo(socket, { type: "redirect", payload: { url: "/" } });
              return;
            }

            const attachment = socket.deserializeAttachment<SocketAttachment>();
            const currentPlayerId = attachment?.playerId ?? null;

            switch (msg.type) {
              case "connection": {
                const joined = addOrReconnectPlayer(room, {
                  existingPlayerId: currentPlayerId ?? msg.payload?.player,
                  requestedPseudo: msg.payload?.pseudo,
                  nicknamePool: PLAYER_NAMES,
                });
                socket.serializeAttachment<SocketAttachment>({ playerId: joined.playerId });
                yield* saveRoom(joined.room);
                yield* syncLobby(joined.room);

                yield* sendTo(socket, {
                  type: "init",
                  payload: {
                    player: joined.playerId,
                    launched: joined.room.launched,
                    pseudo: joined.pseudo,
                    game: joined.room.params.datasetName,
                    current: joined.room.currRunId,
                    runs: joined.room.runs.length,
                    diff: joined.room.params.level,
                    game_name: joined.room.mapDisplayName,
                    leaderboard: getLeaderboard(joined.room),
                    pseudos: joined.room.nicknames,
                  },
                });

                yield* broadcast({
                  type: "new-player",
                  payload: {
                    player: joined.playerId,
                    pseudo: joined.pseudo,
                    score: getPlayerScore(joined.room, joined.playerId),
                  },
                });
                return;
              }

              case "launch": {
                if (!currentPlayerId || room.launched) return;
                const launched = yield* launchRoom(room).pipe(
                  Effect.catch(() => Effect.succeed(null)),
                );
                if (!launched) return;

                yield* broadcast({
                  type: "status-update",
                  payload: {
                    status: launched.status,
                    payload: {
                      game: launched.params.datasetName,
                      runs: launched.runs.length,
                      diff: launched.params.level,
                      by: currentPlayerId,
                      small_scale: launched.smallScale,
                    },
                  },
                });

                yield* scheduleAlarm(launched, {
                  kind: "launch-run",
                  runId: launched.currRunId,
                  atMs: Date.now() + LAUNCH_COUNTDOWN_SECONDS * 1000,
                });
                return;
              }

              case "guess": {
                if (!currentPlayerId) return;
                const guessed = yield* submitGuess({
                  room,
                  playerId: currentPlayerId,
                  lon: msg.payload.lon,
                  lat: msg.payload.lat,
                  nowMs: Date.now(),
                }).pipe(Effect.catch(() => Effect.succeed(null)));
                if (!guessed) return;

                yield* saveRoom(guessed.room);
                yield* broadcast({
                  type: "new-guess",
                  payload: {
                    player: currentPlayerId,
                    dist: guessed.record.dist,
                    delta: guessed.record.delta,
                    score: guessed.record.score,
                  },
                });
                yield* sendTo(socket, {
                  type: "score",
                  payload: {
                    ...guessed.record,
                    total_score: guessed.totalScore,
                  },
                });

                if (guessed.runDone) {
                  yield* endCurrentRun(guessed.room.currRunId);
                }
                return;
              }

              case "chat:send": {
                if (!currentPlayerId) return;
                const cleaned = msg.payload.trim().slice(0, MAX_CHAT_MESSAGE_LENGTH);
                if (!cleaned) return;
                yield* broadcast({
                  type: "chat:new",
                  payload: { author: currentPlayerId, message: cleaned },
                });
                return;
              }

              case "name-change": {
                if (!currentPlayerId) return;
                const renamed = renamePlayer(room, currentPlayerId, msg.payload.name, PLAYER_NAMES);
                if (!renamed) return;
                yield* saveRoom(renamed.room);
                yield* broadcast({
                  type: "new-name",
                  payload: { player: currentPlayerId, pseudo: renamed.pseudo },
                });
                return;
              }

              case "request-game-change": {
                if (!currentPlayerId) return;
                const params = parseGameParams(msg.payload);
                const nextMap = yield* fetchCompiledMapFromAssets(params.datasetName);
                if (!nextMap) return;

                const newName = yield* lobby.allocateName({ isPublic: params.isPublic });
                const initReq = HttpServerRequest.fromWeb(
                  new Request("https://room.local/init", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      name: newName,
                      params,
                      map: nextMap,
                      nowMs: Date.now(),
                    }),
                  }),
                );
                yield* selfNs.getByName(newName).fetch(initReq).pipe(Effect.ignore);

                yield* broadcast({
                  type: "game-change",
                  payload: {
                    name: newName,
                    url: `/game/${encodeURIComponent(newName)}`,
                    map_name: params.datasetName,
                    player: currentPlayerId,
                  },
                });
                return;
              }
            }
          },
        ),

        webSocketClose: Effect.fn("GameRoomDO.webSocketClose")(
          function* (socket: Cloudflare.WebSocket, code: number, reason: string) {
            yield* handleDisconnect(socket);
            yield* socket.close(code, reason).pipe(Effect.ignore);
          },
        ),

        webSocketError: Effect.fn("GameRoomDO.webSocketError")(
          function* (socket: Cloudflare.WebSocket) {
            yield* handleDisconnect(socket);
          },
        ),

        alarm: Effect.fn("GameRoomDO.alarm")(function* () {
          const room = yield* loadRoom();
          if (!room || !room.pendingAlarm) return;
          const pending = room.pendingAlarm;

          switch (pending.kind) {
            case "launch-run":
              yield* launchNextRun(pending.runId);
              return;
            case "end-run":
              yield* endCurrentRun(pending.runId);
              return;
            case "terminate":
              yield* terminateAndRelaunch();
              return;
            case "expire":
              if (isRoomExpired(room, Date.now())) {
                yield* destroyEmptyRoom(room.name);
              }
              return;
          }
        }),
      };
    });
  }).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseBinding)),
) {}
