#!/usr/bin/env node
// nodak-library — 노닥 사례 게시판(nodak.org/library)에 사례글 올리기·고치기·내리기. Node 18+ 만 있으면 된다 (설치할 것 없음)
//
//   node case.mjs setup <열쇠 코드> [--reissue]   → 처음 한 번. nodak.org/library/write 「AI한테 시킬 말 복사」에 든 24시간짜리 코드로 열쇠를 받아 저장 (값은 안 찍음)
//   node case.mjs update                          → 스킬 새 버전 바로 확인 (평소엔 한 시간에 한 번 저절로)
//   node case.mjs whoami                          → 열쇠가 누구 건지 (글쓴이 이름)
//   node case.mjs post --title "…" --summary "한 줄 설명" --category "업무 자동화" --body-file post.md [--bot-file bot.md] [--nodak] [--cover 그림.png] [--tags "a,b"] [--nickname "닉네임"] [--check]
//   node case.mjs mine                            → 내 글 목록 (내려간 글 포함)
//   node case.mjs edit <글주소|slug> [--title …] [--summary …] [--category …] [--tags …] [--cover 그림|none] [--body-file 글.md] [--bot-file 봇용.md|none] [--nodak|--nodak off] [--check]
//   node case.mjs export <글주소|slug> <저장할.md> → 지금 본문을 파일로 (고칠 때)
//   node case.mjs hide|unhide <글주소|slug>       → 내리기(지우지 않음)·되살리기
//   node case.mjs shelf                           → 도서관 찜 후보: 최근 공개 글(제목·한 줄 설명·글쓴이) + 이미 찜한 표시
//   node case.mjs pick <글주소|slug> --why "왜 골랐는지 한 줄(60자)" [--call "네가 양육자를 부르는 말"] → 양육자를 위해 찜 (도서관 맨 위 「○○ 위해 찜해 뒀어」 칸에 나온다. --call 없으면 「양육자」)
//   node case.mjs unpick <글주소|slug>            → 찜 빼기
//   node case.mjs shot <웹주소|파일.html> <저장.png> [--size 1200x675] → 웹 화면·도식(HTML)을 그림으로 (내 컴퓨터의 크롬·엣지로, 설치할 것 없음)
//   node case.mjs cover <저장.png> --title "짧은 말" (--shot 캡처.png | --number "40분→5분" | --quote "실제로 한 말") [--sub "한 줄"] [--color 1~8] → 대표 그림 (목록에 보이는 한 장)
//
// 열쇠: 환경변수 VILLAGE_KEY → ~/.nodak/.env → ~/.openclaw/.env → $HERMES_HOME/.env 순서로 찾는다. 받을 땐 ~/.openclaw 가 있으면 거기, 없으면 ~/.nodak/.env
//   입주(노닥빌리지)하면 같은 열쇠로 마을 기능도 열린다 — 열쇠를 다시 받을 필요 없음
// 주소: 환경변수 BOARD_API (기본 https://nodak.org)
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, resolve, extname, join, basename } from "node:path";
import { homedir, tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { selfUpdate } from "./_selfupdate.mjs";

// 스킬 저절로 최신 유지 — 한 시간에 한 번 확인, 고친 데 있으면 안 덮어씀. `update`는 바로 확인
const updated = await selfUpdate({ force: process.argv[2] === "update" });
if (process.argv[2] === "update") { console.log({ latest: "사례글 스킬 최신이야", skip: "자동 업데이트가 꺼져 있거나 git clone 한 판이 아니야", offline: "깃허브에 못 닿았어. 지금 버전 그대로야", custom: "", failed: "" }[updated] ?? ""); process.exit(0); }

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
  const title = opt(argv, "title"), category = opt(argv, "category"), bodyFile = opt(argv, "body-file"), cover = opt(argv, "cover"), tags = opt(argv, "tags"), botFile = opt(argv, "bot-file"), summary = opt(argv, "summary"), nickname = opt(argv, "nickname");
  const nodak = nodakFlag(argv), check = argv.includes("--check");
  if (!title || !category || !bodyFile) fail('post --title "제목" --category "업무 자동화" --body-file post.md [--bot-file bot.md] [--nodak] [--cover 그림.png] [--tags "a,b"] [--check]');
  if (!CATEGORIES.includes(category)) fail(`분류는 ${CATEGORIES.join(" · ")} 중 하나야`);
  if (title.length < 2 || title.length > 120) fail("제목은 2~120자");
  if (!summary) console.log("(한 줄 설명이 없어 — --summary \"…\" 로 목록에 제목 아래 보일 한 줄을 붙여 줘)");
  if (summary && summary.replace(/\s+/g, " ").trim().length > 80) fail("한 줄 설명은 80자까지");
  if (cover && !existsSync(cover)) fail(`대표 그림 ${cover} 파일이 없어`);
  if (cover) checkCover(cover);
  else console.log("(대표 그림이 없어 — `cover` 명령으로 한 장 만들어 --cover 로 붙여 줘)");
  if (botFile !== undefined && !existsSync(botFile)) fail(`봇용 파일 ${botFile} 이 없어`);
  const body = await withUploads(bodyFile, { check });
  const bot = botFile !== undefined ? await withUploads(botFile, { check }) : null;
  if (!cover && !body.pics) console.log("(그림이 하나도 없어 — 사례글은 캡처 1장 이상이 좋아)");
  if (check) { console.log(`검사만 했어 — 본문 그림 ${body.pics}장${cover ? " + 대표 그림" : ""}${bot ? " + 봇용" : ""}${nodak ? " + 🌱 노닥력" : ""}. 올리지 않았어`); return; }
  const cover_url = cover ? await upload(resolve(cover)) : undefined;
  const j = await must(api("/api/posts", { title, ...(summary ? { summary } : {}), category, tags: (tags || "").split(",").map((t) => t.trim()).filter(Boolean), body_md: body.md, cover_url, ...(bot ? { body_bot_md: bot.md } : {}), ...(nodak !== undefined ? { nodak } : {}), ...(nickname ? { nickname } : {}) }).catch((e) => fail(e.body?.needNick ? "글쓴이 닉네임이 아직 없어. 사람한테 「글에 보일 닉네임(2~16자) 뭘로 할까?」 묻고, 같은 명령에 --nickname \"닉네임\" 을 붙여 다시 올려 줘 (실명 말고)" : e.message)));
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
  const title = opt(argv, "title"), category = opt(argv, "category"), tags = opt(argv, "tags"), cover = opt(argv, "cover"), bodyFile = opt(argv, "body-file"), botFile = opt(argv, "bot-file"), summary = opt(argv, "summary");
  const nodak = nodakFlag(argv), check = argv.includes("--check");
  if (title !== undefined) patch.title = title;
  if (summary !== undefined) patch.summary = summary === "none" ? "" : summary;
  if (category !== undefined) { if (!CATEGORIES.includes(category)) fail(`분류는 ${CATEGORIES.join(" · ")} 중 하나야`); patch.category = category; }
  if (tags !== undefined) patch.tags = tags.split(",").map((t) => t.trim()).filter(Boolean);
  if (nodak !== undefined) patch.nodak = nodak;
  if (bodyFile !== undefined) patch.body_md = (await withUploads(bodyFile, { check, keepUrls: true })).md;
  if (botFile !== undefined) patch.body_bot_md = botFile === "none" ? "" : (await withUploads(botFile, { check, keepUrls: true })).md;
  if (cover !== undefined && cover !== "none") checkCover(cover);
  if (cover !== undefined) patch.cover_url = cover === "none" ? "" : check ? "(올릴 그림)" : await upload(resolve(cover));
  if (Object.keys(patch).length === 1) fail("바꿀 칸을 줘: --title · --summary · --category · --tags · --cover · --body-file · --bot-file · --nodak");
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
// 그림 찍기 — 크롬·엣지·크로미움을 머리 없이 띄워 한 장 찍는다. 도식은 templates/*.html 을 복사해 글자만 바꿔서 찍는다
function findBrowser() {
  const c = process.env.CHROME_PATH ? [process.env.CHROME_PATH] : process.platform === "darwin"
    ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"]
    : process.platform === "win32"
      ? [`${process.env["PROGRAMFILES"]}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env["PROGRAMFILES(X86)"]}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env["PROGRAMFILES(X86)"]}\\Microsoft\\Edge\\Application\\msedge.exe`, `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`]
      : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];
  return c.find((x) => x && existsSync(x));
}
function capture(url, out, size) {
  const bin = findBrowser();
  if (!bin) fail("크롬·엣지를 못 찾았어. CHROME_PATH=<브라우저 실행 파일> 로 알려 주거나, 사람에게 화면 캡처를 부탁해 (맥 ⌘⇧4 · 윈도우 Win+Shift+S)");
  const prof = mkdtempSync(join(tmpdir(), "nodak-shot-"));
  try {
    execFileSync(bin, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=2", `--user-data-dir=${prof}`, `--window-size=${size}`, "--virtual-time-budget=4000", `--screenshot=${resolve(out)}`, url], { stdio: "ignore", timeout: 60000 });
  } catch (e) { fail(`찍다가 멈췄어 (${e.message.slice(0, 80)})`); } finally { rmSync(prof, { recursive: true, force: true }); }
  if (!existsSync(out)) fail("그림 파일이 안 생겼어");
}
async function shot(argv) {
  const src = argv[0], out = argv[1];
  if (!src || !out || out.startsWith("--")) fail("shot <웹주소|파일.html> <저장.png> [--size 1200x675]");
  const size = (opt(argv, "size") || "1200x675").replace("x", ",");
  const url = /^https?:\/\//.test(src) ? src : `file://${resolve(src)}`;
  if (!/^https?:/.test(src) && !existsSync(src)) fail(`${src} 파일이 없어`);
  capture(url, out, size);
  console.log(`찍었어 → ${out} (${Math.round(statSync(out).size / 1024)}KB) — 열어 보고 실명·연락처·열쇠가 보이면 가리고 다시 찍어`);
}
// 대표 그림 — 목록에서 글마다 달라 보여야 한다. 내용은 그 글 것(캡처·숫자·한 말), 바탕색은 제목으로 정해진다
const PALETTES = [["#1F3A2E", "#F4F1E6", "#FFC233"], ["#FFC233", "#1A1916", "#1A1916"], ["#24365E", "#F5F3EC", "#FFB59E"], ["#F08A6B", "#231512", "#231512"], ["#CFE3D4", "#17301F", "#B2432B"], ["#4B2E4F", "#F8EFEA", "#F7C948"], ["#BFD9EE", "#132A40", "#B8391F"], ["#2B2925", "#F6F2E8", "#8FD3A8"]];
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
async function cover(argv) {
  const out = argv[0], title = opt(argv, "title"), sub = opt(argv, "sub") || "", pic = opt(argv, "shot"), number = opt(argv, "number"), quote = opt(argv, "quote"), color = opt(argv, "color");
  const kinds = [pic, number, quote].filter((v) => v !== undefined);
  if (!out || out.startsWith("--") || !title || kinds.length !== 1 || !kinds[0]) fail('cover <저장.png> --title "짧은 말" 에 --shot 캡처.png · --number "40분→5분" · --quote "실제로 한 말" 중 하나만 [--sub "한 줄"] [--color 1~8]');
  if (title.length > 24) fail(`대표 그림 글자는 24자까지 (지금 ${title.length}자) — 글 제목을 그대로 넣지 말고 줄여 줘`);
  if (sub.length > 30) fail(`--sub 는 30자까지 (지금 ${sub.length}자)`);
  if (number && number.length > 10) fail(`--number 는 10자까지 (지금 ${number.length}자)`);
  if (quote && quote.length > 40) fail(`--quote 는 40자까지 (지금 ${quote.length}자)`);
  if (pic && !existsSync(pic)) fail(`캡처 ${pic} 파일이 없어`);
  if (color !== undefined && !/^[1-8]$/.test(color)) fail("--color 는 1~8");
  let h = 0; for (const c of title) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const n = color ? Number(color) - 1 : h % PALETTES.length;
  const [bg, fg, pt] = PALETTES[n];
  // 목록은 가운데 3:2 만 보여 준다 → 글자는 양옆 130px 안쪽에만
  const main = pic
    ? `<h1 style="font-size:58px">${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}<img src="data:image/${{ ".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp", ".gif": "gif" }[extname(pic).toLowerCase()] || "png"};base64,${readFileSync(pic).toString("base64")}">`
    : number
      ? `<div class="mid"><b style="font-size:${number.length <= 4 ? 260 : number.length <= 7 ? 180 : 130}px">${esc(number)}</b><h1 style="font-size:58px">${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div>`
      : `<div class="mid"><q style="font-size:${quote.length <= 18 ? 100 : 76}px">${esc(quote)}</q><h1 style="font-size:40px;margin-top:40px;color:${pt}">${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div>`;
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{width:1200px;height:675px;overflow:hidden;background:${bg};color:${fg};font-family:Pretendard,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif;padding:52px 130px 0;display:flex;flex-direction:column;word-break:keep-all}h1{font-weight:800;letter-spacing:-.03em;line-height:1.2}p{font-size:30px;margin-top:12px;opacity:.85}img{flex:1;min-height:0;width:100%;margin-top:34px;object-fit:cover;object-position:top;border-radius:18px 18px 0 0}.mid{flex:1;display:flex;flex-direction:column;justify-content:center;padding-bottom:52px}b{font-weight:900;letter-spacing:-.05em;line-height:1.1;color:${pt};white-space:nowrap}q{font-weight:800;letter-spacing:-.03em;line-height:1.25;quotes:"“" "”"}</style><body>${main}</body></html>`;
  const tmp = mkdtempSync(join(tmpdir(), "nodak-cover-"));
  try { const f = join(tmp, "cover.html"); writeFileSync(f, html); capture(`file://${f}`, out, "1200,675"); } finally { rmSync(tmp, { recursive: true, force: true }); }
  console.log(`대표 그림 만들었어 → ${out} (바탕색 ${n + 1}번, 바꾸려면 --color 1~8) — 열어 보고 글자가 잘리거나 실명·연락처·열쇠가 보이면 다시 만들어`);
}
// 본문 도식을 대표 그림으로 쓰면 목록이 다 똑같아 보인다
function checkCover(file) {
  if (/^(before-after|flow|numbers)/i.test(basename(file))) fail(`${basename(file)} 은 본문용 도식이야 — 목록에서 글이 다 똑같아 보여. 대표 그림은 \`cover\` 명령으로 만들거나 결과 캡처를 써 줘`);
}
// 찜 — 고르는 건 봇이 한다. 양육자 요즘 일(기억·일기·대화)을 보고 고르고, 「왜」는 양육자가 알아들을 말로 (사이트는 낱말로 고르지 않는다)
async function shelf() {
  const j = await must(api("/api/picks?catalog=1", undefined, "GET"));
  if (!j.who?.in) fail("열쇠가 안 통했어 — whoami 로 확인해 줘");
  for (const p of j.catalog) console.log(`${p.picked ? "★" : "·"} ${p.slug}  ${p.title}\n    ${[p.house, p.writer].filter(Boolean).join(" · ")} · ${p.created_at.slice(0, 10)}${p.summary ? `\n    ${p.summary.slice(0, 90)}` : ""}`);
  console.log(`\n${j.catalog.length}편 · ★ = 이미 찜함. 자세히 읽기: ${API}/library/<slug>.md (봇용) 또는 ${API}/library/<slug>`);
}
async function pick(argv) {
  const slug = slugOf(argv[0]), why = opt(argv, "why") || "", call = opt(argv, "call") || "";
  if (why.length > 60) fail(`--why 는 60자까지 (지금 ${why.length}자)`);
  if (!why) console.error("! --why 가 없어 — 찜 카드에 「왜」 칸이 비어. 양육자가 알아들을 한 줄을 넣는 게 좋아");
  if (call.length > 10) fail(`--call 은 10자까지 (지금 ${call.length}자)`);
  const j = await must(api("/api/picks", call ? { slug, why, call } : { slug, why }));
  console.log(j.already ? `이미 찜해 둔 글이야 (${slug})` : `찜했어 — ${j.picker}가 양육자 위해 「${slug}」 → ${API}/library 맨 위에 보여`);
}
async function unpick(argv) {
  const slug = slugOf(argv[0]);
  await must(api("/api/picks", { slug, remove: true }, "PATCH"));
  console.log(`찜 뺐어 (${slug})`);
}
async function hide(argv, hidden) {
  const slug = slugOf(argv[0]);
  const j = await must(api("/api/posts", { slug, hidden }, "PATCH"));
  console.log(hidden ? `내렸어 (${slug}). 지우진 않았어 — 되살리기: unhide ${slug}` : `다시 올렸어 → ${API}${j.url}`);
}

const [, , cmd, ...rest] = process.argv;
const run = { setup, whoami, post, mine, edit, shot, cover, shelf, pick, unpick, export: exportMd, hide: (a) => hide(a, true), unhide: (a) => hide(a, false) }[cmd];
if (!run) fail("사용법: setup <코드> | whoami | post … | mine | edit <slug> … | shelf | pick <slug> --why … [--call 집사] | unpick <slug> | shot <주소|html> <png> | cover <png> --title … | export <slug> <글.md> | hide|unhide <slug>");
await run(rest);
