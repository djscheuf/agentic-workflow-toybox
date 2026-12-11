import { stat } from "node:fs/promises";
import { fail, requireValue, readJson, repoPath, saveProgress } from "./lib/util.mjs";
import { invokeSkill } from "./lib/agent.mjs";

const PHASE = "do";

export async function doStep(ctx) {
  const { repoRoot, paths, config, plan, log } = ctx;

  const prompt = [
    `invoke /edd-do with the plan at ${paths.plan} and the plan input at ${paths.planInput}.`,
    `The authorized modification scope is: ${config.modification_scope.join(", ")}.`,
    `Write your completion sentinel to ${paths.doSentinel}.`,
  ].join(" ");
  const agent = await invokeSkill(ctx, { skillName: "edd-do", prompt });
  ctx.agentUsage = { ...(ctx.agentUsage ?? {}), [PHASE]: agent.usage };

  // --- verify completion sentinel ---
  const sentinelPath = repoPath(repoRoot, paths.doSentinel, PHASE);
  requireValue(PHASE, (await stat(sentinelPath).catch(() => null))?.isFile(), `edd-do did not write the sentinel: ${paths.doSentinel}`);
  const sentinel = await readJson(sentinelPath, PHASE);
  requireValue(PHASE, sentinel.task === "edd-do", `sentinel task mismatch: expected edd-do, got ${sentinel.task}`);
  requireValue(PHASE, ["completed", "done"].includes(sentinel.status), `sentinel status is ${sentinel.status}, expected completed or done`);
  const changedFiles = sentinel.verify_params?.changed_files;
  requireValue(PHASE, Array.isArray(changedFiles) && changedFiles.every((f) => typeof f === "string"), `sentinel verify_params.changed_files must be an array of strings`);
  await log(PHASE, `edd-do completed; declared ${changedFiles.length} changed file(s)`);

  // Scope check (declared only — git-diff verification deferred per plan).
  const intended = new Set(plan.intended_files);
  const undeclared = changedFiles.filter((f) => !intended.has(f));
  if (undeclared.length) {
    await log(PHASE, `WARNING: edd-do declared files outside plan.intended_files: ${undeclared.join(", ")}`);
  }

  ctx.changedFiles = changedFiles;
  await saveProgress(ctx, PHASE, { changed_files: changedFiles, scope_warnings: undeclared });
  return ctx;
}
