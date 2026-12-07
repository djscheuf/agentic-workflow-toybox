#!/usr/bin/env node
/**
 * edd-workflow.mjs — one iteration of Eval-Driven Development:
 *   inspect → baseline-eval → plan → do → check → review
 *
 * Usage: node workflows/edd/edd-workflow.mjs <config.json> [--baseline-results <repo-relative results.json>]
 *   --baseline-results  reuse a prior run's eval report as the baseline and skip baseline-eval
 *                       (its `suite` must equal the configured suite).
 *
 * Config contract: workflows/edd/schemas/config.schema.json
 * State: everything the run produces lives under <state_root>/<run_id>/
 * (see inspect.mjs for the file layout), so runs are reproducible and
 * parallel runs on different state_roots/skills cannot collide.
 *
 * Exit codes: 0 run resolved (result.json carries success|neutral|no_change),
 *             1 workflow error or regressed outcome,
 *             2 usage error.
 */

import { inspect } from "./inspect.mjs";
import { baselineEval } from "./baseline-eval.mjs";
import { plan } from "./plan.mjs";
import { doStep } from "./do.mjs";
import { check } from "./check.mjs";
import { review } from "./review.mjs";
import { WorkflowError, createLogger, checkBudget } from "./lib/util.mjs";

const OUTCOME_EXIT = { success: 0, neutral: 0, no_change: 0, failure: 1 };

async function workflow(configPath, { baselineResults } = {}) {
  const ctx = {
    configPath,
    providedBaselinePath: baselineResults,
    startedAt: Date.now(),
    log: createLogger(),
    agentUsage: {},
  };
  // paths.result is only known after inspect; review falls back gracefully.
  let reviewed = false;
  try {

    await inspect(ctx);
    checkBudget(ctx, "inspect");

    await baselineEval(ctx);
    checkBudget(ctx, "baseline-eval");

    await plan(ctx);
    checkBudget(ctx, "plan");
    if (ctx.halt === "no_change") {
      ctx.outcome = "no_change";
      await ctx.log("workflow", "plan returned no_change — resolving without do/check");
    } 
    else {
      await doStep(ctx);
      checkBudget(ctx, "do");
      await check(ctx);
      checkBudget(ctx, "check");
      ctx.outcome = { improved: "success", neutral: "neutral", regressed: "failure" }[ctx.checkOutcome ?? "neutral"];
    }
  } catch (error) {
    ctx.outcome = "failure";
    ctx.error = error instanceof WorkflowError ? `${error.phase}: ${error.message}` : String(error?.stack ?? error);
    await ctx.log("workflow", `ERROR: ${ctx.error}`);
    if (!ctx.paths) {
      // Failure before the run dir existed — nothing to persist.
      return { result: "failure", error: ctx.error };
    }
  }

  const result = await review(ctx);
  reviewed = true;
  return result;
}

const args = process.argv.slice(2);
const flagAt = args.indexOf("--baseline-results");
const baselineResults = flagAt >= 0 ? args.splice(flagAt, 2)[1] : undefined;
const configPath = args[0];
if (!configPath || (flagAt >= 0 && !baselineResults)) {
  console.error("Usage: node workflows/edd/edd-workflow.mjs <config.json> [--baseline-results <results.json>]");
  process.exit(2);
}

const result = await workflow(configPath, { baselineResults });
if (!result || result.result === undefined) process.exit(1);
process.exit(OUTCOME_EXIT[result.result] ?? 1);
