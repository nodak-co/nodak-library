// 글이 올라간 뒤 답만 끊겨도, 같은 명령을 다시 돌리면 사례글이 하나인가 — 진짜 case.mjs + 가짜 도서관
// node --test .github/tests/post-once.test.mjs   (SKILL_DIR=<다른 판 폴더> 면 그 판으로)
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const CASE = path.join(process.env.SKILL_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../.."), "scripts/case.mjs");
let posts = [], cut = false, hold = null, rids = [], ups = 0, deny = 0; // hold = 저장 요청마다 답할 때를 시험이 정한다
const srv = http.createServer((q, s) => {
  let b = "";
  q.on("data", (d) => (b += d)).on("end", () => {
    let out = { posts };
    if (q.url === "/api/upload") out = { url: `https://files.nodak.co.kr/board/${++ups}.png` };
    else if (q.method === "POST") {
      const { title, category, rid } = JSON.parse(b); rids.push(rid);
      if (deny) { s.writeHead(deny, { "content-type": "application/json" }); return s.end(JSON.stringify({ error: "거절" })); }
      const had = rid && posts.find((p) => p.rid === rid), slug = had?.slug || `p${posts.length + 1}-abc`; // 진짜 게시판처럼 같은 번호는 한 편
      if (!had) posts.unshift({ rid, slug, title, category, tags: [], status: "published", created_at: new Date().toISOString() });
      if (cut) return q.socket.destroy();
      out = { ok: true, url: `/library/${slug}`, slug, ...(had ? { dup: true } : {}) };
    }
    const answer = () => { s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify(out)); };
    if (hold && q.method === "POST" && q.url !== "/api/upload") hold.push(answer); else answer();
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "once-"));
test.after(() => { srv.close(); fs.rmSync(T, { recursive: true, force: true }); });
fs.writeFileSync(`${T}/b.md`, "본문 ".repeat(20));
const post = (title = "제목입니다", env = {}, more = []) => new Promise((ok) => {
  const c = spawn("node", [CASE, "post", "--title", title, "--summary", "s", "--category", "업무 자동화", "--body-file", "b.md", ...more], { cwd: T, env: { PATH: process.env.PATH, HOME: T, BOARD_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: "dk_" + "a".repeat(32), LIBRARY_AUTO_UPDATE: "0", ...env } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
});
const start = () => { posts = []; cut = false; hold = null; rids = []; deny = 0; fs.rmSync(`${T}/.nodak`, { recursive: true, force: true }); };

test("답이 끊긴 뒤 다시 돌리면 글은 하나", async () => { start(); cut = true; await post(); assert.equal(posts.length, 1); cut = false; const r = await post(); assert.equal(r.code, 0, r.o); assert.equal(posts.length, 1); });
test("제대로 올라간 뒤 같은 제목으로 또 올리면 새 글", async () => { start(); await post(); await post(); assert.equal(posts.length, 2); });
test("전에 쓴 같은 제목 글이 있어도 새 글이 올라가고, 끊긴 뒤에는 또 안 올라간다", async () => { start(); await post(); cut = true; await post(); cut = false; await post(); assert.equal(posts.length, 2); });
test("제목이 다르면 따로 올라간다", async () => { start(); cut = true; await post(); cut = false; await post("다른 제목입니다"); assert.equal(posts.length, 2); });

const until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(f(), "기다리던 일이 안 일어남"); };
test("같은 명령 여섯 개가 동시에 돌아도 번호와 글은 하나, 다 끝난 뒤 또 하면 새 글", async () => {
  start(); hold = []; const all = Array.from({ length: 6 }, () => post()); await until(() => hold.length === 6); hold.forEach((f) => f()); hold = null;
  const rs = await Promise.all(all); assert.ok(rs.every((r) => r.code === 0), rs.map((r) => r.o).join()); assert.match(rids[0], /^b[a-z0-9]{12,23}$/); assert.equal(new Set(rids).size, 1); assert.equal(posts.length, 1);
  assert.equal(rs.filter((r) => /이번엔 새로 올리지 않았어/.test(r.o)).length, 5); await post(); assert.equal(posts.length, 2);
});
test("먼저 시작했지만 늦어진 쪽은, 다른 쪽이 답을 받고 끝난 뒤에 보내도 같은 번호로 간다", async () => {
  start(); const at = String(Date.now()); await post(); const r = await post(undefined, { LIBRARY_STARTED_AT: at }); assert.equal(r.code, 0, r.o); assert.equal(rids[0], rids[1]); assert.equal(posts.length, 1);
});
test("제목이 같아도 본문이 다르면 동시에 돌려도 두 편", async () => {
  start(); hold = []; const a = post(); await until(() => hold.length === 1); fs.writeFileSync(`${T}/b.md`, "다른 본문 ".repeat(20));
  try { const b = post(); await until(() => hold.length === 2); hold.forEach((f) => f()); hold = null; await Promise.all([a, b]); assert.equal(posts.length, 2); } finally { fs.writeFileSync(`${T}/b.md`, "본문 ".repeat(20)); }
});
test("적어 둔 파일에 열쇠와 글 내용이 안 남는다", async () => {
  start(); cut = true; await post(); const d = `${T}/.nodak/sent-posts`, all = fs.readdirSync(d).map((f) => f + fs.readFileSync(`${d}/${f}`, "utf8")).join("\n"); assert.ok(all && !/dk_|본문|제목/.test(all));
});
test("답이 끊긴 사이 같은 제목의 다른 글이 생겼어도, 다시 돌리면 앞서 보낸 그 글 주소로 답한다", async () => {
  start(); cut = true; await post(); cut = false; posts.unshift({ slug: "other-abc", title: "제목입니다", category: "업무 자동화", tags: [], status: "published", created_at: new Date().toISOString() });
  const r = await post(); assert.equal(r.code, 0, r.o); assert.match(r.o, /p1-abc/); assert.equal(posts.length, 2);
});

// 그림 — 대표 그림 c.png · 본문 그림 b.png · 봇용 글 그림 t.png
const PICS = ["--cover", "c.png", "--bot-file", "bot.md"];
const withPics = async (f) => {
  for (const x of ["c", "b", "t"]) fs.writeFileSync(`${T}/${x}.png`, `그림 ${x}`);
  fs.writeFileSync(`${T}/b.md`, "본문 ".repeat(20) + "\n![그림](b.png)"); fs.writeFileSync(`${T}/bot.md`, "봇용 ".repeat(20) + "\n![그림](t.png)");
  try { await f(); } finally { fs.writeFileSync(`${T}/b.md`, "본문 ".repeat(20)); }
};
test("답이 끊긴 뒤 그림 내용만 바꾸면 새 번호 — 대표·본문·봇용 그림 모두", () => withPics(async () => {
  for (const x of ["c", "b", "t"]) {
    start(); cut = true; await post(undefined, {}, PICS); cut = false; fs.writeFileSync(`${T}/${x}.png`, `고친 그림 ${x}`);
    const r = await post(undefined, {}, PICS); assert.equal(r.code, 0, r.o); assert.equal(rids.length, 2); assert.notEqual(rids[0], rids[1], `${x}.png`); assert.equal(posts.length, 2);
  }
}));
test("답이 끊긴 뒤 그림이 그대로면 같은 번호 — 파일을 다시 저장해 고친 때만 바뀌어도", () => withPics(async () => {
  start(); cut = true; await post(undefined, {}, PICS); cut = false; for (const x of ["c", "b", "t"]) fs.writeFileSync(`${T}/${x}.png`, `그림 ${x}`);
  const r = await post(undefined, {}, PICS); assert.equal(r.code, 0, r.o); assert.equal(rids.length, 2); assert.equal(rids[0], rids[1]); assert.equal(posts.length, 1);
}));
test("없는 그림·인터넷 그림은 전과 같은 안내로 멈추고 글을 안 보낸다", () => withPics(async () => {
  start(); fs.writeFileSync(`${T}/b.md`, "본문 ".repeat(20) + "\n![그림](none.png)"); let r = await post(); assert.equal(r.code, 1); assert.match(r.o, /그림 .*none\.png 파일이 없어/);
  fs.writeFileSync(`${T}/b.md`, "본문 ".repeat(20) + "\n![그림](https://example.com/a.png)"); r = await post(); assert.equal(r.code, 1); assert.match(r.o, /인터넷 그림 주소가 있어/); assert.equal(rids.length, 0);
}));
test("답이 끊긴 뒤 다시 돌린 것이 거절돼도(400·403·429) 번호가 남아 글은 하나, 지워진 글(409)이면 다음엔 새 번호", async () => {
  for (const code of [400, 403, 429]) { start(); cut = true; await post(); cut = false; deny = code; assert.equal((await post()).code, 1); deny = 0; const r = await post(); assert.equal(r.code, 0, r.o); assert.equal(new Set(rids).size, 1, String(code)); assert.equal(posts.length, 1); }
  start(); cut = true; await post(); cut = false; deny = 409; await post(); deny = 0; await post(); assert.equal(rids[0], rids[1]); assert.notEqual(rids[1], rids[2]);
});
