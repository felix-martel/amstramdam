import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import { DatasetsBucket } from "./datasetsBucket";

export interface DatasetSyncManifest {
  readonly digest: string;
  readonly files: Record<string, string>;
}

const SYNC_MANIFEST_KEY = "_sync-manifest.json";

export function readLocalSyncManifest(buildDir: string): DatasetSyncManifest {
  const manifestPath = resolve(buildDir, SYNC_MANIFEST_KEY);
  if (!existsSync(manifestPath)) {
    throw new Error(
      `Missing ${manifestPath}. Run "npm run build:datasets" before starting Alchemy.`,
    );
  }
  return JSON.parse(readFileSync(manifestPath, "utf-8")) as DatasetSyncManifest;
}

/**
 * Deploy-time Action syncing compiled datasets (.datasets-build/) into R2.
 * Uses per-file SHA hashes in _sync-manifest.json so only changed/missing keys
 * are uploaded. Works in both local `alchemy dev` and live Cloudflare deploys.
 */
export const SyncDatasets = Alchemy.Action(
  "SyncDatasets",
  Effect.gen(function* () {
    const r2 = yield* Cloudflare.R2.ReadWriteBucket(DatasetsBucket);

    return Effect.fn(function* (input: { readonly digest: string; readonly buildDir: string }) {
      const localManifest = readLocalSyncManifest(input.buildDir);

      const remoteObj = yield* r2.get(SYNC_MANIFEST_KEY).pipe(Effect.catch(() => Effect.succeed(null)));
      let remoteFiles: Record<string, string> = {};
      if (remoteObj) {
        const parsed = yield* remoteObj
          .json<DatasetSyncManifest>()
          .pipe(Effect.catch(() => Effect.succeed(null)));
        if (parsed && parsed.files && typeof parsed.files === "object") {
          remoteFiles = parsed.files;
        }
      }

      const toUpload: Array<string> = [];
      for (const [key, hash] of Object.entries(localManifest.files)) {
        if (remoteFiles[key] !== hash) {
          toUpload.push(key);
        }
      }

      const toDelete: Array<string> = [];
      for (const key of Object.keys(remoteFiles)) {
        if (!(key in localManifest.files)) {
          toDelete.push(key);
        }
      }

      yield* Effect.forEach(
        toUpload,
        (key) => {
          const content = readFileSync(resolve(input.buildDir, key), "utf-8");
          return r2.put(key, content, {
            httpMetadata: {
              contentType: "application/json; charset=utf-8",
              cacheControl: key.startsWith("borders/")
                ? "public, max-age=86400, immutable"
                : "public, max-age=300",
            },
          });
        },
        { concurrency: 8 },
      );

      if (toDelete.length > 0) {
        yield* r2.delete(toDelete).pipe(Effect.ignore);
      }

      if (toUpload.length > 0 || toDelete.length > 0 || !remoteObj) {
        yield* r2.put(SYNC_MANIFEST_KEY, JSON.stringify(localManifest), {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
        });
      }

      return {
        digest: localManifest.digest,
        uploaded: toUpload.length,
        deleted: toDelete.length,
        total: Object.keys(localManifest.files).length,
      };
    });
  }).pipe(Effect.provide(Cloudflare.R2.ReadWriteBucketLocal)),
);
