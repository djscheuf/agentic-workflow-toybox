import { mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { WorkflowError, fail, requireValue, readJson, writeJson, loadSchema, validate, repoPath, createLogger } from "../edd/lib/util.mjs";
import { perTestStatus, usageTotals } from "../edd/lib/eval.mjs";
import { inScope, commitFiles } from "./lib/git.mjs";
import { spawnWorkflow, runWobbleEval } from "./lib/run.mjs";

const PHASE = "loop";
const LOOP_DIR = dirname(fileURLToPath(import.meta.url));
const KILL_GRACE_SECONDS = 30;

export const EXIT_BY_REASON = {
  iteration_cap: 0, no_change: 0, time_budget: 0, token_budget: 0,
  regression: 1, persistent_failure: 1, wobble_persistent: 1, wobble_check_failed: 1, commit_failed: 1,
};

const timestampId = (date = new Date()) =>
  date.toISOString().replace(/[-:T]/g, "").replace(/\..*$/, "").replace(/^(.{8})(.{6})$/, "$1-$2");

const totalTokens = (usage) => (typeof usage?.total_tokens === "number" ? usage.total_tokens : 0);

export function resultTokens(result) {
  const usage = result?.token_usage ?? {};
  return Object.values(usage.eval ?? {}).reduce((sum, u) => sum + totalTokens(u), 0)
    + Object.values(usage.agents ?? {}).reduce((sum, u) => sum + totalTokens(u), 0);
}

// Placeholder seam: future work may escalate to a stronger model instead of terminating.
export async function modelLadder(log) {
  await log(PHASE, "TODO: Implement Model Ladder");
}

const defaultDeps = () => ({
  now: () => Date.now(),
  spawnWorkflow,
  runWobbleEval,
  commitFiles,
  repoRoot: () => execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim(),
});

// Ajv rejects compiling the same $id twice, so compile each schema once per process.
const validators = new Map();
const schemaValidator = async (path) => { if (!validators.has(path)) validators.set(path, await loadSchema(path)); return validators.get(path); };

export async function loadConfigs(eddConfigPath, loopConfigPath) {
  const eddConfig = await readJson(eddConfigPath, PHASE);
  validate(await schemaValidator(join(LOOP_DIR, "..", "edd", "schemas", "config.schema.json")), eddConfig, "edd config", PHASE);
  const loopConfig = await readJson(loopConfigPath, PHASE);
  validate(await schemaValidator(join(LOOP_DIR, "schemas", "loop-config.schema.json")), loopConfig, "loop config", PHASE);
  const limits = { ...eddConfig.limits, ...loopConfig.iteration_limits };
  requireValue(PHASE, Number.isInteger(limits.max_tokens), "config error: limits.max_tokens must be defined (edd config or loop iteration_limits)");
  requireValue(PHASE, Number.isInteger(limits.max_seconds), "config error: limits.max_seconds must be defined (edd config or loop iteration_limits)");
  return { eddConfig: { ...eddConfig, limits }, loopConfig };
}

export async function runLoop({ eddConfigPath, loopConfigPath }, overrides = {}) {
  const deps = { ...defaultDeps(), ...overrides };
  const { eddConfig, loopConfig } = await loadConfigs(eddConfigPath, loopConfigPath);
  const root = deps.repoRoot();
  const log = createLogger();

  const loopId = loopConfig.loop_id ?? timestampId(new Date(deps.now()));
  const stateRootRel = loopConfig.state_root.replace(/\/+$/, "");
  const loopDirRel = `${stateRootRel}/${loopId}`;
  await mkdir(repoPath(root, stateRootRel, PHASE), { recursive: true });
  await mkdir(repoPath(root, eddConfig.state_root, PHASE), { recursive: true });
  try { await mkdir(repoPath(root, loopDirRel, PHASE)); }
  catch (error) { if (error.code === "EEXIST") fail(PHASE, `loop directory already exists: ${loopDirRel}`); throw error; }
  await mkdir(repoPath(root, `${loopDirRel}/configs`, PHASE));
  await log.attach(repoPath(root, `${loopDirRel}/loop.log`, PHASE));

  const abs = (rel) => repoPath(root, rel, PHASE);
  const paths = { state: `${loopDirRel}/loop-state.json`, index: `${loopDirRel}/run-index.json`, report: `${loopDirRel}/final-report.json` };
  const startedAt = deps.now();
  const elapsed = () => (deps.now() - startedAt) / 1000;

  const state = { loop_id: loopId, status: "running", iterations_completed: 0, elapsed_seconds: 0, total_tokens: 0, run_tokens: 0, wobble_tokens: 0 };
  const runs = [];
  const persist = async () => {
    state.elapsed_seconds = Math.round(elapsed() * 10) / 10;
    await writeJson(abs(paths.state), state, { overwrite: true });
    await writeJson(abs(paths.index), { loop_id: loopId, runs }, { overwrite: true });
  };
  await persist();
  await log(PHASE, `loop ${loopId} started (max_iterations=${loopConfig.max_iterations})`);

  const { max_seconds: runSeconds, max_tokens: runTokens } = eddConfig.limits;
  const budgetStop = () => {
    if (elapsed() >= loopConfig.max_total_seconds) return "time_budget";
    if (state.total_tokens >= loopConfig.max_total_tokens) return "token_budget";
    if (loopConfig.max_total_tokens - state.total_tokens < runTokens) return "token_budget";
    if (loopConfig.max_total_seconds - elapsed() < runSeconds) return "time_budget";
    return null;
  };

  let baseline = null; // repo-relative results file carried to the next iteration
  let lastAccepted = null;
  let wobblePrev = false;
  let wobbleSeen = false;
  let reason = "iteration_cap";
  let problem = null;

  const addTokens = (kind, n) => { state[kind] += n; state.total_tokens += n; };

  async function executeRun(index, attempt, baselineResults) {
    const runId = `${loopId}-r${String(index).padStart(2, "0")}${attempt > 1 ? `-a${attempt}` : ""}`;
    const configRel = `${loopDirRel}/configs/${runId}.json`;
    const limits = { ...eddConfig.limits, max_seconds: Math.max(1, Math.min(runSeconds, Math.floor(loopConfig.max_total_seconds - elapsed()))) };
    await writeJson(abs(configRel), { ...eddConfig, run_id: runId, limits });
    await log(PHASE, `starting run ${runId}${baselineResults ? ` with baseline ${baselineResults}` : ""}`);
    await deps.spawnWorkflow({ repoRoot: root, configPath: abs(configRel), baselineResults, timeoutMs: (limits.max_seconds + KILL_GRACE_SECONDS) * 1000 });

    const runDir = `${eddConfig.state_root.replace(/\/+$/, "")}/${runId}`;
    const result = await readJson(abs(`${runDir}/result.json`), "run").catch(() => null);
    const progress = await readJson(abs(`${runDir}/progress.json`), "run").catch(() => null);
    const check = await readJson(abs(`${runDir}/check.json`), "run").catch(() => null);
    const plan = await readJson(abs(`${runDir}/plan.json`), "run").catch(() => null);
    const done = Object.keys(progress?.phases ?? {});
    const tokens = resultTokens(result);
    addTokens("run_tokens", tokens);
    const entry = {
      run_id: runId,
      attempt,
      run_dir: runDir,
      result: result?.result ?? "failure",
      error: result ? result.error : "workflow produced no result.json",
      completed_phases: done,
      do_completed: done.includes("do"),
      tokens,
      baseline_results: result?.artifacts?.baseline_results ?? null,
      candidate_results: done.includes("check") ? result?.artifacts?.candidate_results ?? null : null,
      baseline_provided: Boolean(baselineResults),
      suite: progress?.suite ?? null,
      wobble_checks: [],
    };
    runs.push(entry);
    await persist();
    return { entry, result, check, plan };
  }

  async function wobbleCheck(run) {
    const stop = budgetStopForEval();
    if (stop) return { stop };
    const outRel = `${loopDirRel}/wobble/${run.entry.run_id}.results.json`;
    await mkdir(abs(`${loopDirRel}/wobble`), { recursive: true });
    await log(PHASE, `regression in ${run.entry.run_id}: re-running current changes to check for eval wobble`);
    let report;
    try {
      report = await deps.runWobbleEval({ repoRoot: root, suite: run.entry.suite, log, remainingSeconds: Math.max(1, loopConfig.max_total_seconds - elapsed()) }, outRel);
    } catch (error) {
      return { error: error instanceof WorkflowError ? error.message : String(error) };
    }
    const usage = usageTotals(report);
    addTokens("wobble_tokens", totalTokens(usage));
    const rerun = perTestStatus(report);
    const before = perTestStatus(await readJson(abs(run.entry.baseline_results), "wobble"));
    const first = perTestStatus(await readJson(abs(run.entry.candidate_results), "wobble"));
    const regressedTests = run.check.regressed_tests ?? [];
    const reproduced = regressedTests.filter((slug) => rerun[slug]?.status !== "pass");
    const wobble = { results: outRel, tokens: totalTokens(usage), regressed_in_run: regressedTests, still_failing_on_rerun: reproduced,
      baseline_status: Object.fromEntries(regressedTests.map((s) => [s, before[s]?.status])),
      first_candidate_status: Object.fromEntries(regressedTests.map((s) => [s, first[s]?.status])),
      rerun_status: Object.fromEntries(regressedTests.map((s) => [s, rerun[s]?.status])),
      wobble_detected: reproduced.length === 0 };
    run.entry.wobble_checks.push(wobble);
    await persist();
    return { wobble };
  }
  // The wobble eval is a token-spending operation: only the cumulative budget gates it.
  const budgetStopForEval = () => (elapsed() >= loopConfig.max_total_seconds ? "time_budget" : state.total_tokens >= loopConfig.max_total_tokens ? "token_budget" : null);

  async function commit(run, suffix = "") {
    const scope = eddConfig.modification_scope;
    const files = (run.result?.changes ?? []).filter((f) => inScope(f, scope));
    if (!files.length) { await log(PHASE, `${run.entry.run_id}: no in-scope changes to commit`); return true; }
    const description = String(run.plan?.description ?? "").replace(/\s+/g, " ").trim();
    const message = `edd(${run.plan?.decision}): ${description}${suffix}`;
    try {
      run.entry.commit = { sha: await deps.commitFiles(root, files, message), message, files };
      await log(PHASE, `committed ${run.entry.run_id}: ${message}`);
      return true;
    } catch (error) {
      problem = { run_id: run.entry.run_id, error: `commit failed: ${error.message}` };
      return false;
    }
  }

  const accept = (run, candidate) => { baseline = candidate; lastAccepted = candidate; run.entry.accepted = true; };

  loop:
  for (let i = 1; i <= loopConfig.max_iterations; i++) {
    let stop = budgetStop();
    if (stop) { reason = stop; break; }

    let run = await executeRun(i, 1, baseline);
    if (run.entry.result === "failure" && run.check?.outcome !== "regressed") {
      await log(PHASE, `run ${run.entry.run_id} failed in phase after [${run.entry.completed_phases.join(", ")}]: ${run.entry.error}; retrying once`);
      stop = budgetStop();
      if (stop) { reason = stop; problem = failureDetail(run); break; }
      // Once do has run the skill files changed, so a carried baseline no longer describes the tree.
      const retryBaseline = run.entry.do_completed ? null : baseline;
      run = await executeRun(i, 2, retryBaseline);
    }
    state.iterations_completed = i;
    await persist();

    const { entry } = run;
    if (entry.result === "no_change") { await modelLadder(log); reason = "no_change"; break; }

    if (entry.result === "failure") {
      if (run.check?.outcome === "regressed" && entry.candidate_results && entry.baseline_results && entry.suite) {
        const probe = await wobbleCheck(run);
        if (probe.stop) { reason = probe.stop; problem = failureDetail(run); break; }
        if (probe.error) { reason = "wobble_check_failed"; problem = { ...failureDetail(run), error: probe.error }; break; }
        if (!probe.wobble.wobble_detected) { reason = "regression"; problem = failureDetail(run); break; }
        wobbleSeen = true;
        if (wobblePrev) {
          const ok = await commit(run);
          reason = ok ? "wobble_persistent" : "commit_failed";
          problem = problem ?? { run_id: entry.run_id, error: "eval suite instability persisted across consecutive iterations" };
          accept(run, probe.wobble.results);
          break;
        }
        if (!(await commit(run, " - eval suite wobble detected"))) { reason = "commit_failed"; break; }
        wobblePrev = true;
        accept(run, probe.wobble.results);
        await persist();
        continue loop;
      }
      reason = run.check?.outcome === "regressed" ? "regression" : "persistent_failure";
      problem = failureDetail(run);
      break;
    }

    wobblePrev = false;
    if (entry.result === "success" && !(await commit(run))) { reason = "commit_failed"; break; }
    if (entry.candidate_results) accept(run, entry.candidate_results);
    await persist();
  }

  state.status = "finished";
  await persist();
  const final = lastAccepted ?? runs[0]?.baseline_results ?? null;
  const report = {
    loop_id: loopId,
    termination_reason: reason,
    totals: { elapsed_seconds: state.elapsed_seconds, total_tokens: state.total_tokens, run_tokens: state.run_tokens, wobble_tokens: state.wobble_tokens, iterations: state.iterations_completed, runs_spawned: runs.length },
    final_outcome: final,
    final_outcome_kind: lastAccepted ? "accepted_candidate" : final ? "baseline" : null,
    needs_human: Boolean(problem),
    problem,
    eval_suite_instability: wobbleSeen ? { persistent: reason === "wobble_persistent", note: "intermittent eval failures were detected; see wobble_checks in the run index" } : null,
    pointers: { run_index: paths.index, loop_state: paths.state, log: `${loopDirRel}/loop.log` },
  };
  await writeJson(abs(paths.report), report);
  await log(PHASE, `loop finished: ${reason} (${state.iterations_completed} iteration(s), ${state.total_tokens} tokens)`);
  return { report, exitCode: EXIT_BY_REASON[reason] ?? 1, paths };
}

function failureDetail({ entry }) {
  const failedAfter = entry.completed_phases.at(-1) ?? null;
  return {
    run_id: entry.run_id,
    phase_completed_before_failure: failedAfter,
    skill_files_may_be_mutated: entry.do_completed,
    error: entry.error,
    pointers: { result: `${entry.run_dir}/result.json`, log: `${entry.run_dir}/workflow.log`, check: `${entry.run_dir}/check.json`, progress: `${entry.run_dir}/progress.json` },
  };
}
