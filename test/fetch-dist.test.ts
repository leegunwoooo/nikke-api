import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// the script fetches on import, so run it for real against a local server
const preload = `
import http from "node:http";
import https from "node:https";
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const server = http.createServer((_, res) => {
  res.writeHead(200, { "content-length": "1000" });
  res.write("partial");
  setTimeout(() => res.destroy(), 20);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
server.unref();
https.get = (_, cb) => http.get("http://127.0.0.1:" + server.address().port, cb);
cp.execSync = (cmd) => console.log("fallback:", cmd);
syncBuiltinESMExports();
`;

test("fetch-dist falls back to a full build when the download is cut off", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "fetch-dist-"));
  try {
    const file = path.join(dir, "preload.mjs");
    writeFileSync(file, preload);
    const script = path.join(import.meta.dirname, "../scripts/fetch-dist.mjs");
    const run = spawnSync(process.execPath, ["--import", pathToFileURL(file).href, script], { cwd: dir, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /fallback: npm run sync && npm run build/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
