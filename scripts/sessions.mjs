#!/usr/bin/env node
// 내 컴퓨터에 남은 AI 대화 기록(세션)을 기간으로 찾는다 — 사례글 재료 모으기 1단계 (닿 12/13 「워케이션에 작업한 내역을 찾을 수 있게」)
//   node sessions.mjs --from 2026-12-12 --to 2026-12-14            → 그 기간에 손댄 세션 목록 (도구 · 시각 · 크기 · 첫 질문)
//   node sessions.mjs --from … --to … --read <번호|경로> [--max 40000] → 그 세션의 사람·AI 말만 뽑아 보여 줌 (도구 호출·긴 출력은 뺌)
// 찾는 곳: 클로드코드 ~/.claude/projects · 코덱스 ~/.codex/sessions · 오픈클로 ~/.openclaw/agents/*/sessions · 헤르메스 ~/.hermes/sessions (HERMES_HOME 도)
// 날짜는 한국 시간(KST). 파일을 고치지 않고 읽기만 한다.
import { readdirSync, statSync, readFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { homedir } from "node:os";

const H = homedir();
const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const kst = (d, end) => new Date(`${d}${d.includes("T") ? "" : end ? "T23:59:59" : "T00:00:00"}+09:00`).getTime();
const from = arg("from") ? kst(arg("from")) : Date.now() - 3 * 864e5;
const to = arg("to") ? kst(arg("to"), true) : Date.now();
const ROOTS = [
  ["클로드코드", join(H, ".claude", "projects")],
  ["코덱스", join(H, ".codex", "sessions")],
  ["헤르메스", join(process.env.HERMES_HOME || join(H, ".hermes"), "sessions")],
  ...(existsSync(join(H, ".openclaw", "agents")) ? readdirSync(join(H, ".openclaw", "agents")).map((a) => [`오픈클로(${a})`, join(H, ".openclaw", "agents", a, "sessions")]) : []),
];
function walk(dir, out, depth = 0) {
  if (depth > 5 || !existsSync(dir)) return;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    let s; try { s = statSync(p); } catch { continue; }
    if (s.isDirectory()) walk(p, out, depth + 1);
    else if (/\.(jsonl|json)$/.test(n) && !/\.bak|\.lock/.test(n) && s.mtimeMs >= from && s.size > 500) out.push({ p, s });
  }
}
// 한 줄(JSON)에서 사람/AI 말 꺼내기 — 도구마다 모양이 달라서 넓게 본다
function textOf(c) {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((x) => (typeof x === "string" ? x : x?.type === "text" || x?.type === "input_text" || x?.type === "output_text" ? x.text : "")).filter(Boolean).join("\n");
  return "";
}
function turns(file) {
  const out = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const m = o.message || o.payload || o;
    const role = m.role || o.role || o.type;
    if (role !== "user" && role !== "assistant") continue;
    const t = textOf(m.content ?? m.text ?? o.content).trim();
    if (!t || /^<(system|command|local-command)/.test(t) || t.startsWith("[{\"tool")) continue;
    const ts = Date.parse(o.timestamp || m.timestamp || "") || 0;
    out.push({ role: role === "user" ? "사람" : "AI", t, ts });
  }
  return out;
}
const list = [];
for (const [tool, root] of ROOTS) { const fs = []; walk(root, fs); for (const f of fs) list.push({ tool, ...f }); }
const rows = list.map((x) => {
  let ts; try { ts = turns(x.p); } catch { ts = []; }
  const inRange = ts.filter((t) => !t.ts || (t.ts >= from && t.ts <= to));
  return { ...x, n: inRange.length, first: (inRange.find((t) => t.role === "사람")?.t || "").replace(/\s+/g, " ").slice(0, 90), turns: inRange };
}).filter((x) => x.n > 0).sort((a, b) => a.s.mtimeMs - b.s.mtimeMs);

const read = arg("read");
if (read) {
  const r = /^\d+$/.test(read) ? rows[Number(read) - 1] : rows.find((x) => x.p === read);
  if (!r) { console.error("✗ 그 세션이 목록에 없어. 먼저 번호를 확인해 줘"); process.exit(1); }
  const max = Number(arg("max") || 40000); let used = 0;
  console.log(`# ${r.tool} · ${basename(r.p)} · ${r.n}마디`);
  for (const t of r.turns) { const s = `\n[${t.role}${t.ts ? " " + new Date(t.ts + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ") : ""}] ${t.t.slice(0, t.role === "AI" ? 1500 : 4000)}`; if (used + s.length > max) { console.log("\n…(길어서 여기까지 — --max 로 늘릴 수 있어)"); break; } used += s.length; process.stdout.write(s + "\n"); }
} else {
  if (!rows.length) { console.log("그 기간에 찾은 대화 기록이 없어. 기간을 넓히거나, 어느 AI로 작업했는지 사람한테 물어봐"); process.exit(0); }
  rows.forEach((r, i) => console.log(`${String(i + 1).padStart(2)}. [${r.tool}] ${new Date(r.s.mtimeMs + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ")} · ${r.n}마디 · ${r.first || "(첫 질문 없음)"}`));
  console.log(`\n${rows.length}개 — 읽을 땐 --read <번호>. 사람한테 어떤 걸 읽을지 먼저 확인받아`);
}
