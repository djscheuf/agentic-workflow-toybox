import { readFile } from "node:fs/promises";
import { fail, repoPath, remainingSeconds } from "./util.mjs";
import { runCommand, ErrorCode } from "../../../tools/prompt-eval/harness.mjs";

const DEVIN_BIN = process.env.DEVIN_BIN || "devin";

// Invoke a skill through headless `devin -p`, mirroring workflow.js:
// the prompt names exact input/output paths so a rerun overwrites its own
// outputs in place, and --export writes the run trace + final_metrics into the
// run's traces/ directory for observability.
export async function invokeSkill(ctx, { skillName, prompt, timeoutSeconds }) {
  const { repoRoot, runId, paths, log } = ctx;
  const phase = skillName;
  const exportRel = `${paths.tracesDir}/${skillName}.export.json`;
  const exportPath = repoPath(repoRoot, exportRel, phase);

  await log(phase, `invoking devin-cli (headless); export -> ${exportRel}`);
  const result = await runCommand(
    DEVIN_BIN,
    [
      "-p", prompt,
      "--permission-mode", "dangerous",
      "--respect-workspace-trust", "false",
      "--export", exportPath,
    ],
    Math.min(timeoutSeconds ?? 3600, remainingSeconds(ctx, 3600)) * 1000,
    { cwd: repoRoot },
  );
  if (result.error_code !== ErrorCode.NONE) {
    fail(phase, `devin-cli failed (${result.error_code}): ${result.reason}`);
  }
  await log(phase, `devin-cli completed`);

  let usage = null;
  try {
    const metrics = JSON.parse(await readFile(exportPath, "utf8")).final_metrics;
    const metric = (key) => typeof metrics?.[key] === "number" && Number.isFinite(metrics[key]) && metrics[key] >= 0 ? metrics[key] : null;
    const prompt_tokens = metric("total_prompt_tokens");
    const completion_tokens = metric("total_completion_tokens");
    usage = {
      prompt_tokens, completion_tokens,
      cached_tokens: metric("total_cached_tokens"),
      total_tokens: prompt_tokens === null || completion_tokens === null ? null : prompt_tokens + completion_tokens,
      cost_usd: metric("total_cost_usd"),
    };
  } catch {
    await log(phase, `export file missing or malformed at ${exportRel}; usage unavailable`);
  }
  return { exportRel, usage };
}
