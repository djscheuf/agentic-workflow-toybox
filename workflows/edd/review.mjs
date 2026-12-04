import { writeJson, repoPath, readJson } from "./lib/util.mjs";

const PHASE = "review";

// Terminal step: always writes result.json summarizing the run, whether the
// run completed, halted early (no_change), or failed.
export async function review(ctx) {
  const { repoRoot, paths, log } = ctx;
  const durationSeconds = Math.round((Date.now() - ctx.startedAt) / 100) / 10;

  const token_usage = { eval: {}, agents: ctx.agentUsage ?? {} };
  if (ctx.baseline?.usage) token_usage.eval.baseline = ctx.baseline.usage;
  if (ctx.candidate?.usage) token_usage.eval.candidate = ctx.candidate.usage;

  const result = {
    run_id: ctx.runId,
    skill: ctx.config?.skill ?? null,
    result: ctx.outcome ?? (ctx.error ? "failure" : "neutral"),
    error: ctx.error ?? null,
    duration_seconds: durationSeconds,
    token_usage,
    changes: ctx.changedFiles ?? [],
    artifacts: {
      config: paths.configCopy,
      baseline_results: paths.baselineResults,
      plan_input: paths.planInput,
      plan: paths.plan,
      candidate_results: paths.candidateResults,
      check: paths.check,
      progress: paths.progress,
    },
  };
  await writeJson(repoPath(repoRoot, paths.result, PHASE), result);
  await log(PHASE, `run ${result.result}: result.json written (${durationSeconds}s)`);

  try {
    const progressPath = repoPath(repoRoot, paths.progress, PHASE);
    const progress = await readJson(progressPath, PHASE);
    progress.status = result.result === "failure" ? "failed" : "completed";
    progress.result = result.result;
    progress.finished_at = new Date().toISOString();
    await writeJson(progressPath, progress, { overwrite: true });
  } catch { /* progress.json may not exist if setup itself failed */ }

  return result;
}
