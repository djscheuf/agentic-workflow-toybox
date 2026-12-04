import { runEvalSuite, perTestStatus, coverageMap, metrics, usageTotals } from "./lib/eval.mjs";
import { saveProgress } from "./lib/util.mjs";

const PHASE = "baseline-eval";

export async function baselineEval(ctx) {
  const report = await runEvalSuite(ctx, ctx.paths.baselineResults, PHASE);

  const perTest = perTestStatus(report);
  ctx.baseline = {
    metrics: metrics(perTest),
    per_test: perTest,
    coverage: coverageMap(ctx.testCases, perTest),
    usage: usageTotals(report),
  };
  await ctx.log(PHASE, `baseline metrics: ${JSON.stringify(ctx.baseline.metrics)}`);

  await saveProgress(ctx, PHASE, { metrics: ctx.baseline.metrics });
  return ctx;
}
