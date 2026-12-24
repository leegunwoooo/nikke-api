import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFamilies } from "../src/family.js";
import type { Nikke } from "../src/types.js";

const nikke = (id: number, ko: string, en: string) => ({ id, name: { ko, en } }) as unknown as Nikke;

test("a different character with the same name stays out of the family", () => {
  const sakura = nikke(328201, "사쿠라", "Sakura");
  const suzuhara = nikke(583601, "사쿠라", "Sakura");
  const summer = nikke(328401, "사쿠라 : 블룸 인 서머", "Sakura: Bloom in Summer");
  for (const order of [[sakura, suzuhara, summer], [suzuhara, summer, sakura], [summer, sakura, suzuhara]]) {
    const f = buildFamilies(order);
    assert.deepEqual(f.view(f.of(sakura)).members.map((m) => m.id), [328201, 328401]);
    assert.equal(f.of(summer), f.of(sakura));
    assert.deepEqual(f.view(f.of(suzuhara)).members.map((m) => m.id), [583601]);
    assert.equal(f.byName("Sakura"), f.of(sakura));
    assert.equal(f.byName("스즈하라 사쿠라"), f.of(suzuhara));
  }
});
