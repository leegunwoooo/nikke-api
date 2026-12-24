import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("workflows that deploy to production never run twice at once", () => {
  for (const name of ["refresh-data", "worker-deploy"]) {
    const yml = readFileSync(path.join(import.meta.dirname, `../.github/workflows/${name}.yml`), "utf8");
    // cancelling mid-run could stop between the Pages deploy and the release upload
    assert.match(yml, new RegExp(`^concurrency:\\r?\\n  group: ${name}\\r?\\n  cancel-in-progress: false$`, "m"), name);
  }
});
