#!/usr/bin/env node
/* ============================================================================
 * tools/smoke.js - headless UI smoke test
 * ----------------------------------------------------------------------------
 * Loads the real page scripts against a minimal DOM shim (tools/domshim.js) and
 * drives the app: every view renders, every one of the 96 challenges opens, its
 * artifact renders, the stored answer is accepted, the solved panel appears, and
 * the hint / writeup / generator flows work.
 *
 *   node tools/smoke.js
 *
 * Exits 1 on any failure so it can sit next to tools/verify.js in CI.
 * ==========================================================================*/
"use strict";
const fs = require("fs");
const path = require("path");
const shim = require("./domshim.js");

const ROOT = path.join(__dirname, "..");
const errors = [];
let checks = 0;
function ok(label, cond, extra) {
  checks++;
  if (cond !== true) errors.push(label + (extra !== undefined ? " | " + JSON.stringify(extra).slice(0, 160) : ""));
}
function step(label, fn) {
  try { return fn(); }
  catch (e) {
    errors.push("THROW " + label + ": " + (e && e.message ? e.message : e));
    return null;
  }
}

/* ------------------------------------------------------- load page scripts */
const dataDir = path.join(ROOT, "assets/js/data");
// vfs.js must load first: the Linux and CASE-003 challenges read CTF.VFS_VIEWS at registration time
const dataFiles = ["vfs.js"].concat(
  fs.readdirSync(dataDir).filter((f) => f.endsWith(".js") && f !== "vfs.js").sort()
).map((f) => "assets/js/data/" + f);

const SCRIPTS = [
  "assets/js/challenges.js",
  "assets/js/artifacts.js"
].concat(dataFiles, [
  "assets/js/renderer.js",
  "assets/js/weblab.js",
  "assets/js/terminal.js",
  "assets/js/state.js",
  "assets/js/generator.js",
  "assets/js/app.js",
  "assets/js/login.js",
  "assets/js/admin.js"
]);
SCRIPTS.forEach((rel) => {
  // eslint-disable-next-line no-eval
  eval(fs.readFileSync(path.join(ROOT, rel), "utf8"));
});
const CTF = global.CTF;

/* ------------------------------------------------------------- dom helpers */
const view = shim.document.querySelector("#view");
function walk(node, fn) {
  if (!node) return;
  fn(node);
  (node.children || []).forEach((c) => walk(c, fn));
}
function findAll(pred) {
  const out = [];
  walk(view, (n) => { if (pred(n)) out.push(n); });
  return out;
}
function byClass(cls) { return findAll((n) => String(n.className || "").split(/\s+/).includes(cls)); }
function byText(text) { return findAll((n) => n.textContent === text && n.tagName === "BUTTON"); }
function byTextIn(root, text) {
  const out = [];
  walk(root, (n) => { if (n.textContent === text && n.tagName === "BUTTON") out.push(n); });
  return out;
}
function click(node) { node.dispatchEvent({ type: "click", target: node, preventDefault() { } }); }
function type(node, value, key) {
  node.value = value;
  node.dispatchEvent({ type: "keydown", key: key || "Enter", target: node, preventDefault() { } });
}
function textOf(root) {
  let s = "";
  walk(root, (n) => { if (n._text !== undefined) s += n._text + "\n"; });
  return s;
}

/* ------------------------------------------------------------ sanity: boot */
ok("engine loaded", typeof CTF === "object");
ok("database size", CTF.DB.length >= 96, CTF.DB.length);
ok("app booted", typeof CTF.render === "function" && typeof CTF.go === "function");
ok("hud rendered", shim.document.querySelector("#hud-level").textContent.indexOf("LEVEL") === 0,
  shim.document.querySelector("#hud-level").textContent);

/* ------------------------------------------------------------- view render */
["dashboard", "challenges", "campaigns", "badges", "progress", "practice", "about"].forEach((v) => {
  step("view:" + v, () => {
    CTF.go(v);
    ok("view " + v + " produced content", textOf(view).length > 40, textOf(view).slice(0, 80));
  });
});
step("view:campaign detail", () => {
  CTF.go("campaign", "CASE-003");
  ok("campaign detail lists 5 stages", byClass("stage-row").length === 5, byClass("stage-row").length);
});
step("view:challenges filter", () => {
  CTF.go("challenges");
  const before = byClass("challenge-card").length;
  CTF.ui.filters.category = "Steganography";
  CTF.go("challenges");
  const after = byClass("challenge-card").length;
  ok("category filter narrows the list", after < before && after === 5, { before, after });
  CTF.ui.filters.category = "ALL";
  CTF.ui.filters.query = "vigenere";
  CTF.go("challenges");
  ok("search finds something", byClass("challenge-card").length >= 1, byClass("challenge-card").length);
  CTF.ui.filters.query = "";
});

/* ------------------------------------------- every challenge: open + solve */
const CODE_SOLUTIONS = {
  "CODE-001": "function sumEven(numbers) {\n  let total = 0;\n  for (const n of numbers) if (n % 2 === 0) total += n;\n  return total;\n}",
  "CODE-002": "function maxOf(numbers) {\n  if (!numbers.length) return null;\n  let best = numbers[0];\n  for (const n of numbers) if (n > best) best = n;\n  return best;\n}"
};

CTF.resetState();
let solvedCount = 0;
CTF.DB.forEach((c) => {
  step("open:" + c.id, () => {
    CTF.openChallenge(c, false);
    ok(c.id + ": artifact rendered", byClass("artifact").length >= 1 || byClass("terminal").length >= 1 || byClass("lab-card").length >= 1,
      textOf(view).slice(0, 60));
    ok(c.id + ": objective shown", textOf(view).indexOf("LEARNING OBJECTIVE") >= 0);

    const input = byClass("answer-input")[0] || byClass("code-input")[0];
    ok(c.id + ": answer input present", !!input);
    if (!input) return;
    const submit = byText("SUBMIT ANSWER")[0] || byText("RUN TESTS + SUBMIT")[0];
    ok(c.id + ": submit button present", !!submit);
    if (!submit) return;

    // a wrong answer must be rejected
    input.value = "FLAG{definitely_not_it}";
    click(submit);
    ok(c.id + ": rejects a wrong answer", byClass("bad-line").length >= 1 || (c.answer && c.answer.type === "code"),
      byClass("bad-line").length);

    // the stored answer must be accepted
    const solution = c.answer && c.answer.type === "code" ? CODE_SOLUTIONS[c.id] : c.flag;
    if (!solution) { errors.push(c.id + ": no solution available for smoke test"); return; }
    input.value = solution;
    click(submit);
    const box = byClass("ascii-box")[0];
    ok(c.id + ": solved box rendered", !!box);
    if (box) {
      const t = box.textContent;
      ok(c.id + ": box says CHALLENGE SOLVED", t.indexOf("CHALLENGE SOLVED") >= 0, t.slice(0, 60));
      ok(c.id + ": box says FLAG ACCEPTED", t.indexOf("FLAG ACCEPTED") >= 0);
      ok(c.id + ": box shows XP", /\+\d+ XP/.test(t), t.slice(0, 120));
      ok(c.id + ": box shows POINTS", /\+\d+ POINTS/.test(t), t.slice(0, 120));
      ok(c.id + ": box lists skills", t.indexOf("SKILLS:") >= 0);
      solvedCount++;
    }
    ok(c.id + ": action buttons", byText("VIEW WRITEUP").length >= 1 && byText("NEXT CHALLENGE").length >= 1 && byText("BACK TO CTF").length >= 1);

    // writeup unlocks after solving
    click(byText("VIEW WRITEUP")[0]);
    ok(c.id + ": writeup visible after solve", textOf(view).indexOf("REFERENCE WRITEUP") >= 0);
  });
});
ok("every challenge solvable through the UI", solvedCount === CTF.DB.length, { solvedCount, total: CTF.DB.length });

/* ------------------------------------------------------ hint penalty flow */
CTF.resetState();
step("hints", () => {
  const c = CTF.byId("CRYPTO-001");
  CTF.openChallenge(c, false);
  const hintButtons = findAll((n) => n.tagName === "BUTTON" && /^HINT \d/.test(n.textContent));
  ok("three hint buttons", hintButtons.length === 3, hintButtons.length);
  shim.dialogs.confirm = false;
  click(hintButtons[0]);
  ok("hint refused when the learner cancels", byClass("hint-body").filter((h) => h.style.display !== "none").length === 0);
  shim.dialogs.confirm = true;
  click(hintButtons[0]);
  ok("hint 1 revealed", byClass("hint-body").length >= 1);
  ok("hint 1 is free", textOf(view).indexOf("points if solved now: " + c.points) >= 0, textOf(view).slice(-200));
  click(hintButtons[1]);
  const expected2 = Math.round(c.points * 0.9);
  ok("hint 2 costs 10%", textOf(view).indexOf("points if solved now: " + expected2) >= 0, expected2);
  click(hintButtons[2]);
  const expected3 = Math.round(c.points * 0.75);
  ok("hint 3 costs 25%", textOf(view).indexOf("points if solved now: " + expected3) >= 0, expected3);
  const input = byClass("answer-input")[0];
  input.value = c.flag;
  click(byText("SUBMIT ANSWER")[0]);
  const state = CTF.getState();
  ok("award reflects the hint penalty", state.solved[c.id].points === expected3, state.solved[c.id]);
  ok("hintsUsed recorded", state.solved[c.id].hintsUsed === 3, state.solved[c.id].hintsUsed);
  ok("no perfect bonus after hints", state.solved[c.id].perfect === false);
});

/* ----------------------------------------------------------- terminal flow */
CTF.resetState();
step("terminal", () => {
  const c = CTF.byId("LINUX-001");
  CTF.openChallenge(c, false);
  const term = byClass("terminal")[0];
  ok("terminal rendered", !!term);
  if (!term) return;
  const input = byClass("terminal-input")[0];
  ok("terminal input present", !!input);
  type(input, "help");
  ok("help lists commands", textOf(view).indexOf("available commands") >= 0);
  type(input, "pwd");
  ok("pwd works", textOf(view).indexOf("/") >= 0);
  type(input, "ls -la /");
  ok("ls works", textOf(view).indexOf("etc") >= 0 || textOf(view).indexOf("home") >= 0);
  type(input, "cat " + (CTF.VFS_VIEWS["LINUX-001"].hintPath || "/etc/hostname"));
  ok("cat hint path produced output", textOf(view).length > 10);
  const solvedNow = (() => {
    const box = byClass("answer-input")[0];
    box.value = c.flag;
    click(byText("SUBMIT ANSWER")[0]);
    return byClass("ascii-box").length >= 1;
  })();
  ok("linux challenge still solvable with the terminal mounted", solvedNow);
});
step("terminal permissions", () => {
  const c = CTF.byId("LINUX-004");
  CTF.openChallenge(c, false);
  const input = byClass("terminal-input")[0];
  if (!input) { errors.push("LINUX-004 has no terminal"); return; }
  type(input, "cat /etc/nullpoint/daemon.conf");
  ok("permission denied for analyst", textOf(view).indexOf("Permission denied") >= 0);
  type(input, "sudo cat /etc/nullpoint/daemon.conf");
  ok("sudo works inside the simulation", textOf(view).indexOf("REBUILD_KEY=7F3A9C") >= 0 || textOf(view).indexOf("daemon_user") >= 0,
    textOf(view).slice(-200));
});

/* --------------------------------------------------------------- generator */
CTF.resetState();
step("generator", () => {
  CTF.go("practice");
  ok("practice view renders", textOf(view).indexOf("PRACTICE GENERATOR") >= 0);
  let generated = 0, accepted = 0;
  CTF.GENERATOR_CATEGORIES.forEach((cat) => {
    ["Beginner", "Easy", "Medium", "Hard", "Expert"].forEach((diff) => {
      const c = CTF.generateChallenge({ category: cat, difficulty: diff, seed: CTF.hashString(cat + diff) });
      if (!c) { errors.push("generator returned null for " + cat + "/" + diff); return; }
      generated++;
      CTF.openChallenge(c, true);
      ok(cat + "/" + diff + ": artifact rendered", byClass("artifact").length >= 1 || byClass("terminal").length >= 1);
      const isCode = c.answer && c.answer.type === "code";
      const input = byClass(isCode ? "code-input" : "answer-input")[0];
      if (!input) { errors.push(cat + "/" + diff + ": no input"); return; }
      if (isCode) {
        const solutions = {
          sumEven: "function sumEven(numbers){let t=0;for(const n of numbers) if(n%2===0) t+=n;return t;}",
          countVowels: "function countVowels(text){return (String(text).toLowerCase().match(/[aeiou]/g)||[]).length;}",
          maxRun: "function maxRun(numbers){let best=0,cur=0;numbers.forEach(function(n,i){cur=(i&&n>numbers[i-1])?cur+1:1;if(cur>best)best=cur;});return best;}",
          fizzCount: "function fizzCount(n){let c=0;for(let i=1;i<=n;i++) if(i%3===0||i%5===0) c++;return c;}"
        };
        const name = (c.data.code.match(/function (\w+)/) || [])[1];
        input.value = solutions[name] || "";
      } else {
        // the generated flag is always an accepted answer for text items
        const expects = Array.isArray(c.answer.expects) ? c.answer.expects : [c.answer.expects];
        input.value = String(expects[0]);
      }
      const submit = byText(isCode ? "RUN TESTS + SUBMIT" : "SUBMIT ANSWER")[0];
      click(submit);
      if (byClass("ascii-box").length >= 1) accepted++;
      else errors.push(cat + "/" + diff + ": generated answer rejected (" + String(input.value).slice(0, 40) + ")");
    });
  });
  ok("generator produced items for every category/difficulty", generated === CTF.GENERATOR_CATEGORIES.length * 5, generated);
  ok("every generated item is solvable", accepted === generated, { accepted, generated });
  const st = CTF.getState();
  ok("practice awards XP", st.xp > 0, st.xp);
  ok("practice does not inflate database points", st.points === 0, st.points);
  ok("practice solves counted", (st.generatorSolved || 0) === generated, st.generatorSolved);
  ok("generator badge evaluates", typeof CTF.badgeProgress("GENERATOR_ADEPT").have === "number");
});

/* ----------------------------------------------------------- daily/random */
step("daily and random", () => {
  CTF.resetState();
  const d1 = CTF.dailyChallenge();
  const d2 = CTF.dailyChallenge();
  ok("daily is stable inside a day", d1.id === d2.id, [d1.id, d2.id]);
  const other = CTF.dailyChallenge("2026-01-01");
  ok("daily varies by date", !!other.id);
  const r = CTF.randomChallenge({});
  ok("random returns a challenge", !!r);
  CTF.openChallenge(d1, false);
  const input = byClass("answer-input")[0] || byClass("code-input")[0];
  if (input && !(d1.answer && d1.answer.type === "code")) {
    input.value = d1.flag;
    click(byText("SUBMIT ANSWER")[0]);
    ok("daily solve marks the day done", CTF.dailyIsDone() === true);
  }
});

/* ------------------------------------------------- persistence round trip */
step("persistence", () => {
  const snapshot = CTF.exportState();
  const solvedBefore = CTF.solvedIds().length;
  CTF.resetState();
  ok("reset clears progress", CTF.solvedIds().length === 0);
  CTF.importState(snapshot);
  ok("import restores progress", CTF.solvedIds().length === solvedBefore, { solvedBefore, after: CTF.solvedIds().length });
  CTF.setWriteup("CRYPTO-001", "notes for the smoke test");
  ok("writeup stored", CTF.getWriteup("CRYPTO-001").indexOf("smoke test") >= 0);
  const again = JSON.parse(CTF.exportState());
  ok("writeup exported", again.writeups && again.writeups["CRYPTO-001"].indexOf("smoke test") >= 0);
});

/* ------------------------------------------------------------------ auth */
step("auth: register, login, guest, logout, per-account progress", () => {
  ok("CTF.auth exposed", CTF.auth && typeof CTF.auth.login === "function");
  ok("CTF.setUser exposed", typeof CTF.setUser === "function" && typeof CTF.activeUser === "function");

  // SHA-256 test vectors (guards the hand-rolled digest in login.js)
  ok("sha256('') vector",
    CTF.auth.sha256("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    CTF.auth.sha256(""));
  ok("sha256('abc') vector",
    CTF.auth.sha256("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    CTF.auth.sha256("abc"));
  ok("sha256(448-bit) vector",
    CTF.auth.sha256("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq") ===
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    CTF.auth.sha256("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"));

  CTF.resetState();
  const A = "smoke_user_a";

  let r = CTF.auth.register(A, "secret123");
  ok("register succeeds and signs in", r.ok === true && CTF.auth.current() === A, r);
  ok("register rejects duplicate", CTF.auth.register(A, "x1234").ok === false);
  ok("register rejects reserved guest", CTF.auth.register("guest", "x1234").ok === false);
  ok("register rejects short username", CTF.auth.register("ab", "x1234").ok === false);
  ok("register rejects weak password", CTF.auth.register("smoke_user_b", "abc").ok === false);
  ok("wrong password rejected", CTF.auth.login(A, "wrongpass").ok === false);
  ok("login succeeds", CTF.auth.login(A, "secret123").ok === true);
  ok("active user set after login", CTF.activeUser() === A, CTF.activeUser());

  // progress isolation: work saved under A must not leak into guest
  CTF.getState().xp = 777;
  CTF.saveState();

  CTF.auth.logout();
  ok("logout clears session", CTF.auth.current() === null);
  ok("logout returns to pre-login namespace", CTF.activeUser() === null, CTF.activeUser());

  r = CTF.auth.guest();
  ok("guest enters in one click", r.ok === true && CTF.auth.current() === "guest", r);
  ok("guest gets fresh progress", CTF.getState().xp !== 777, CTF.getState().xp);

  CTF.auth.logout();
  r = CTF.auth.login(A, "secret123");
  ok("relogin restores account progress", r.ok === true && CTF.getState().xp === 777, CTF.getState().xp);

  // gate + chip wiring (domshim returns stable stubs for these selectors)
  ok("auth screen hidden after sign-in", shim.document.querySelector("#auth-screen").hidden === true);
  ok("user chip visible after sign-in", shim.document.querySelector("#topbar-user").hidden === false);
  ok("chip shows the account name",
    shim.document.querySelector("#who-am-i").textContent === A,
    shim.document.querySelector("#who-am-i").textContent);

  CTF.auth.logout();
  ok("gate reappears after logout", shim.document.querySelector("#auth-screen").hidden === false);

  // server (PHP) session mode: index.php injects window.__CTF_PHP__
  ok("useServerSession exposed", typeof CTF.auth.useServerSession === "function");
  const applied = CTF.auth.useServerSession({
    name: "php_user",
    display: "php_user#4f2a",
    logoutUrl: "index.php?action=logout"
  });
  ok("server session applied", applied === true);
  ok("server session namespaces progress", CTF.activeUser() === "php_user", CTF.activeUser());
  ok("chip shows the session display name",
    shim.document.querySelector("#who-am-i").textContent === "php_user#4f2a",
    shim.document.querySelector("#who-am-i").textContent);
  ok("gate stays hidden under server session", shim.document.querySelector("#auth-screen").hidden === true);
  ok("server session rejected without name",
    CTF.auth.useServerSession({ display: "orphan" }) === false);

  CTF.auth.logout();
});

/* ------------------------------------------------------- guided learning path */
step("guided learning path data", () => {
  ok("LEARNING_CATEGORIES has 6 categories", CTF.LEARNING_CATEGORIES.length === 6, CTF.LEARNING_CATEGORIES.length);
  ok("LEARNING_TOTAL missions >= 12", CTF.LEARNING_TOTAL >= 12, CTF.LEARNING_TOTAL);
  ok("LEARNING_BY_ID index built", Object.keys(CTF.LEARNING_BY_ID).length === CTF.LEARNING_TOTAL);
  ok("every mission has hints array", CTF.LEARNING_MISSIONS.every((m) => Array.isArray(m.hints) && m.hints.length === 3));
  ok("every mission has answer+flag", CTF.LEARNING_MISSIONS.every((m) => m.answer && m.flag));
  ok("every mission has explanation+xp", CTF.LEARNING_MISSIONS.every((m) => m.explanation && m.xp > 0));
  ok("LP badges registered", CTF.BADGES.filter((b) => /^LP_/.test(b.id)).length >= 5);
});

step("learning path rendering + flow", () => {
  // fresh state for deterministic flow
  CTF.resetState();
  CTF.go("learning");
  ok("learning view renders category panels", byClass("learning-category").length === 6, byClass("learning-category").length);
  ok("first category unlocked", byClass("learning-category").length >= 1);

  // mission 1 is available
  const m1 = CTF.LEARNING_BY_ID["lp-cf-1"];
  ok("first mission available", CTF.missionStatus(m1) === "available", CTF.missionStatus(m1));
  ok("second mission locked until first done", CTF.missionStatus(CTF.LEARNING_BY_ID["lp-cf-2"]) === "locked");

  // open mission view and submit correct flag
  CTF.go("mission", m1.id);
  const ansInput = findAll((n) => n.tagName === "TEXTAREA" && String(n.className || "").indexOf("answer-input") >= 0)[0];
  ok("mission answer input exists", !!ansInput);
  if (ansInput) {
    type(ansInput, m1.flag);
    const submitBtn = byText("SUBMIT ANSWER")[0];
    click(submitBtn);
    ok("mission 1 flag accepted", CTF.isMissionDone(m1.id) === true);
  }

  // XP awarded
  const st = CTF.getState();
  ok("mission XP awarded to state", st.xp >= m1.xp, st.xp);

  // next mission now unlocked
  const m2 = CTF.LEARNING_BY_ID["lp-cf-2"];
  ok("second mission available after first done", CTF.missionStatus(m2) === "available", CTF.missionStatus(m2));

  // invalid flag rejected
  CTF.go("mission", m2.id);
  const ans2 = findAll((n) => n.tagName === "TEXTAREA" && String(n.className || "").indexOf("answer-input") >= 0)[0];
  if (ans2) {
    type(ans2, "flag{wrong_answer_here}");
    click(byText("SUBMIT ANSWER")[0]);
    ok("wrong flag rejected", CTF.isMissionDone(m2.id) === false);
  }

  // correct flag
  if (ans2) {
    type(ans2, m2.flag);
    click(byText("SUBMIT ANSWER")[0]);
    ok("mission 2 completed with correct flag", CTF.isMissionDone(m2.id) === true);
  }

  // badge awarded on mission 3
  const m3 = CTF.LEARNING_BY_ID["lp-cf-3"];
  CTF.go("mission", m3.id);
  const ans3 = findAll((n) => n.tagName === "TEXTAREA" && String(n.className || "").indexOf("answer-input") >= 0)[0];
  if (ans3) {
    type(ans3, m3.flag);
    click(byText("SUBMIT ANSWER")[0]);
    ok("mission 3 badge awarded", !!CTF.getState().badges[m3.badge], m3.badge);
  }

  // category completion unlocks next category
  ok("CTF Fundamentals complete unlocks Linux", CTF.categoryUnlocked("Linux & Terminal"));

  // persistence: missions saved to state.missions
  ok("missions persisted in state", Object.keys(CTF.getState().missions).length >= 3, Object.keys(CTF.getState().missions).length);
});

step("learning path export / import", () => {
  const exported = CTF.exportState();
  const parsed = JSON.parse(exported);
  ok("export includes missions", parsed.missions && Object.keys(parsed.missions).length >= 3);

  // wipe then import to prove round-trip
  CTF.resetState();
  ok("reset clears missions", Object.keys(CTF.getState().missions).length === 0);
  CTF.importState(exported);
  ok("import restores missions", Object.keys(CTF.getState().missions).length >= 3, Object.keys(CTF.getState().missions).length);
  ok("import restores mission completion", CTF.isMissionDone("lp-cf-1") === true);
});

/* --------------------------------------------------------- first-run guide */
step("first-run lab guide", () => {
  // close any guide overlay left open by earlier steps (e.g. guest sign-in)
  CTF.closeGuide(true);
  // clear any active account from earlier steps so we start unsigned
  CTF.setUser(null);
  CTF.resetState();
  // guide must not show before sign-in
  CTF.render();
  ok("guide hidden before sign-in", !shim.document.body.querySelector(".guide-overlay"));

  // new user signs in -> guide shows automatically
  CTF.setUser("guide-test-user");
  CTF.render();
  ok("guide shows for new user", !!shim.document.body.querySelector(".guide-overlay"));

  // first step content teaches how the lab works
  const step0 = shim.document.body.querySelector(".guide-overlay");
  const t0 = textOf(step0);
  ok("guide step 1 welcomes + explains the lab", t0.indexOf("WELCOME TO THE LAB") >= 0 && t0.indexOf("simulation") >= 0, t0.slice(0, 60));

  // walk through all steps with NEXT, last step shows GOT IT
  let ov = shim.document.body.querySelector(".guide-overlay");
  for (let i = 0; i < 4; i++) {
    const next = byTextIn(ov, "NEXT")[0];
    if (next) { click(next); ov = shim.document.body.querySelector(".guide-overlay"); }
  }
  ok("guide reaches last step with GOT IT", !!byTextIn(ov, "GOT IT")[0]);

  // GOT IT dismisses and remembers
  click(byTextIn(ov, "GOT IT")[0]);
  ok("guide closes on GOT IT", !shim.document.body.querySelector(".guide-overlay"));
  ok("guideDone persisted", CTF.getState().guideDone === true);

  // not re-shown after completion
  CTF.render();
  ok("guide not re-shown after done", !shim.document.body.querySelector(".guide-overlay"));

  // can be reopened via the guide API (GUIDE button uses the same function)
  CTF.showGuide();
  ok("guide reopens via showGuide", !!shim.document.body.querySelector(".guide-overlay"));
  const skip = byTextIn(shim.document.body.querySelector(".guide-overlay"), "SKIP")[0];
  click(skip);
  ok("SKIP closes guide", !shim.document.body.querySelector(".guide-overlay"));
  ok("guideDone still true after skip", CTF.getState().guideDone === true);
});

/* ----------------------------------------------------------- admin console */
step("admin console: auth, monitoring, challenge authoring", () => {
  // admin console is a separate page: make sure its root node exists
  if (!shim.document.getElementById("admin-root")) {
    const adminRoot = shim.document.createElement("div");
    adminRoot.id = "admin-root";
    shim.document.body.appendChild(adminRoot);
  }

  // ── admin auth ──
  ok("admin not set up yet", CTF.admin.isAdmin() === false);
  CTF.admin.logoutAdmin();
  const setup = CTF.admin.setupAdmin("root", "adminpass1");
  ok("admin setup ok", setup.ok === true, setup);
  ok("admin session set after setup", CTF.admin.isAdmin() === true);
  ok("setup rejects short password", CTF.admin.setupAdmin("x", "123").ok === false);

  CTF.admin.logoutAdmin();
  ok("logout clears session", CTF.admin.isAdmin() === false);
  ok("login wrong password rejected", CTF.admin.loginAdmin("root", "nope").ok === false);
  ok("login unknown admin rejected", CTF.admin.loginAdmin("ghost", "x").ok === false);
  const login = CTF.admin.loginAdmin("root", "adminpass1");
  ok("admin login ok", login.ok === true && CTF.admin.isAdmin() === true);

  // ── account monitoring ──
  CTF.auth.register("admin-probe-1", "pass1234");
  shim.localStorage.setItem(
    CTF.progressKeyFor("admin-probe-1"),
    JSON.stringify({
      xp: 250, points: 100,
      solved: { "CRYPTO-001": { at: "2026-12-01T00:00:00Z" } },
      badges: { "FIRST_SOLVE": { at: "2026-12-01T00:00:00Z" } },
      sessions: 3,
      lastPlayed: new Date().toISOString()
    })
  );
  CTF.auth.guest();
  shim.localStorage.setItem(
    CTF.progressKeyFor("guest"),
    JSON.stringify({ xp: 0, points: 0, solved: {}, badges: {}, sessions: 1, lastPlayed: "2026-01-01T00:00:00Z" })
  );

  const rows = CTF.admin.accountRows();
  const probe = rows.find((r) => r.name === "admin-probe-1");
  ok("account monitor lists accounts", rows.length >= 1, rows.length);
  ok("account stats read from progress", probe && probe.xp === 250 && probe.solved === 1, probe && { xp: probe.xp, solved: probe.solved });
  ok("account level computed", probe && probe.level === 2, probe && probe.level);
  ok("recent account flagged active", probe && probe.active === true, probe && probe.active);
  const guest = rows.find((r) => r.name === "guest");
  ok("guest account listed with flag", guest && guest.guest === true, guest && guest.guest);
  ok("stale account flagged idle", guest && guest.active === false, guest && guest.active);

  // ── challenge authoring ──
  CTF.resetAdminChallenges();
  const before = CTF.DB.length;
  const added = CTF.addAdminChallenge({
    title: "Admin Smoke Question",
    category: "Cryptography",
    difficulty: "Easy",
    flag: "CTF{admin_smoke}",
    objective: "Solve the smoke question.",
    hints: ["hint one", "hint two"],
    data: { artifact: "text", text: "EVIDENCE TEXT FOR SMOKE" }
  });
  ok("addAdminChallenge ok", added.ok === true, added);
  ok("invalid category rejected", CTF.addAdminChallenge({ title: "x", category: "Nope", difficulty: "Easy", flag: "f" }).ok === false);
  ok("invalid difficulty rejected", CTF.addAdminChallenge({ title: "x", category: "Cryptography", difficulty: "Nope", flag: "f" }).ok === false);
  ok("missing flag rejected", CTF.addAdminChallenge({ title: "x", category: "Cryptography", difficulty: "Easy" }).ok === false);

  const count = CTF.loadAdminChallenges();
  ok("loadAdminChallenges merges into DB", count === 1 && CTF.DB.length === before + 1, { count, before, now: CTF.DB.length });
  const authored = CTF.byId(added.id);
  ok("admin challenge resolvable in DB", !!authored && authored.title === "Admin Smoke Question");
  ok("admin challenge keeps category + difficulty", authored && authored.category === "Cryptography" && authored.difficulty === "Easy");
  ok("admin challenge keeps evidence text", authored && authored.data.text === "EVIDENCE TEXT FOR SMOKE");

  // client integration: the question shows up in the challenges view
  CTF.go("challenges");
  ok("admin question visible in client challenges view", textOf(view).indexOf("Admin Smoke Question") !== -1);

  // duplicate id rejected
  ok("duplicate challenge id rejected", CTF.addAdminChallenge({ id: added.id, title: "Dup", category: "Cryptography", difficulty: "Easy", flag: "f" }).ok === false);

  // delete
  ok("removeAdminChallenge ok", CTF.removeAdminChallenge(added.id) === true);
  ok("removed challenge gone from DB", !CTF.byId(added.id));
  ok("removeAdminChallenge unknown id false", CTF.removeAdminChallenge("ADM-999") === false);

  // ── console rendering ──
  CTF.admin.render();
  const authText = textOf(shim.document.getElementById("admin-root"));
  ok("admin renders auth screen when signed out", authText.indexOf("ADMIN") !== -1);
  CTF.admin.loginAdmin("root", "adminpass1");
  CTF.admin.render();
  const shellText = textOf(shim.document.getElementById("admin-root"));
  ok("admin renders console shell after login", shellText.indexOf("ADMIN CONSOLE") !== -1);
  ok("admin console has nav areas", shellText.indexOf("DASHBOARD") !== -1 && shellText.indexOf("ACCOUNTS") !== -1 && shellText.indexOf("QUESTIONS") !== -1);
  CTF.admin.logoutAdmin();
});

/* ------------------------------------------------------------- safety rule */
step("no innerHTML anywhere in app code", () => {
  const files = ["renderer.js", "weblab.js", "terminal.js", "app.js", "state.js", "generator.js", "login.js"];
  files.forEach((f) => {
    const src = fs.readFileSync(path.join(ROOT, "assets/js/" + f), "utf8");
    const hits = src.split("\n").filter((l) => /\.innerHTML\s*=/.test(l) && !/throw|SAFETY|never/.test(l));
    ok(f + ": never assigns innerHTML", hits.length === 0, hits.slice(0, 2));
  });
});

/* ------------------------------------------------------------------ report */
console.log("views + challenges exercised: " + (CTF.DB.length + 7));
console.log("checks run                 : " + checks);
if (errors.length) {
  console.log("\nFAILURES (" + errors.length + "):");
  errors.slice(0, 40).forEach((e) => console.log("  x " + e));
  process.exit(1);
}
console.log("SMOKE TEST PASSED \u2713");
