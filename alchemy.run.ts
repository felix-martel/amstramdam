import { resolve } from "node:path";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import { Database } from "./server/cloudflare/database";
import { DatasetsBucket } from "./server/cloudflare/datasetsBucket";
import { readLocalSyncManifest, SyncDatasets } from "./server/cloudflare/syncDatasets";
import AppWorker from "./server/cloudflare/worker";

const useCloudflareState = process.env.ALCHEMY_STATE === "cloudflare";
const datasetsBuildDir = resolve(import.meta.dirname, ".datasets-build");

export default Alchemy.Stack(
  "amstramdam",
  {
    providers: Cloudflare.providers(),
    state: useCloudflareState ? Cloudflare.state() : Alchemy.localState(),
  },
  Effect.gen(function* () {
    const database = yield* Database;
    const datasetsBucket = yield* DatasetsBucket;
    const manifest = readLocalSyncManifest(datasetsBuildDir);
    const sync = yield* SyncDatasets({
      digest: manifest.digest,
      buildDir: datasetsBuildDir,
    });
    const worker = yield* AppWorker;

    return {
      url: worker.url,
      databaseId: database.databaseId,
      datasetsBucket: datasetsBucket.bucketName,
      datasetsSync: sync,
    };
  }),
);
