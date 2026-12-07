import { readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runCommand, ErrorCode } from "../../../tools/prompt-eval/harness.mjs";
import { runEvalSuite } from "../../edd/lib/eval.mjs";

const EVALUATOR = "tools/prompt-eval/evaluator.mjs";
const WORKFLOW = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "edd", "edd-workflow.mjs");

// Spawn one EDD iteration in its own process group (killed wholesale on timeout).
// The loop reads the outcome from the run's result.json, not from the exit code.
export const spawnWorkflow = ({ repoRoot, configPath, baselineResults, timeoutMs }) =>
  runCommand("node", [WORKFLOW, configPath, ...(baselineResults ? ["--baseline-results", baselineResults] : [])], timeoutMs, { cwd: repoRoot });

// Same suite resolution as edd inspect: config.suite, else the single *.suite.json under <skill>/_tests.
export async function resolveSuite(repoRoot, eddConfig) {
  if (eddConfig.suite) return eddConfig.suite;
  const entries = await readdir(join(repoRoot, eddConfig.skill, "_tests")).catch(() => []);
  const suites = entries.filter((name) => name.endsWith(".suite.json"));
  if (suites.length !== 1) throw new Error(`expected exactly one *.suite.json under ${eddConfig.skill}/_tests, found ${suites.length}`);
  return `${eddConfig.skill}/_tests/${suites[0]}`;
}

// Run the evaluator's own --dry-run (plans the suite, preflights models, writes nothing).
export async function dryRunEval({ repoRoot, suite, outputRel }) {
  const result = await runCommand("node", [EVALUATOR, suite, "--dry-run", "-o", outputRel, "--repo-root", repoRoot], 120_000, { cwd: repoRoot });
  if (result.error_code !== ErrorCode.NONE) throw new Error(`evaluator dry-run failed: ${result.reason}`);
  return JSON.parse(result.stdout);
}

// Invoke the evaluator directly against the current worktree.
export const runWobbleEval = ({ repoRoot, suite, log, remainingSeconds }, outputRel) =>
  runEvalSuite({ repoRoot, suite, log, startedAt: Date.now(), config: { limits: { max_seconds: remainingSeconds } } }, outputRel, "wobble");
