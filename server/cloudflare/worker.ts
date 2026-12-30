import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import { buildGeometryPreview } from "../domain/datasets";
import {
  type CompiledMap,
  type DatasetGroup,
  parseGameParams,
} from "../domain/protocol";
import { DatasetsBucket } from "./datasetsBucket";
import GameRoomDO from "./gameRoom";
import LobbyDO from "./lobby";
import {
  generateCspNonce,
  injectPageData,
  withSecurityHeaders,
} from "./security";

interface AssetsFetcher {
  readonly fetch: (input: string | Request) => Promise<Response>;
}

const APP_VERSION = "4.0.0-cf";
const customDomain = process.env.AMSTRAMDAM_DOMAIN?.trim() || "";
const domainConfig = customDomain
  ? customDomain.startsWith("www.")
    ? customDomain
    : { name: customDomain, aliases: [`www.${customDomain}`] }
  : undefined;

export default class AppWorker extends Cloudflare.Worker<AppWorker>()(
  "AppWorker",
  {
    main: import.meta.url,
    ...(domainConfig ? { domain: domainConfig } : {}),
    ...(customDomain ? { env: { CANONICAL_DOMAIN: customDomain } } : {}),
    ...(process.env.PORT ? { dev: { port: Number(process.env.PORT) } } : {}),
    assets: {
      directory: "./dist",
      runWorkerFirst: [
        "/",
        "/health",
        "/games",
        "/datasets",
        "/borders/*",
        "/points/*",
        "/new",
        "/game/*",
        "/ws/*",
      ],
    },
  },
  Effect.gen(function* () {
    const env = yield* Cloudflare.WorkerEnvironment;
    const lobbyNs = yield* LobbyDO;
    const roomsNs = yield* GameRoomDO;
    const datasets = yield* Cloudflare.R2.ReadBucket(DatasetsBucket);

    return {
      fetch: Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const urlOpt = HttpServerRequest.toURL(request);
        const url = Option.getOrElse(urlOpt, () => new URL("http://localhost/"));

        // Redirect www.<domain> -> <domain> (301) preserving path and query
        const canonicalDomain = String(env.CANONICAL_DOMAIN ?? "");
        if (canonicalDomain && !canonicalDomain.startsWith("www.") && url.hostname === `www.${canonicalDomain}`) {
          const target = new URL(url.toString());
          target.hostname = canonicalDomain;
          return HttpServerResponse.redirect(target.toString(), { status: 301 });
        }

        const pathname = url.pathname;
        const method = request.method;
        const isHttps = url.protocol === "https:";
        const nonce = generateCspNonce();
        const assets = env.ASSETS as AssetsFetcher;

        const fetchAsset = (assetPath: string) =>
          Effect.promise(() => assets.fetch(new Request(`https://assets.local${assetPath}`)));

        const fetchDatasetJson = <T>(key: string) =>
          Effect.gen(function* () {
            const obj = yield* datasets.get(key).pipe(Effect.catch(() => Effect.succeed(null)));
            if (!obj) return null;
            return yield* obj.json<T>().pipe(Effect.catch(() => Effect.succeed(null)));
          });

        const fetchAssetHtml = (assetPath: string) =>
          Effect.gen(function* () {
            const res = yield* fetchAsset(assetPath);
            if (!res.ok) return null;
            return yield* Effect.promise(() => res.text());
          });

        const secure = (res: HttpServerResponse.HttpServerResponse) =>
          withSecurityHeaders(res, { nonce, isHttps });

        // ── Healthcheck ──
        if (method === "GET" && pathname === "/health") {
          return secure(
            HttpServerResponse.jsonUnsafe({
              status: "ok",
              version: String(env.APP_VERSION ?? APP_VERSION),
            }),
          );
        }

        // ── Cached GeoJSON borders from R2 ──
        if (method === "GET" && pathname.startsWith("/borders/")) {
          const fileName = decodeURIComponent(pathname.slice("/borders/".length));
          if (!fileName || fileName.includes("/") || fileName.includes("..")) {
            return secure(HttpServerResponse.text("Invalid border key", { status: 400 }));
          }
          const obj = yield* datasets
            .get(`borders/${fileName}`)
            .pipe(Effect.catch(() => Effect.succeed(null)));
          if (!obj) {
            return secure(HttpServerResponse.text("Border not found", { status: 404 }));
          }
          const body = yield* obj.text().pipe(Effect.catch(() => Effect.succeed("")));
          return secure(
            HttpServerResponse.text(body, {
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=86400, immutable",
              },
            }),
          );
        }

        // ── WebSocket upgrade to GameRoomDO ──
        if (method === "GET" && pathname.startsWith("/ws/game/")) {
          const roomName = decodeURIComponent(pathname.slice("/ws/game/".length));
          if (!roomName) {
            return HttpServerResponse.text("Missing game name", { status: 400 });
          }
          return yield* roomsNs.getByName(roomName).fetch(request);
        }

        // ── Lobby HTML ──
        if (method === "GET" && pathname === "/") {
          const [html, datasetsList, games] = yield* Effect.all([
            fetchAssetHtml("/index.html"),
            fetchDatasetJson<Array<DatasetGroup>>("manifest.json"),
            lobbyNs.getByName("global").listPublicGames(),
          ]);
          if (!html) {
            return secure(HttpServerResponse.text("Frontend build missing", { status: 500 }));
          }
          const rendered = injectPageData(
            html,
            "lobby-data",
            {
              datasets: datasetsList ?? [],
              games,
              appConfig: {
                is_staging: String(env.IS_STAGING ?? "") === "1",
                version: String(env.APP_VERSION ?? APP_VERSION),
              },
            },
            nonce,
          );
          return secure(HttpServerResponse.html(rendered));
        }

        // ── Public games list ──
        if (method === "GET" && pathname === "/games") {
          const games = yield* lobbyNs.getByName("global").listPublicGames();
          return secure(HttpServerResponse.jsonUnsafe(games));
        }

        // ── Datasets manifest ──
        if (method === "GET" && pathname === "/datasets") {
          const manifest = yield* fetchDatasetJson<unknown>("manifest.json");
          return secure(HttpServerResponse.jsonUnsafe(manifest ?? []));
        }

        // ── Dataset geometry preview ──
        if (method === "GET" && pathname.startsWith("/points/")) {
          const mapId = decodeURIComponent(pathname.slice("/points/".length));
          const compiled = yield* fetchDatasetJson<CompiledMap>(`maps/${mapId}.json`);
          if (!compiled) {
            return secure(HttpServerResponse.text(`Unknown dataset: ${mapId}`, { status: 404 }));
          }
          return secure(HttpServerResponse.jsonUnsafe(buildGeometryPreview(compiled)));
        }

        // ── Create new game ──
        if (method === "POST" && pathname === "/new") {
          const webReq = yield* HttpServerRequest.toWeb(request);
          const contentType = webReq.headers.get("content-type") ?? "";
          let rawParams: Record<string, unknown> = {};
          if (contentType.includes("application/json")) {
            rawParams = (yield* Effect.promise(() => webReq.json())) as Record<string, unknown>;
          } else {
            const form = yield* Effect.promise(() => webReq.formData());
            form.forEach((v, k) => {
              rawParams[k] = typeof v === "string" ? v : v.name;
            });
          }

          const params = parseGameParams(rawParams);
          const exists = yield* datasets
            .head(`maps/${params.datasetName}.json`)
            .pipe(Effect.catch(() => Effect.succeed(null)));
          if (!exists) {
            return secure(HttpServerResponse.redirect("/"));
          }

          const lobby = lobbyNs.getByName("global");
          const roomName = yield* lobby.allocateName({ isPublic: params.isPublic });
          const created = yield* roomsNs.getByName(roomName).initRoom({
            name: roomName,
            params,
            nowMs: Date.now(),
          });
          if (!created) {
            return secure(HttpServerResponse.redirect("/"));
          }

          return secure(HttpServerResponse.redirect(`/game/${encodeURIComponent(roomName)}`));
        }

        // ── Game HTML ──
        if (method === "GET" && pathname.startsWith("/game/")) {
          const roomName = decodeURIComponent(pathname.slice("/game/".length));
          if (!roomName) {
            return secure(HttpServerResponse.redirect("/"));
          }
          const pageParams = yield* roomsNs.getByName(roomName).getPageParams(!isHttps);
          if (!pageParams) {
            return secure(HttpServerResponse.redirect("/"));
          }
          const html = yield* fetchAssetHtml("/game.html");
          if (!html) {
            return secure(HttpServerResponse.text("Frontend build missing", { status: 500 }));
          }
          const rendered = injectPageData(html, "game-params", pageParams, nonce);
          return secure(HttpServerResponse.html(rendered));
        }

        // ── Fall through to static assets ──
        const webReq = yield* HttpServerRequest.toWeb(request);
        const assetResponse = yield* Effect.promise(() => assets.fetch(webReq));
        return HttpServerResponse.fromWeb(assetResponse);
      }).pipe(Effect.orDie),
    };
  }).pipe(Effect.provide(Cloudflare.R2.ReadBucketBinding)),
) {}
