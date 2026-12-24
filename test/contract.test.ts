import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "../src/factory.js";
import { buildOpenapi } from "../src/openapi.js";
import { fsStorage } from "../src/storage.js";

const app = await createApp(fsStorage(path.join(import.meta.dirname, "fixtures/dist")));
const spec = buildOpenapi("test") as any;
const operations = Object.entries(spec.paths).map(([url, item]: [string, any]) => ({ url, op: item.get }));
const query = (op: any): string[] => op.parameters.filter((p: any) => p.in === "query").map((p: any) => p.name);

test("every operation declares each parameter once", async () => {
  for (const { url, op } of operations) {
    const keys = op.parameters.map((p: any) => `${p.in}:${p.name}`);
    assert.deepEqual(keys, [...new Set(keys)], url);
    assert.ok(query(op).includes("lang"), url);
  }
  assert.equal((await app.request("/api/archives?lang=fr")).status, 400);
});

test("every paged route documents page, limit and offset", async () => {
  for (const url of ["/api/scenes/{groupId}", "/api/changes", "/api/user/{blablaid}/nikke-builds"]) {
    const params = query(spec.paths[url].get);
    for (const name of ["page", "limit", "offset"]) assert.ok(params.includes(name), `${url} ${name}`);
  }
  const page: any = await (await app.request("/api/scenes/d_main_01_01?page=1&limit=1")).json();
  assert.equal(page.lines.length, 1);
});

test("error statuses the routes send are documented", async () => {
  // valid path ids in the fixture, so the error comes from the query or the id itself
  const requests: [string, string, number][] = [
    ["/api/nikkes", "?voiceLang=fr", 400],
    ["/api/scenes", "?maxChapter=x", 400],
    ["/api/scenes/{groupId}", "/api/scenes/d_main_01_01?around=99", 400],
    ["/api/events/{id}", "/api/events/a%20b", 400],
    ["/api/events/{id}/script", "/api/events/a%20b/script", 400],
    ["/api/snapshots/{id}", "/api/snapshots/1", 503],
    ["/api/nikkes/{id}/cv-history", "/api/nikkes/rapi/cv-history", 400],
    ["/api/nikkes/{id}/cv-history", "/api/nikkes/1/cv-history", 503],
    ["/api/voice-actors", "?voiceLang=fr", 400],
    ["/api/nikkes/{id}/appearances", "/api/nikkes/1/appearances?maxChapter=x", 400],
    ["/api/nikkes/{id}/spine.gif", "/api/nikkes/1/spine.gif?anim=a.b", 400],
    ["/api/stages", "?chapter=x", 400],
    ["/api/avatars", "?resourceId=x", 400],
    ["/api/favorites/{id}", "/api/favorites/x", 400],
    ["/api/cubes/{id}", "/api/cubes/x", 400],
    ["/api/archives/{id}", "/api/archives/x", 400],
    ["/api/tables/{file}", "/api/tables/x", 400],
  ];
  for (const { url, op } of operations) {
    if (!query(op).includes("limit") || op.tags.includes("catalog") || op.tags.includes("user") || url.includes("{")) continue;
    const required = op.parameters.filter((p: any) => p.in === "query" && p.required).map((p: any) => `&${p.name}=x`).join("");
    requests.push([url, `?limit=0${url === "/api/lines" ? "&q=x" : required}`, 400]);
  }
  for (const [url, suffix, status] of requests) {
    const request = suffix.startsWith("/") ? suffix : url + suffix;
    const actual = (await app.request(request)).status;
    // the fixture has no snapshot index, which answers before the paging check
    if (url === "/api/snapshots" || url === "/api/patches") assert.equal(actual, 503);
    else assert.equal(actual, status, request);
    assert.ok(spec.paths[url].get.responses[status], `${url} ${status}`);
  }
  for (const status of ["400", "404", "409", "502", "503"])
    for (const url of ["/api/user/{blablaid}/nikke", "/api/user/{blablaid}/nikke-builds", "/api/user/{blablaid}/nikke/{nameOrId}"])
      assert.ok(spec.paths[url].get.responses[status], `${url} ${status}`);
});

// lists properties a response carries that its schema never mentions, and type mismatches
const typeOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
function mismatches(schema: any, value: any, at = "$"): string[] {
  const variants = schema.oneOf ?? schema.anyOf;
  if (variants) {
    const results = variants.map((s: any) => mismatches(s, value, at));
    return results.sort((a: string[], b: string[]) => a.length - b.length)[0];
  }
  const type = typeOf(value);
  const allowed = schema.type === undefined ? [] : [schema.type].flat();
  if (allowed.length && !allowed.includes(type) && !(type === "integer" && allowed.includes("number"))) return [`${at}: ${type}`];
  if (type === "array") return value.flatMap((v: unknown, i: number) => mismatches(schema.items ?? {}, v, `${at}[${i}]`));
  if (type !== "object" || !schema.properties) return [];
  return [
    ...(schema.required ?? []).filter((k: string) => !(k in value)).map((k: string) => `${at}.${k}: missing`),
    ...Object.entries(value).flatMap(([k, v]) =>
      schema.properties[k] ? mismatches(schema.properties[k], v, `${at}.${k}`) : [`${at}.${k}: undocumented`]),
  ];
}
const schemaOf = (url: string) => spec.paths[url].get.responses["200"].content["application/json"].schema;

test("burst responses match their documented schema", async () => {
  for (const url of ["/api/nikkes/1/burst", "/api/nikkes/1/burst?lang=en", "/api/nikkes/anch/burst"]) {
    const body = await (await app.request(url)).json();
    assert.deepEqual(mismatches(schemaOf("/api/nikkes/{id}/burst"), body), [], url);
  }
  const [detail] = schemaOf("/api/nikkes/{id}/burst").oneOf;
  const { burstsById } = await import("../src/burst.js");
  for (const burst of burstsById.values()) assert.deepEqual(mismatches(detail.properties.burstCutscene, burst), [], burst.id);
});
