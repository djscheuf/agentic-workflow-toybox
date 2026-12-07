import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import { runLoop, resultTokens } from "./loop.mjs";
import { inScope, commitFiles } from "./lib/git.mjs";

const SUITE = "skill/_tests/a.suite.json";
const report = (statuses, tokens = 10) => ({
  suite: SUITE,
  results: { m: { "test-run-tokens": tokens, tests: Object.fromEntries(Object.entries(statuses).map(([k, v]) => [k, { name: k, status: v, pass: v === "pass", score: 1 }])) } },
});

// scripts: one entry per spawn: { result, tokens, baseline, candidate, check, plan, doDone }
async function setup({ scripts, wobbleReports = [], loopOverrides = {}, eddLimits = { max_seconds: 100, max_tokens: 1000 } }) {
  const root = await mkdtemp(join(tmpdir(), "edd-loop-"));
  const write = async (rel, data) => { await mkdir(join(root, rel, ".."), { recursive: true }); await writeFile(join(root, rel), JSON.stringify(data)); };
  await write("edd.json", { skill: "skill", state_root: ".edd", modification_scope: ["skill/"], limits: eddLimits });
  await write("loop.json", { max_iterations: 3, max_total_seconds: 1000, max_total_tokens: 100000, state_root: ".loop", loop_id: "L", ...loopOverrides });
  const spawns = [];
  const commits = [];
  const wobbleRuns = [];
  let n = 0;
  const deps = {
    repoRoot: () => root,
    spawnWorkflow: async ({ configPath, baselineResults }) => {
      const s = scripts[n++];
      const cfg = JSON.parse(await readFile(configPath, "utf8"));
      spawns.push({ runId: cfg.run_id, baselineResults, limits: cfg.limits });
      const dir = `.edd/${cfg.run_id}`;
      const done = s.phases ?? ["inspect", "baseline-eval", "plan", "do", "check"];
      await write(`${dir}/progress.json`, { suite: SUITE, phases: Object.fromEntries(done.map((p) => [p, {}])) });
      if (s.plan) await write(`${dir}/plan.json`, s.plan);
      if (s.check) await write(`${dir}/check.json`, s.check);
      if (s.baseline) await write(`${dir}/baseline.results.json`, s.baseline);
      if (s.candidate) await write(`${dir}/candidate.results.json`, s.candidate);
      if (s.noResult) return;
      await write(`${dir}/result.json`, {
        run_id: cfg.run_id, result: s.result, error: s.error ?? null,
        token_usage: { eval: { baseline: { total_tokens: baselineResults ? 0 : 5 }, candidate: { total_tokens: 5 } }, agents: { plan: { total_tokens: s.tokens ?? 0 } } },
        changes: s.changes ?? [],
        artifacts: { baseline_results: baselineResults ?? `${dir}/baseline.results.json`, candidate_results: `${dir}/candidate.results.json` },
      });
    },
    runWobbleEval: async (_ctx, outRel) => { wobbleRuns.push(outRel); const r = wobbleReports.shift(); await write(outRel, r); return r; },
    commitFiles: async (_root, files, message) => { commits.push({ files, message }); return "sha"; },
  };
  return { root, deps, spawns, commits, wobbleRuns, run: () => runLoop({ eddConfigPath: join(root, "edd.json"), loopConfigPath: join(root, "loop.json") }, deps) };
}

const plan = { decision: "improve_skill", description: "tighten rubric", hypothesized_impact: { explanation: "x" }, intended_files: [] };
const good = (extra = {}) => ({ result: "success", plan, tokens: 20, baseline: report({ t: "fail" }), candidate: report({ t: "pass" }), changes: ["skill/SKILL.md", "other/x.md"], ...extra });

test("inScope matches exact entries and directory prefixes only", () => {
  assert.equal(inScope("skill/a.md", ["skill/"]), true);
  assert.equal(inScope("skill2/a.md", ["skill/"]), false);
  assert.equal(inScope("skill/a.md", ["skill/a.md"]), true);
});

test("inScope rejects traversal, absolute and escaping paths", () => {
  assert.equal(inScope("skill/../other/x.md", ["skill/"]), false);
  assert.equal(inScope("/abs/skill/x.md", ["skill/"]), false);
  assert.equal(inScope("../skill/x.md", ["skill/"]), false);
  assert.equal(inScope("./skill/x.md", ["skill/"]), true);
});

test("commitFiles commits only the given paths, leaving other staged and dirty work alone", async () => {
  const dir = await mkdtemp(join(tmpdir(), "edd-git-"));
  const sh = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
  sh("init", "-q"); sh("config", "user.email", "t@t"); sh("config", "user.name", "t");
  await mkdir(join(dir, "skill"));
  await mkdir(join(dir, "other"));
  await writeFile(join(dir, "skill/a.md"), "1");
  await writeFile(join(dir, "other/b.md"), "1");
  sh("add", "."); sh("commit", "-qm", "init");
  await writeFile(join(dir, "skill/a.md"), "2");
  await writeFile(join(dir, "skill/new.md"), "n");
  await writeFile(join(dir, "other/b.md"), "2");
  await writeFile(join(dir, "other/staged.md"), "s");
  sh("add", "other/staged.md");
  commitFiles(dir, ["skill/a.md", "skill/new.md"], "edd(x): y");
  assert.deepEqual(sh("show", "--name-only", "--format=", "HEAD").split("\n").sort(), ["skill/a.md", "skill/new.md"]);
  assert.match(sh("status", "--porcelain"), /M other\/b\.md/);
  assert.match(sh("status", "--porcelain"), /A  other\/staged\.md/);
});

test("the loop commits only in-scope files from the declared changes", async () => {
  const t = await setup({ scripts: [good({ changes: ["skill/a.md", "skill/../other/x.md", "other/y.md"] })], loopOverrides: { max_iterations: 1 } });
  await t.run();
  assert.deepEqual(t.commits[0].files, ["skill/a.md"]);
});

test("resultTokens sums eval and agent usage", () => {
  assert.equal(resultTokens({ token_usage: { eval: { baseline: { total_tokens: 5 }, candidate: { total_tokens: null } }, agents: { plan: { total_tokens: 7 } } } }), 12);
});

test("rejects configs without per-run limits", async () => {
  const t = await setup({ scripts: [], eddLimits: { max_seconds: 100 } });
  await assert.rejects(t.run(), /max_tokens/);
});

test("success iterations commit scoped files, carry the baseline, and stop at the iteration cap", async () => {
  const t = await setup({ scripts: [good(), good(), good()] });
  const { report: r, exitCode } = await t.run();
  assert.equal(r.termination_reason, "iteration_cap");
  assert.equal(exitCode, 0);
  assert.equal(t.spawns[0].baselineResults ?? null, null);
  assert.equal(t.spawns[1].baselineResults, ".edd/L-r01/candidate.results.json");
  assert.equal(t.spawns[1].limits.max_tokens, 1000);
  assert.deepEqual(t.commits[0], { files: ["skill/SKILL.md"], message: "edd(improve_skill): tighten rubric" });
  assert.equal(r.final_outcome, ".edd/L-r03/candidate.results.json");
  assert.equal(r.totals.iterations, 3);
  assert.equal(r.totals.total_tokens, 30 + 25 + 25);
});

test("no_change terminates the loop without committing", async () => {
  const t = await setup({ scripts: [{ result: "no_change", plan: { ...plan, decision: "no_change" } }] });
  const { report: r } = await t.run();
  assert.equal(r.termination_reason, "no_change");
  assert.equal(t.commits.length, 0);
  assert.equal(r.final_outcome_kind, "baseline");
});

test("neutral runs continue without committing", async () => {
  const t = await setup({ scripts: [good({ result: "neutral" })], loopOverrides: { max_iterations: 1 } });
  const { report: r } = await t.run();
  assert.equal(t.commits.length, 0);
  assert.equal(r.termination_reason, "iteration_cap");
});

test("a reproduced regression punches out with diagnostics", async () => {
  const reg = { result: "failure", plan, check: { outcome: "regressed", regressed_tests: ["t"] }, baseline: report({ t: "pass" }), candidate: report({ t: "fail" }), phases: ["inspect", "baseline-eval", "plan", "do", "check"] };
  const t = await setup({ scripts: [reg], wobbleReports: [report({ t: "fail" }, 7)] });
  const { report: r, exitCode } = await t.run();
  assert.equal(r.termination_reason, "regression");
  assert.equal(exitCode, 1);
  assert.equal(t.commits.length, 0);
  assert.equal(r.problem.run_id, "L-r01");
  assert.equal(r.totals.wobble_tokens, 7);
  assert.match(r.problem.pointers.log, /workflow\.log$/);
});

test("a non-reproduced regression is a wobble: commit with note, continue; repeat wobble commits normally then stops", async () => {
  const reg = () => ({ result: "failure", plan, check: { outcome: "regressed", regressed_tests: ["t"] }, baseline: report({ t: "pass" }), candidate: report({ t: "fail" }), changes: ["skill/SKILL.md"] });
  const t = await setup({ scripts: [reg(), reg()], wobbleReports: [report({ t: "pass" }), report({ t: "pass" })] });
  const { report: r, exitCode } = await t.run();
  assert.equal(t.commits[0].message, "edd(improve_skill): tighten rubric - eval suite wobble detected");
  assert.equal(t.commits[1].message, "edd(improve_skill): tighten rubric");
  assert.equal(t.spawns[1].baselineResults, ".loop/L/wobble/L-r01.results.json");
  assert.equal(r.termination_reason, "wobble_persistent");
  assert.equal(exitCode, 1);
  assert.ok(r.eval_suite_instability.persistent);
});

test("a failed run is retried once, then the loop punches out", async () => {
  const fail = { result: "failure", error: "boom", phases: ["inspect", "baseline-eval", "plan", "do"] };
  const t = await setup({ scripts: [fail, fail] });
  const { report: r } = await t.run();
  assert.equal(r.termination_reason, "persistent_failure");
  assert.equal(t.spawns.length, 2);
  assert.equal(r.problem.skill_files_may_be_mutated, true);
  assert.equal(r.problem.error, "boom");
});

test("a failed run that succeeds on retry continues; pre-do failures keep the carried baseline", async () => {
  const fail = { result: "failure", error: "boom", phases: ["inspect", "baseline-eval"] };
  const t = await setup({ scripts: [good(), fail, good()], loopOverrides: { max_iterations: 2 } });
  await t.run();
  assert.equal(t.spawns[1].baselineResults, ".edd/L-r01/candidate.results.json");
  assert.equal(t.spawns[2].baselineResults, ".edd/L-r01/candidate.results.json");
  assert.equal(t.spawns[2].runId, "L-r02-a2");
});

test("a run with no result.json counts as a failure", async () => {
  const t = await setup({ scripts: [{ noResult: true }, { noResult: true }] });
  const { report: r } = await t.run();
  assert.equal(r.termination_reason, "persistent_failure");
});

test("overall token budget refuses to start a run that cannot fit its per-run limit", async () => {
  const t = await setup({ scripts: [good({ tokens: 500 })], loopOverrides: { max_total_tokens: 1500 } });
  const { report: r } = await t.run();
  assert.equal(r.termination_reason, "token_budget");
  assert.equal(t.spawns.length, 1);
});

test("overall time budget smaller than the per-run limit stops before the first run", async () => {
  const t = await setup({ scripts: [], loopOverrides: { max_total_seconds: 50 } });
  const { report: r } = await t.run();
  assert.equal(r.termination_reason, "time_budget");
  assert.equal(t.spawns.length, 0);
});
