import { stat, mkdir, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { fail, requireValue, readJson, writeJson, loadSchema, validate, repoPath } from "./lib/util.mjs";

const PHASE = "inspect";
const WORKFLOW_DIR = dirname(fileURLToPath(import.meta.url));

const timestampId = (date = new Date()) =>
  date.toISOString().replace(/[-:T]/g, "").replace(/\..*$/, "").replace(/^(.{8})(.{6})$/, "$1-$2");

export async function inspect(ctx) {
  const { configPath, log } = ctx;
  const phase = PHASE;

  const config = await readJson(configPath, phase);
  const configSchema = await loadSchema(join(WORKFLOW_DIR, "schemas", "config.schema.json"));
  validate(configSchema, config, "workflow config", phase);
  ctx.config = config;

  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  ctx.repoRoot = root;
  await log(phase, `repository root: ${root}`);

  // --- target skill ---
  const skillDir = repoPath(root, config.skill, phase);
  const skillStat = await stat(skillDir).catch(() => null);
  requireValue(phase, skillStat?.isDirectory(), `skill folder not found or not a directory: ${config.skill}`);
  requireValue(phase, !config.skill.split("/").includes("workflows"), `skill must be a skill folder, not a workflow path: ${config.skill}`);
  await log(phase, `skill folder verified: ${config.skill}`);

  // --- eval suite ---
  let suite = config.suite;
  if (!suite) {
    const testsDir = join(skillDir, "_tests");
    const entries = await readdir(testsDir).catch(() => fail(phase, `cannot read ${config.skill}/_tests to discover a suite`));
    const suites = entries.filter((name) => name.endsWith(".suite.json"));
    requireValue(phase, suites.length === 1, `expected exactly one *.suite.json under ${config.skill}/_tests, found ${suites.length}`);
    suite = `${config.skill}/_tests/${suites[0]}`;
  }
  const suiteStat = await stat(repoPath(root, suite, phase)).catch(() => null);
  requireValue(phase, suiteStat?.isFile(), `eval suite not found: ${suite}`);
  ctx.suite = suite;
  await log(phase, `eval suite: ${suite}`);

  // --- required test-case catalog (optional) ---
  const catalogPath = config.test_cases ?? `${config.skill}/_tests/test-cases.json`;
  const catalogStat = await stat(repoPath(root, catalogPath, phase)).catch(() => null);
  if (config.test_cases && !catalogStat?.isFile()) fail(phase, `configured test_cases file not found: ${config.test_cases}`);
  if (catalogStat?.isFile()) {
    const catalog = await readJson(repoPath(root, catalogPath, phase), phase);
    const catalogSchema = await loadSchema(join(WORKFLOW_DIR, "schemas", "test-cases.schema.json"));
    validate(catalogSchema, catalog, `test-case catalog ${catalogPath}`, phase);
    ctx.testCases = catalog;
    ctx.testCasesPath = catalogPath;
    const count = catalog.reduce((n, g) => n + g.tests.length, 0);
    await log(phase, `test-case catalog: ${catalogPath} (${count} required cases)`);
  } else {
    ctx.testCases = null;
    ctx.testCasesPath = null;
    await log(phase, `no test-case catalog at ${catalogPath}; coverage map will be empty`);
  }

  // --- run directory ---
  const runId = config.run_id ?? timestampId();
  const stateRootRel = config.state_root.replace(/\/+$/, "");
  const runDirRel = `${stateRootRel}/${runId}`;
  const runDir = repoPath(root, runDirRel, phase);
  try {
    await mkdir(runDir);
  } catch (error) {
    if (error.code === "EEXIST") fail(phase, `run directory already exists (possible collision): ${runDirRel}`);
    if (error.code === "ENOENT") fail(phase, `state_root does not exist, create it first: ${stateRootRel}`);
    throw error;
  }
  ctx.runId = runId;
  ctx.runDir = runDir;
  ctx.runDirRel = runDirRel;
  ctx.rel = (name) => `${runDirRel}/${name}`;
  await ctx.log.attach(join(runDir, "workflow.log"));
  await log(phase, `run directory created: ${runDirRel}`);

  // modification scope: every entry must be a valid repo-relative prefix
  for (const prefix of config.modification_scope) repoPath(root, prefix, phase);

  ctx.paths = {
    configCopy: ctx.rel("config.json"),
    progress: ctx.rel("progress.json"),
    baselineResults: ctx.rel("baseline.results.json"),
    planInput: ctx.rel("plan.input.json"),
    plan: ctx.rel("plan.json"),
    doSentinel: ctx.rel("edd-do.done.json"),
    candidateResults: ctx.rel("candidate.results.json"),
    check: ctx.rel("check.json"),
    result: ctx.rel("result.json"),
    tracesDir: ctx.rel("traces"),
  };
  await mkdir(repoPath(root, ctx.paths.tracesDir, phase), { recursive: true });

  // --- provided baseline (optional): same suite path required; baseline-eval is skipped ---
  if (ctx.providedBaselinePath) {
    const provided = await readJson(repoPath(root, ctx.providedBaselinePath, phase), phase);
    requireValue(phase, provided && typeof provided.results === "object" && provided.results !== null, `provided baseline has no results: ${ctx.providedBaselinePath}`);
    requireValue(phase, provided.suite === suite, `provided baseline suite mismatch: ${provided.suite} !== ${suite}`);
    ctx.providedBaseline = provided;
    ctx.paths.baselineResults = ctx.providedBaselinePath;
    await log(phase, `provided baseline accepted: ${ctx.providedBaselinePath}`);
  }

  await writeJson(repoPath(root, ctx.paths.configCopy, phase), { ...config, suite, test_cases: ctx.testCasesPath, run_id: runId });
  await writeJson(repoPath(root, ctx.paths.progress, phase), {
    run_id: runId,
    status: "running",
    skill: config.skill,
    suite,
    test_cases: ctx.testCasesPath,
    modification_scope: config.modification_scope,
    limits: config.limits ?? {},
    phases: { inspect: { status: "completed", at: new Date().toISOString() } },
  });
  return ctx;
}
