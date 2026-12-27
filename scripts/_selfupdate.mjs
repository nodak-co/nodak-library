// 스킬 저절로 최신 유지 — case.mjs·sessions.mjs가 맨 처음 부른다. 한 시간에 한 번 확인.
// 이 폴더가 nodak-co/nodak-library 를 git clone 한 것일 때만 움직인다 (다른 데 복사한 판·개발본은 그대로).
//   - 새 커밋이 있고 내가 고친 파일이 없으면 → git pull --ff-only 로 받고, 같은 명령을 새 스크립트로 다시 돌린다
//   - 고친 파일이 있으면 → 덮어쓰지 않고 새 버전이 있다는 한 줄만 찍는다
// 끄려면 LIBRARY_AUTO_UPDATE=0
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STAMP = join(ROOT, ".update-check");
const HOUR = 3600e3;
const git = (...a) => spawnSync("git", ["-C", ROOT, ...a], { encoding: "utf8", timeout: 20e3, stdio: ["ignore", "pipe", "pipe"] });

export async function selfUpdate({ force = false } = {}) {
  if (process.env.LIBRARY_UPDATED) return "latest"; // 방금 받고 다시 도는 중
  if (process.env.LIBRARY_AUTO_UPDATE === "0") return "skip";
  if (!existsSync(join(ROOT, ".git"))) return "skip";
  const origin = git("remote", "get-url", "origin").stdout || "";
  if (!/nodak-co\/nodak-library(\.git)?\s*$/.test(origin.trim())) return "skip";
  let stamp = {};
  try { stamp = JSON.parse(readFileSync(STAMP, "utf8")); } catch {}
  if (!force && Date.now() - (stamp.at || 0) < HOUR) return "skip";
  try { writeFileSync(STAMP, JSON.stringify({ at: Date.now() })); } catch {}

  if (git("fetch", "-q", "origin", "main").status !== 0) return "offline"; // 인터넷이 안 되면 지금 버전으로
  const behind = Number((git("rev-list", "--count", "HEAD..origin/main").stdout || "0").trim());
  if (!behind) return "latest";
  const dirty = (git("status", "--porcelain", "--untracked-files=no").stdout || "").trim();
  if (dirty) {
    console.error(`ℹ️ 사례글 스킬 새 버전이 있어. 스킬 파일을 고친 데가 있어서 자동으로 덮어쓰지 않았어. 받으려면: git -C ${ROOT} pull`);
    return "custom";
  }
  const before = git("rev-parse", "HEAD:SKILL.md").stdout.trim();
  const pull = git("pull", "-q", "--ff-only", "origin", "main");
  if (pull.status !== 0) {
    try { writeFileSync(STAMP, JSON.stringify({ at: Date.now() + 23 * HOUR })); } catch {}
    console.error(`⚠️ 자동 업데이트를 못 했어 (${(pull.stderr || "").trim().split("\n").pop()}). 지금 버전으로 계속할게. 직접 받으려면: git -C ${ROOT} pull`);
    return "failed";
  }
  const skillChanged = git("rev-parse", "HEAD:SKILL.md").stdout.trim() !== before;
  console.error(`✅ 사례글 스킬 새 버전 받았어.${skillChanged ? ` SKILL.md가 바뀌었으니 ${join(ROOT, "SKILL.md")} 를 다시 읽고 그대로 따라 해.` : ""}`);
  const again = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, LIBRARY_UPDATED: "1", LIBRARY_STARTED_AT: String(Date.now() - process.uptime() * 1000) } });
  process.exit(again.status ?? 1);
}
