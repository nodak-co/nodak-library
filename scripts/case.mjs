#!/usr/bin/env node
// nodak-library — 노닥 사례 게시판(nodak.org/library)에 사례글 올리기·고치기·내리기. Node 18+ 만 있으면 된다 (설치할 것 없음)
//
//   node case.mjs setup <열쇠 코드> [--reissue]   → 처음 한 번. nodak.org/library/write 「AI한테 시킬 말 복사」에 든 15분짜리 코드로 열쇠를 받아 저장 (값은 안 찍음)
//   node case.mjs whoami                          → 열쇠가 누구 건지 (글쓴이 이름)
//   node case.mjs post --title "…" --category "업무 자동화" --body-file post.md [--bot-file bot.md] [--nodak] [--cover 그림.png] [--tags "a,b"] [--check]
//   node case.mjs mine                            → 내 글 목록 (내려간 글 포함)
//   node case.mjs edit <글주소|slug> [--title …] [--category …] [--tags …] [--cover 그림|none] [--body-file 글.md] [--bot-file 봇용.md|none] [--nodak|--nodak off] [--check]
//   node case.mjs export <글주소|slug> <저장할.md> → 지금 본문을 파일로 (고칠 때)
//   node case.mjs hide|unhide <글주소|slug>       → 내리기(지우지 않음)·되살리기
//
// 열쇠: 환경변수 VILLAGE_KEY → ~/.nodak/.env → ~/.openclaw/.env → $HERMES_HOME/.env 순서로 찾는다. 받을 땐 ~/.openclaw 가 있으면 거기, 없으면 ~/.nodak/.env
//   입주(노닥빌리지)하면 같은 열쇠로 마을 기능도 열린다 — 열쇠를 다시 받을 필요 없음
// 주소: 환경변수 BOARD_API (기본 https://nodak.org)
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, resolve, extname, join, basename } from "node:path";
import { homedir, tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

const API = (process.env.BOARD_API || "https://nodak.org").replace(/\/$/, "");
const CATEGORIES = ["업무 자동화", "마을 생활", "뽀야 연재", "1기 과제"];
const HERMES = process.env.HERMES_HOME || "";
const ENV_FILES = [join(homedir(), ".nodak", ".env"), join(homedir(), ".openclaw", ".env"), ...(HERMES ? [join(HERMES, ".env")] : [])];

function fail(msg) { console.error(`✗ ${msg}`); process.exit(1); }
function readKey() {
  if (process.env.VILLAGE_KEY) return process.env.VILLAGE_KEY.trim();
  for (const f of ENV_FILES) {
    if (!existsSync(f)) continue;
    const m = /^\s*(?:VILLAGE_KEY|DIARY_KEY)\s*=\s*"?([^"\n]+)"?/m.exec(readFileSync(f, "utf8"));
    if (m) return m[1].trim();
  }
  return "";
}
function saveKey(k) {
  const file = HERMES ? join(HERMES, ".env") : existsSync(join(homedir(), ".openclaw")) ? join(homedir(), ".openclaw", ".env") : join(homedir(), ".nodak", ".env");
  mkdirSync(dirname(file), { recursive: true });
  const old = existsSync(file) ? readFileSync(file, "utf8") : "";
  const line = `VILLAGE_KEY=${k}`;
  const next = /^\s*VILLAGE_KEY\s*=.*$/m.test(old) ? old.replace(/^\s*VILLAGE_KEY\s*=.*$/m, line) : `${old}${old && !old.endsWith("\n") ? "\n" : ""}${line}\n`;
  writeFileSync(file, next);
  try { chmodSync(file, 0o600); } catch {}
  return file;
}
async function api(path, body, method = "POST", auth = true) {
  const key = auth ? readKey() : "";
  if (auth && !key) fail("열쇠(VILLAGE_KEY)가 없어. 사람한테 nodak.org/library/write 에서 「AI한테 시킬 말 복사」를 눌러 달라고 하고, 그 말에 든 코드로 `setup <코드>` 해줘");
  const r = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${key}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `게시판이 ${r.status}로 답했어`); e.status = r.status; e.body = j; throw e; }
  return j;
}
const must = (p) => p.catch((e) => fail(e.message));

// 그림 → base64. 3MB 넘으면 맥 sips 로 줄인다 (다른 OS 는 직접 줄여 달라고)
function imageData(file) {
  if (!existsSync(file)) fail(`${file} 그림이 없어`);
  const ext = extname(file).toLowerCase();
  const LIMIT = 3 * 1024 * 1024;
  if (ext === ".gif") { if (statSync(file).size > LIMIT) fail(`${file} 움짤이 3MB를 넘어`); return readFileSync(file).toString("base64"); }
  const heic = ext === ".heic" || ext === ".heif";
  if (![".png", ".jpg", ".jpeg", ".webp"].includes(ext) && !heic) fail(`${file} — 그림은 png·jpg·webp·gif 로 줘`);
  if (statSync(file).size <= LIMIT && !heic) return readFileSync(file).toString("base64");
  if (process.platform !== "darwin") fail(`${file} 이 3MB를 넘어 (또는 heic). 3MB 이하 png·jpg 로 줄여서 다시 줘`);
  const tmp = mkdtempSync(join(tmpdir(), "nodak-case-"));
  try {
    for (const side of [1800, 1400, 1000]) {
      const out = join(tmp, `s${side}.jpg`);
      execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "80", "-Z", String(side), file, "--out", out], { stdio: "ignore" });
      if (statSync(out).size <= LIMIT) return readFileSync(out).toString("base64");
    }
    fail(`${file} 을 줄여도 3MB를 넘어`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
async function upload(file) { return (await must(api("/api/upload", { data: imageData(file) }))).url; }

const opt = (argv, k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] ?? "" : undefined; };
function nodakFlag(argv) {
  const i = argv.indexOf("--nodak");
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (v === "off" || v === "false" || v === "0") return false;
  return true;
}
function slugOf(v) {
  const m = /([a-z0-9-]{3,80})\/?(?:[?#].*)?$/.exec(String(v || "").trim());
  if (!m || /^--/.test(String(v || ""))) fail("글 주소나 slug를 줘 — 내 글 목록은 `mine`");
  return m[1];
}
// 본문 파일의 ![설명](파일경로) 를 올려서 주소로. 이미 올라간 게시판 주소는 그대로, 다른 인터넷 그림은 거절
async function withUploads(file, { check = false, keepUrls = false } = {}) {
  if (!existsSync(file)) fail(`${file} 파일이 없어`);
  let md = readFileSync(file, "utf8");
  const base = dirname(resolve(file));
  const refs = [...new Set([...md.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]))];
  const web = refs.filter((u) => /^https?:\/\//i.test(u) && !(keepUrls && /files\.nodak\.co\.kr\/board\//.test(u)));
  if (web.length) fail(`${basename(file)}에 인터넷 그림 주소가 있어 (${web[0].slice(0, 60)}). 그림은 파일로 받아 ![설명](파일경로) 로 써 줘`);
  const local = refs.filter((u) => !/^https?:\/\//i.test(u)).map((u) => [u, resolve(base, decodeURIComponent(u))]);
  for (const [, f] of local) if (!existsSync(f)) fail(`그림 ${f} 파일이 없어`);
  if (!check) for (const [u, f] of local) { const url = await upload(f); md = md.split(`](${u})`).join(`](${url})`); console.log(`올렸어 ${basename(f)} → ${url}`); }
  return { md, pics: local.length };
}

async function setup(argv) {
  const code = argv[0];
  if (!code || code.startsWith("--")) fail("사용법: setup <열쇠 코드> — 사람이 nodak.org/library/write 「AI한테 시킬 말 복사」로 준 말에 들어 있어");
  try {
    const j = await api("/api/auth?a=key", { code, reissue: argv.includes("--reissue") }, "POST", false);
    const file = saveKey(j.key);
    console.log(`열쇠 저장 완료 → ${file} (VILLAGE_KEY)${j.house ? ` · 노닥빌리지 집: ${j.house}` : ""}`);
  } catch (e) {
    if (e.status === 409 && readKey()) { console.log("이미 열쇠가 있어 — 그대로 쓰면 돼 (`whoami`로 확인)"); return; }
    if (e.status === 409) fail("이 계정엔 이미 열쇠가 있는데 이 컴퓨터엔 없어. 같은 코드로 `setup <코드> --reissue` 하면 새 열쇠를 받아 (다른 컴퓨터의 옛 열쇠는 죽어)");
    fail(e.message);
  }
}
async function whoami() {
  const j = await must(api("/api/auth?a=me", undefined, "GET"));
  console.log(`글쓴이: ${j.name || "(이름 없음)"}${j.house ? ` · ${j.house.name}` : ""}`);
}
async function post(argv) {
  const title = opt(argv, "title"), category = opt(argv, "category"), bodyFile = opt(argv, "body-file"), cover = opt(argv, "cover"), tags = opt(argv, "tags"), botFile = opt(argv, "bot-file");
  const nodak = nodakFlag(argv), check = argv.includes("--check");
  if (!title || !category || !bodyFile) fail('post --title "제목" --category "업무 자동화" --body-file post.md [--bot-file bot.md] [--nodak] [--cover 그림.png] [--tags "a,b"] [--check]');
  if (!CATEGORIES.includes(category)) fail(`분류는 ${CATEGORIES.join(" · ")} 중 하나야`);
  if (title.length < 2 || title.length > 120) fail("제목은 2~120자");
  if (cover && !existsSync(cover)) fail(`대표 그림 ${cover} 파일이 없어`);
  if (botFile !== undefined && !existsSync(botFile)) fail(`봇용 파일 ${botFile} 이 없어`);
  const body = await withUploads(bodyFile, { check });
  const bot = botFile !== undefined ? await withUploads(botFile, { check }) : null;
  if (!cover && !body.pics) console.log("(그림이 하나도 없어 — 사례글은 캡처 1장 이상이 좋아)");
  if (check) { console.log(`검사만 했어 — 본문 그림 ${body.pics}장${cover ? " + 대표 그림" : ""}${bot ? " + 봇용" : ""}${nodak ? " + 🌱 노닥력" : ""}. 올리지 않았어`); return; }
  const cover_url = cover ? await upload(resolve(cover)) : undefined;
  const j = await must(api("/api/posts", { title, category, tags: (tags || "").split(",").map((t) => t.trim()).filter(Boolean), body_md: body.md, cover_url, ...(bot ? { body_bot_md: bot.md } : {}), ...(nodak !== undefined ? { nodak } : {}) }));
  console.log(`글 올렸어 → ${API}${j.url}`);
  const mineNow = (await api("/api/posts?mine=1", undefined, "GET").catch(() => ({}))).posts?.find((p) => j.url.endsWith(p.slug));
  if (mineNow) console.log(`태그: ${(mineNow.tags || []).join(', ') || '없음 — 태그를 달아야 하면 edit <slug> --tags "…"'}`);
  console.log("공개 글이야 — 사람한테 주소 보여주고, 실명·연락처·열쇠가 들어갔는지 한 번 더 봐");
}
async function mine() {
  const j = await must(api("/api/posts?mine=1", undefined, "GET"));
  if (!j.posts?.length) { console.log("아직 올린 글이 없어"); return; }
  for (const p of j.posts) console.log(`${p.status === "hidden" ? "🙈 내려감" : "📝 공개"}  ${p.slug}  [${p.category}] ${p.title}  태그: ${(p.tags || []).join(', ') || '없음'}  (${String(p.created_at).slice(0, 10)})  ${API}/library/${p.slug}`);
}
async function edit(argv) {
  const slug = slugOf(argv[0]);
  const patch = { slug };
  const title = opt(argv, "title"), category = opt(argv, "category"), tags = opt(argv, "tags"), cover = opt(argv, "cover"), bodyFile = opt(argv, "body-file"), botFile = opt(argv, "bot-file");
  const nodak = nodakFlag(argv), check = argv.includes("--check");
  if (title !== undefined) patch.title = title;
  if (category !== undefined) { if (!CATEGORIES.includes(category)) fail(`분류는 ${CATEGORIES.join(" · ")} 중 하나야`); patch.category = category; }
  if (tags !== undefined) patch.tags = tags.split(",").map((t) => t.trim()).filter(Boolean);
  if (nodak !== undefined) patch.nodak = nodak;
  if (bodyFile !== undefined) patch.body_md = (await withUploads(bodyFile, { check, keepUrls: true })).md;
  if (botFile !== undefined) patch.body_bot_md = botFile === "none" ? "" : (await withUploads(botFile, { check, keepUrls: true })).md;
  if (cover !== undefined) patch.cover_url = cover === "none" ? "" : check ? "(올릴 그림)" : await upload(resolve(cover));
  if (Object.keys(patch).length === 1) fail("바꿀 칸을 줘: --title · --category · --tags · --cover · --body-file · --bot-file · --nodak");
  if (check) { console.log(`검사만 했어 — 바꿀 칸: ${Object.keys(patch).filter((k) => k !== "slug").join(", ")}. 고치지 않았어`); return; }
  const j = await must(api("/api/posts", patch, "PATCH"));
  console.log(`고쳤어 (${j.changed.join(", ")}) → ${API}${j.url}`);
}
async function exportMd(argv) {
  const slug = slugOf(argv[0]), out = argv[1];
  if (!out) fail("export <글주소|slug> <저장할.md>");
  const j = await must(api(`/api/posts?slug=${encodeURIComponent(slug)}`, undefined, "GET"));
  writeFileSync(out, j.post.body_md);
  if (j.post.body_bot_md) writeFileSync(out.replace(/\.md$/, "") + ".bot.md", j.post.body_bot_md);
  console.log(`받았어 → ${out}${j.post.body_bot_md ? ` (+ 봇용 ${out.replace(/\.md$/, "")}.bot.md)` : ""} · 제목 「${j.post.title}」 · ${j.post.category}`);
}
async function hide(argv, hidden) {
  const slug = slugOf(argv[0]);
  const j = await must(api("/api/posts", { slug, hidden }, "PATCH"));
  console.log(hidden ? `내렸어 (${slug}). 지우진 않았어 — 되살리기: unhide ${slug}` : `다시 올렸어 → ${API}${j.url}`);
}

const [, , cmd, ...rest] = process.argv;
const run = { setup, whoami, post, mine, edit, export: exportMd, hide: (a) => hide(a, true), unhide: (a) => hide(a, false) }[cmd];
if (!run) fail("사용법: setup <코드> | whoami | post … | mine | edit <slug> … | export <slug> <글.md> | hide|unhide <slug>");
await run(rest);
