// Run from the API root. See content/burst-cutscenes/README.md for publishing.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  key: { type: "string" }, input: { type: "string" }, start: { type: "string" }, end: { type: "string" },
  title: { type: "string" }, url: { type: "string" }, channel: { type: "string" },
  media: { type: "string", default: "../nikke-api-media" }, ffmpeg: { type: "string", default: "ffmpeg" },
} });
const { key, input, title, url, channel, media, ffmpeg } = values;
if (!key || !/^[1-9]\d*_(0|[1-9]\d*)$/.test(key)) throw new Error("Expected --key resourceId_skinIndex");
if (!input || /^(?:[\\/]{2}|[a-z]+:\/{2})/i.test(input) || !lstatSync(input).isFile())
  throw new Error("Expected --input local video file");
const start = Number(values.start), end = Number(values.end);
if (!values.start?.trim() || !Number.isFinite(start) || start < 0 || !Number.isFinite(end) || end - start < 0.099999)
  throw new Error("Expected --start and --end in seconds (at least two frames)");
if (!title?.trim() || !channel?.trim() || /[\\|\r\n<>\[\]]/.test(title + channel))
  throw new Error("Provide --title and --channel as plain text");
if (!url || !/^https:\/\/[^\s|<>\\()]+$/.test(url) || new URL(url).username || new URL(url).password)
  throw new Error("Expected --url public HTTPS source");

const registry = "content/burst-cutscenes/video-gifs.json";
const manifest = "manifests/burst-gif-manifest.json";
const readme = join(media, "README.md");
const gif = join(media, "burst-gif", key + ".gif");
const nonce = "." + randomUUID() + ".tmp";
const targets = [gif, readme, registry, manifest];
const originals = targets.map(file => {
  if (file === gif && !existsSync(file)) return null;
  if (!lstatSync(file).isFile()) throw new Error("Expected regular file: " + file);
  return readFileSync(file);
});
const videos: string[] = JSON.parse(originals[2]!.toString());
const entries = JSON.parse(originals[3]!.toString());
if (!Array.isArray(videos) || !entries || typeof entries !== "object" || Array.isArray(entries))
  throw new Error("Invalid registry or manifest");
if (!videos.includes(key)) videos.push(key);

const doc = originals[1]!.toString();
const newline = doc.includes("\r\n") ? "\r\n" : "\n";
const lines = doc.split(newline);
const header = lines.indexOf("| 파일 | 공식 시연 영상 | 게시 공식 채널 |");
if (!doc.includes("공식 시연 영상에서 추출한 버스트 GIF") || header < 0 || lines[header + 1] !== "|---|---|---|" || !doc.includes("©Proxima Beta Pte. Limited ©SHIFT UP CORP."))
  throw new Error("Missing official video credits in media README");
const row = "| " + key + ".gif | [" + title + "](" + url + ") | " + channel + " |";
let pos = header + 2;
while (lines[pos]?.startsWith("|") && !lines[pos].startsWith("| " + key + ".gif |")) pos++;
lines.splice(pos, lines[pos]?.startsWith("|") ? 1 : 0, row);

let published = 0;
try {
  // Restrict demuxers too: a local playlist must never cause a second input to be opened.
  const progress = execFileSync(ffmpeg, [
    "-nostdin", "-v", "error", "-xerror", "-progress", "pipe:1",
    "-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm",
    "-ss", String(start), "-t", String(end - start), "-an", "-sn", "-dn", "-i", resolve(input),
    "-map", "0:V:0", "-an", "-sn", "-dn",
    "-vf", "fps=20,scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos," +
      "pad=512:512:(ow-iw)/2:(oh-ih)/2:black,setsar=1,split[a][b];[a]palettegen[p];[b][p]paletteuse",
    "-loop", "0", "-f", "gif", gif + nonce,
  ], { encoding: "utf8" });
  const frames = Number([...progress.matchAll(/^frame=(\d+)/gm)].at(-1)?.[1]);
  const bytes = readFileSync(gif + nonce);
  if (!(frames >= 2) || Math.abs(frames - (end - start) * 20) > 1 || bytes.toString("ascii", 0, 6) !== "GIF89a" ||
      bytes.readUInt16LE(6) !== 512 || bytes.readUInt16LE(8) !== 512 || bytes.at(-1) !== 0x3b)
    throw new Error("Incomplete GIF or interval outside video");
  entries[key] = { bytes: bytes.length }; // retain version.ref until the media commit and --resync
  writeFileSync(readme + nonce, lines.join(newline).replace("네 클립의 게임 저작권", "위 클립의 게임 저작권"));
  writeFileSync(registry + nonce, JSON.stringify(videos, null, 2) + "\n");
  writeFileSync(manifest + nonce, JSON.stringify(entries));
  for (const [i, file] of targets.entries()) {
    const original = originals[i];
    if (original ? !original.equals(readFileSync(file)) : existsSync(file)) throw new Error("Concurrent edit: " + file);
    renameSync(file + nonce, file);
    published++;
  }
  console.log(key, frames, "frames,", bytes.length, "bytes. After publishing media, run render-burst-gifs.ts --resync.");
} catch (error) {
  while (published > 0) {
    const i = --published, file = targets[i], original = originals[i];
    if (original) {
      writeFileSync(file + nonce, original);
      renameSync(file + nonce, file);
    } else rmSync(file);
  }
  throw error;
} finally {
  for (const file of targets) rmSync(file + nonce, { force: true });
}
