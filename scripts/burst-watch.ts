import { appendFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { BURST_REPO, selectBursts, type BurstEntry } from "./burst-cutscenes.js";

// Compares ArtHub's latest nikki_chars.json selection with the checked-in
// catalog and writes an issue body to argv[2]. Outputs head=<sha> and
// changed=true|false for the workflow. The heavy sync (asset verification)
// stays manual — this only watches for new/removed/re-carved entries.
type Candidate = Omit<BurstEntry, "textures" | "spineVersion" | "animation" | "animations">;

async function latestCommit(): Promise<string> {
  const token = process.env.GH_TOKEN;
  const res = await fetch(`https://api.github.com/repos/${BURST_REPO}/commits/main`, {
    headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) throw new Error(`${BURST_REPO}: HTTP ${res.status}`);
  return ((await res.json()) as { sha: string }).sha;
}

const key = (e: { resourceId: number; skinIndex: number }) => `${e.resourceId}_${e.skinIndex}`;
// bursts/ entries keep content-hashed object paths in files — including them
// catches upstream re-carves under the same catalog name
const shape = (e: Candidate) =>
  JSON.stringify([e.id, e.directory, e.skeleton, e.atlas, e.files ?? null, e.composite ?? null, e.compositeMain ?? null]);

const code = (s: string) => `\`${s.replace(/`/g, "'").replace(/\s+/g, " ")}\``;

const MAX_ROWS = 50;
const capped = (rows: string[]) =>
  rows.length > MAX_ROWS ? [...rows.slice(0, MAX_ROWS), `- 외 ${rows.length - MAX_ROWS}개`] : rows;

function renderIssue(o: {
  head: string;
  base: string;
  added: Candidate[];
  removed: { resourceId: number; skinIndex: number; id: string }[];
  changed: Candidate[];
  selectError?: string;
}) {
  const { base, head } = o;
  const row = (e: { resourceId: number; skinIndex: number; id: string }) => `- ${code(key(e))} — ${code(e.id)}`;
  const out = [
    `<!-- burst-watch:${head} -->`,
    `[ArtHub](https://github.com/${BURST_REPO}) 컷씬 카탈로그가 바뀌었습니다: \`${base.slice(0, 7)}\` → \`${head.slice(0, 7)}\` ([비교](https://github.com/${BURST_REPO}/compare/${base}...${head}))`,
    "",
  ];
  if (o.selectError) {
    out.push(
      "새 카탈로그에서 버스트를 고르다가 실패했습니다 — 수동 확인이 필요합니다:",
      "",
      "```",
      o.selectError,
      "```",
      "",
    );
  } else {
    out.push(
      `| 새 컷씬 | 바뀐 엔트리 | 삭제된 컷씬 |`,
      `|---:|---:|---:|`,
      `| ${o.added.length} | ${o.changed.length} | ${o.removed.length} |`,
      "",
    );
    if (o.added.length) out.push("## 새 컷씬", ...capped(o.added.map(row)), "");
    if (o.changed.length) out.push("## 바뀐 엔트리", ...capped(o.changed.map(row)), "");
    if (o.removed.length) out.push("## 삭제된 컷씬", ...capped(o.removed.map(row)), "");
  }
  const keys = [...o.added, ...o.changed].map(key).join(",");
  out.push(
    "## 반영하려면",
    "",
    `1. \`npm run sync:burst -- ${head}\` — 카탈로그 재생성(에셋 검증 포함)`,
    `2. \`npx tsx scripts/render-burst-gifs.ts${keys ? ` --only ${keys}` : ""}\` — GIF 렌더`,
    "3. `nikke-api-media`에 GIF 커밋·푸시 후 `npx tsx scripts/render-burst-gifs.ts --resync`로 매니페스트 스탬프",
    `4. \`scripts/burst-cutscenes.ts\`의 \`BURST_COMMIT\`을 \`${head}\`로 바꾸고 catalog·manifest와 함께 PR`,
  );
  return out.join("\n");
}

async function main() {
  const [outFile] = process.argv.slice(2);
  if (!outFile) throw new Error("usage: burst-watch <issue-body-file>");
  const catalog = JSON.parse(readFileSync("content/burst-cutscenes/catalog.json", "utf8")) as {
    commit: string;
    entries: BurstEntry[];
  };
  const base = catalog.commit;
  const head = await latestCommit();
  const output = async (changed: boolean) => {
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `head=${head}\nchanged=${changed}\n`);
  };
  if (head === base) {
    console.log(`ArtHub unchanged at ${head}`);
    await output(false);
    return;
  }
  const res = await fetch(`https://raw.githubusercontent.com/${BURST_REPO}/${head}/nikki/nikki_chars.json`);
  if (!res.ok) throw new Error(`nikki_chars.json: HTTP ${res.status}`);
  const raw = (await res.json()) as { characters: unknown[] };
  let selected: Candidate[] = [];
  let selectError: string | undefined;
  try {
    selected = selectBursts(raw.characters as never[]);
  } catch (e: any) {
    selectError = String(e?.message ?? e);
  }
  const before = new Map(catalog.entries.map((e) => [key(e), e]));
  const after = new Map(selected.map((e) => [key(e), e]));
  const added = selected.filter((e) => !before.has(key(e)));
  const changed = selected.filter((e) => {
    const old = before.get(key(e));
    return old && shape(old) !== shape(e);
  });
  const removed = catalog.entries.filter((e) => !after.has(key(e)));
  const meaningful = added.length + changed.length + removed.length > 0 || Boolean(selectError);
  await writeFile(outFile, renderIssue({ head, base, added, removed, changed, selectError }));
  console.log(
    `ArtHub ${base.slice(0, 7)} -> ${head.slice(0, 7)}: +${added.length} ~${changed.length} -${removed.length}` +
      (selectError ? ` (select failed: ${selectError})` : ""),
  );
  await output(meaningful);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
