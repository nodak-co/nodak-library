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
let posts = [], cut = false;
const srv = http.createServer((q, s) => {
  let b = "";
  q.on("data", (d) => (b += d)).on("end", () => {
    let out = { posts };
    if (q.method === "POST") {
      const { title, category } = JSON.parse(b), slug = `p${posts.length + 1}-abc`;
      posts.unshift({ slug, title, category, tags: [], status: "published", created_at: new Date().toISOString() });
      if (cut) return q.socket.destroy();
      out = { ok: true, url: `/library/${slug}`, slug };
    }
    s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify(out));
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "once-"));
test.after(() => { srv.close(); fs.rmSync(T, { recursive: true, force: true }); });
fs.writeFileSync(`${T}/b.md`, "본문 ".repeat(20));
const post = (title = "제목입니다") => new Promise((ok) => {
  const c = spawn("node", [CASE, "post", "--title", title, "--summary", "s", "--category", "업무 자동화", "--body-file", "b.md"], { cwd: T, env: { PATH: process.env.PATH, HOME: T, BOARD_API: `http://127.0.0.1:${srv.address().port}`, VILLAGE_KEY: "dk_" + "a".repeat(32), LIBRARY_AUTO_UPDATE: "0" } });
  let o = ""; c.stdout.on("data", (d) => (o += d)); c.stderr.on("data", (d) => (o += d)); c.on("close", (code) => ok({ code, o }));
});
const start = () => { posts = []; cut = false; fs.rmSync(`${T}/.nodak`, { recursive: true, force: true }); };

test("답이 끊긴 뒤 다시 돌리면 글은 하나", async () => { start(); cut = true; await post(); assert.equal(posts.length, 1); cut = false; const r = await post(); assert.equal(r.code, 0, r.o); assert.equal(posts.length, 1); });
test("제대로 올라간 뒤 같은 제목으로 또 올리면 새 글", async () => { start(); await post(); await post(); assert.equal(posts.length, 2); });
test("전에 쓴 같은 제목 글이 있어도 새 글이 올라가고, 끊긴 뒤에는 또 안 올라간다", async () => { start(); await post(); cut = true; await post(); cut = false; await post(); assert.equal(posts.length, 2); });
test("제목이 다르면 따로 올라간다", async () => { start(); cut = true; await post(); cut = false; await post("다른 제목입니다"); assert.equal(posts.length, 2); });
