import { stat } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { fail, requireValue, readJson, writeJson, loadSchema, validate, repoPath, saveProgress } from "./lib/util.mjs";
import { invokeSkill } from "./lib/agent.mjs";

const PHASE = "plan";
const WORKFLOW_DIR = dirname(fileURLToPath(import.meta.url));

export async function plan(ctx) {
  const { repoRoot, paths, config, log } = ctx;

  // Compose and persist the planner input so the run is reproducible from the
  // run directory alone.
  const input = {
    skill: config.skill,
    suite: ctx.suite,
    test_cases: ctx.testCasesPath,
    baseline_results: paths.baselineResults,
    baseline_summary: { metrics: ctx.baseline.metrics, coverage: ctx.baseline.coverage },
    modification_scope: config.modification_scope,
    run_dir: ctx.rel(""),
    plan_output: paths.plan,
    output_contract: "workflows/edd/schemas/plan.schema.json",
  };
  await writeJson(repoPath(repoRoot, paths.planInput, PHASE), input);
  await log(PHASE, `plan input composed: ${paths.planInput}`);

  const prompt = [
    `invoke /edd-plan with the input document at ${paths.planInput}.`,
    `Write the plan JSON file to ${paths.plan} — it must conform to ${input.output_contract}.`,
    `Do not modify any other files.`,
  ].join(" ");
  const agent = await invokeSkill(ctx, { skillName: "edd-plan", prompt });
  ctx.agentUsage = { ...(ctx.agentUsage ?? {}), [PHASE]: agent.usage };

  // --- verify the plan output ---
  const planPath = repoPath(repoRoot, paths.plan, PHASE);
  requireValue(PHASE, (await stat(planPath).catch(() => null))?.isFile(), `edd-plan did not write ${paths.plan}`);
  
  const planDoc = await readJson(planPath, PHASE);
  const planSchema = await loadSchema(join(WORKFLOW_DIR, "schemas", "plan.schema.json"));
  validate(planSchema, planDoc, `plan ${paths.plan}`, PHASE);
  
  await log(PHASE, `plan decision: ${planDoc.decision} — ${planDoc.description}`);

  if (planDoc.decision === "no_change") {
    requireValue(PHASE, planDoc.intended_files.length === 0, `no_change plan must not name intended_files`);
    await saveProgress(ctx, PHASE, { decision: planDoc.decision, halt: "no_change" });
    ctx.plan = planDoc;
    ctx.halt = "no_change";
    return ctx;
  }
  requireValue(PHASE, planDoc.intended_files.length > 0, `${planDoc.decision} plan must name at least one intended file`);

  // Executability: every intended file must resolve inside the repo AND fall
  // within the run's authorized modification scope.
  for (const file of planDoc.intended_files) {
    const rel = repoPath(repoRoot, file, PHASE);
    const repoRel = rel.slice(repoRoot.length + 1).replaceAll("\\", "/");
    const inScope = config.modification_scope.some((prefix) => repoRel === prefix || repoRel.startsWith(prefix.replace(/\/+$/, "") + "/"));
    requireValue(PHASE, inScope, `plan names out-of-scope file: ${file} (scope: ${config.modification_scope.join(", ")})`);
  }
  await log(PHASE, `plan verified: ${planDoc.intended_files.length} intended file(s) within scope`);

  ctx.plan = planDoc;
  await saveProgress(ctx, PHASE, { decision: planDoc.decision, intended_files: planDoc.intended_files });
  return ctx;
}
