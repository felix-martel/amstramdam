import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import { GAME_NAMES } from "../domain/namePools";
import { generateRandomIdentifier, pickRandom } from "../domain/names";
import { type AvailableGame, DEFAULT_GAME_SETTINGS } from "../domain/protocol";

export interface LobbyRoomEntry {
  readonly name: string;
  readonly mapDisplayName: string;
  readonly players: number;
  readonly difficulty: number;
  readonly isPublic: boolean;
  readonly isPermanent: boolean;
  readonly createdAtMs: number;
}

const ROOMS_KEY = "rooms";
const DISAMBIG_KEY = "disambig";

export default class LobbyDO extends Cloudflare.DurableObject<LobbyDO>()(
  "LobbyDO",
  Effect.gen(function* () {
    const state = yield* Cloudflare.DurableObjectState;

    return Effect.sync(() => {
      const readRooms = Effect.fnUntraced(function* () {
        const stored = yield* state.storage.get<Record<string, LobbyRoomEntry>>(ROOMS_KEY);
        return stored ?? {};
      });

      const writeRooms = Effect.fnUntraced(function* (rooms: Record<string, LobbyRoomEntry>) {
        yield* state.storage.put(ROOMS_KEY, rooms);
      });

      const readDisambig = Effect.fnUntraced(function* () {
        const stored = yield* state.storage.get<Record<string, number>>(DISAMBIG_KEY);
        return stored ?? {};
      });

      const purgeExpired = (rooms: Record<string, LobbyRoomEntry>, nowMs: number) => {
        const ttlMs = DEFAULT_GAME_SETTINGS.gameExpirationHours * 3600 * 1000;
        const next: Record<string, LobbyRoomEntry> = {};
        let changed = false;
        for (const [name, entry] of Object.entries(rooms)) {
          const expired =
            !entry.isPermanent && entry.players === 0 && entry.createdAtMs + ttlMs < nowMs;
          if (expired) {
            changed = true;
          } else {
            next[name] = entry;
          }
        }
        return { rooms: next, changed };
      };

      return {
        allocateName: Effect.fn("LobbyDO.allocateName")(function* (input: {
          readonly isPublic: boolean;
          readonly forceName?: string;
        }) {
          const nowMs = Date.now();
          const { rooms, changed } = purgeExpired(yield* readRooms(), nowMs);
          if (changed) {
            yield* writeRooms(rooms);
          }
          const disambig = { ...(yield* readDisambig()) };

          let candidate: string;
          if (input.forceName) {
            candidate = input.forceName;
            while (candidate in rooms) {
              disambig[input.forceName] = (disambig[input.forceName] ?? 0) + 1;
              candidate = `${input.forceName}_${disambig[input.forceName]}`;
            }
          } else if (!input.isPublic) {
            candidate = generateRandomIdentifier(12);
            while (candidate in rooms) {
              candidate = generateRandomIdentifier(12);
            }
          } else {
            const available = GAME_NAMES.filter((name) => !(name in rooms));
            if (available.length > 0) {
              candidate = pickRandom(available);
            } else {
              const base = pickRandom(GAME_NAMES);
              disambig[base] = (disambig[base] ?? 0) + 1;
              candidate = `${base}_${disambig[base]}`;
            }
          }

          yield* state.storage.put(DISAMBIG_KEY, disambig);
          return candidate;
        }),

        upsertRoom: Effect.fn("LobbyDO.upsertRoom")(function* (entry: LobbyRoomEntry) {
          const rooms = { ...(yield* readRooms()) };
          rooms[entry.name] = entry;
          yield* writeRooms(rooms);
        }),

        removeRoom: Effect.fn("LobbyDO.removeRoom")(function* (name: string) {
          const rooms = { ...(yield* readRooms()) };
          if (name in rooms) {
            delete rooms[name];
            yield* writeRooms(rooms);
          }
        }),

        listPublicGames: Effect.fn("LobbyDO.listPublicGames")(function* () {
          const nowMs = Date.now();
          const { rooms, changed } = purgeExpired(yield* readRooms(), nowMs);
          if (changed) {
            yield* writeRooms(rooms);
          }
          const result: Array<AvailableGame> = [];
          for (const entry of Object.values(rooms)) {
            if (entry.isPublic && (entry.players > 0 || entry.isPermanent)) {
              result.push({
                name: entry.name,
                map: entry.mapDisplayName,
                players: entry.players,
                difficulty: entry.difficulty,
              });
            }
          }
          return result;
        }),
      };
    });
  }),
) {}
