import { runEvalSuite, perTestStatus, coverageMap, metrics, usageTotals } from "./lib/eval.mjs";
import { saveProgress } from "./lib/util.mjs";

const PHASE = "baseline-eval";

export async function baselineEval(ctx) {
  const provided = Boolean(ctx.providedBaseline);
  const report = provided ? ctx.providedBaseline : await runEvalSuite(ctx, ctx.paths.baselineResults, PHASE);
  if (provided) await ctx.log(PHASE, `skipping baseline eval; using provided baseline ${ctx.paths.baselineResults}`);

  const perTest = perTestStatus(report);
  ctx.baseline = {
    metrics: metrics(perTest),
    per_test: perTest,
    coverage: coverageMap(ctx.testCases, perTest),
    usage: provided ? { total_tokens: 0, cost_usd: 0 } : usageTotals(report),
  };
  await ctx.log(PHASE, `baseline metrics: ${JSON.stringify(ctx.baseline.metrics)}`);

  await saveProgress(ctx, PHASE, { metrics: ctx.baseline.metrics, provided });
  return ctx;
}
