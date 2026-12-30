import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import { buildGeometryPreview, exportEditedCsv } from "../domain/datasets";
import {
  type CompiledMap,
  type DatasetGroup,
  type EditorDatasetAsset,
  parseGameParams,
} from "../domain/protocol";
import { DatasetsBucket } from "./datasetsBucket";
import GameRoomDO from "./gameRoom";
import LobbyDO from "./lobby";
import {
  constantTimeEqual,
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
        "/dataset/*",
        "/commit/*",
        "/new",
        "/game/*",
        "/editor",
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

        const isDebug = String(env.DEBUG ?? "") === "1" || !isHttps;
        const editorAccessKey = String(env.EDITOR_ACCESS_KEY ?? "");
        const editorCommitKey = String(env.EDITOR_COMMIT_KEY ?? "");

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
          const full = url.searchParams.get("full") === "true";
          const key = full ? "manifest-full.json" : "manifest.json";
          const manifest = yield* fetchDatasetJson<unknown>(key);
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

        // ── Dataset editor routes ──
        if (method === "GET" && pathname === "/editor") {
          const canEdit =
            isDebug || constantTimeEqual(url.searchParams.get("auth"), editorAccessKey);
          if (!canEdit) {
            return secure(HttpServerResponse.redirect("/"));
          }
          const [html, fullManifest] = yield* Effect.all([
            fetchAssetHtml("/editor.html"),
            fetchDatasetJson<unknown>("manifest-full.json"),
          ]);
          if (!html) {
            return secure(HttpServerResponse.text("Frontend build missing", { status: 500 }));
          }
          const rendered = injectPageData(
            html,
            "editor-data",
            { datasets: fullManifest ?? [] },
            nonce,
          );
          return secure(HttpServerResponse.html(rendered));
        }

        if (method === "GET" && pathname.startsWith("/dataset/")) {
          const canEdit =
            isDebug || constantTimeEqual(url.searchParams.get("auth"), editorAccessKey);
          if (!canEdit) {
            return secure(HttpServerResponse.text("Editor access denied", { status: 403 }));
          }
          const mapId = decodeURIComponent(pathname.slice("/dataset/".length));
          const editorData = yield* fetchDatasetJson<EditorDatasetAsset>(`editor/${mapId}.json`);
          if (!editorData) {
            return secure(HttpServerResponse.text(`Unknown dataset: ${mapId}`, { status: 404 }));
          }
          return secure(HttpServerResponse.jsonUnsafe(editorData));
        }

        if (method === "POST" && pathname.startsWith("/commit/")) {
          const webReq = yield* HttpServerRequest.toWeb(request);
          let changes: Record<string, unknown>;
          try {
            changes = (yield* Effect.promise(() => webReq.json())) as Record<string, unknown>;
          } catch {
            return secure(
              HttpServerResponse.jsonUnsafe({ message: "Invalid JSON payload" }, { status: 400 }),
            );
          }
          const auth = typeof changes.auth === "string" ? changes.auth : null;
          const canCommit = isDebug || constantTimeEqual(auth, editorCommitKey);
          if (!canCommit) {
            return secure(
              HttpServerResponse.jsonUnsafe({ message: "Invalid access key" }, { status: 403 }),
            );
          }
          const mapId = decodeURIComponent(pathname.slice("/commit/".length));
          const editorData = yield* fetchDatasetJson<EditorDatasetAsset>(`editor/${mapId}.json`);
          if (!editorData) {
            return secure(HttpServerResponse.text(`Unknown dataset: ${mapId}`, { status: 404 }));
          }
          const csv = exportEditedCsv(editorData, {
            create: Array.isArray(changes.create)
              ? (changes.create as Array<Record<string, unknown>>)
              : undefined,
            update:
              changes.update && typeof changes.update === "object"
                ? (changes.update as Record<string, Record<string, unknown>>)
                : undefined,
          });
          if (changes.output === "download") {
            return secure(
              HttpServerResponse.text(csv, {
                headers: {
                  "Content-Type": "text/csv; charset=utf-8",
                  "Content-Disposition": `attachment; filename="${mapId}_edited.csv"`,
                },
              }),
            );
          }
          return secure(HttpServerResponse.jsonUnsafe({ message: "Export ready" }));
        }

        // ── Fall through to static assets ──
        const webReq = yield* HttpServerRequest.toWeb(request);
        const assetResponse = yield* Effect.promise(() => assets.fetch(webReq));
        return HttpServerResponse.fromWeb(assetResponse);
      }).pipe(Effect.orDie),
    };
  }).pipe(Effect.provide(Cloudflare.R2.ReadBucketBinding)),
) {}
