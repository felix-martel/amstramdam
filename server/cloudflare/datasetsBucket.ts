import * as Cloudflare from "@alchemy.run/cloudflare";

export const DatasetsBucket = Cloudflare.R2.Bucket("DatasetsBucket", {
  locationHint: "weur",
});
