#!/usr/bin/env node
/**
 * edd-loop.mjs — runs the EDD workflow repeatedly until a termination condition.
 *
 * Usage: node workflows/edd-loop/edd-loop.mjs <edd-config.json> <loop-config.json> [--dry-run]
 *
 * Plan: docs/edd-loop-plan.md. Loop config: workflows/edd-loop/schemas/loop-config.schema.json.
 * State: <loop state_root>/<loop_id>/{loop-state,run-index,final-report}.json + loop.log.
 * The loop operates on the current worktree and commits accepted changes itself.
 *
 * Exit codes: 0 loop ended normally (iteration cap, budgets, no_change),
 *             1 needs human attention (regression, persistent failure/wobble, commit failure),
 *             2 usage or config error.
 */
import { runLoop, loadConfigs } from "./loop.mjs";
import { execFileSync } from "node:child_process";
import { WorkflowError } from "../edd/lib/util.mjs";
import { resolveSuite, dryRunEval } from "./lib/run.mjs";

const usage = "Usage: node workflows/edd-loop/edd-loop.mjs <edd-config.json> <loop-config.json> [--dry-run]";
const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(`${usage}\n\n  --dry-run  validate both configs, then run the evaluator's own --dry-run on the suite and print its call counts
             with the effective limits; runs no evals or agents, writes nothing`);
  process.exit(0);
}
const dryRun = args.includes("--dry-run");
const [eddConfigPath, loopConfigPath] = args.filter((a) => !a.startsWith("--"));
if (!eddConfigPath || !loopConfigPath) { console.error(usage); process.exit(2); }

try {
  if (dryRun) {
    const { eddConfig, loopConfig } = await loadConfigs(eddConfigPath, loopConfigPath);
    const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
    const suite = await resolveSuite(repoRoot, eddConfig);
    const evaluator = await dryRunEval({ repoRoot, suite, outputRel: `${suite.replace(/[^/]*$/, "")}edd-loop-dry-run.results.json` });
    console.log(JSON.stringify({
      dry_run: true,
      per_run_limits: eddConfig.limits,
      loop: loopConfig,
      skill: eddConfig.skill,
      modification_scope: eddConfig.modification_scope,
      suite,
      evaluator_dry_run: evaluator,
      eval_runs_per_iteration: { first_iteration: 2, later_iterations: 1, wobble_check: "+1 when a run regresses", note: "counts apply to each eval run; plan and do add agent calls on top" },
    }, null, 2));
    process.exit(0);
  }
  const { report, exitCode } = await runLoop({ eddConfigPath, loopConfigPath });
  console.log(JSON.stringify(report, null, 2));
  process.exit(exitCode);
} catch (error) {
  console.error(error instanceof WorkflowError ? `${error.phase}: ${error.message}` : error.message ?? error);
  process.exit(2);
}
