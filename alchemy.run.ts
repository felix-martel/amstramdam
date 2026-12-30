import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import { Database } from "./server/cloudflare/database";
import AppWorker from "./server/cloudflare/worker";

const useCloudflareState = process.env.ALCHEMY_STATE === "cloudflare";

export default Alchemy.Stack(
  "amstramdam",
  {
    providers: Cloudflare.providers(),
    state: useCloudflareState ? Cloudflare.state() : Alchemy.localState(),
  },
  Effect.gen(function* () {
    const database = yield* Database;
    const worker = yield* AppWorker;

    return {
      url: worker.url,
      databaseId: database.databaseId,
    };
  }),
);
