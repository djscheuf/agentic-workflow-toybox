import { stat } from "node:fs/promises";
import { fail, requireValue, readJson, repoPath, remainingSeconds } from "./util.mjs";
import { runCommand, ErrorCode } from "../../../tools/prompt-eval/harness.mjs";

const EVALUATOR = "tools/prompt-eval/evaluator.mjs";

// Run the prompt-eval suite, writing results to outputRel (repo-relative).
// Exit 0/1 (pass/assertion failures) and 3 (per-test errors, report still
// written) are acceptable as long as the report file exists; exit 2 means the
// suite itself was invalid and the run cannot proceed.
export async function runEvalSuite(ctx, outputRel, phase) {
  const { repoRoot, suite, log } = ctx;
  await log(phase, `running eval suite ${suite} -> ${outputRel}`);
  const result = await runCommand(
    "node",
    [EVALUATOR, suite, "-o", outputRel, "--repo-root", repoRoot, "--quiet"],
    remainingSeconds(ctx, 3600) * 1000,
    { cwd: repoRoot },
  );
  const outputPath = repoPath(repoRoot, outputRel, phase);
  const written = (await stat(outputPath).catch(() => null))?.isFile();
  if (result.error_code !== ErrorCode.NONE && !written) {
    fail(phase, `evaluator failed (${result.error_code}): ${result.reason}`);
  }
  if (!written) fail(phase, `evaluator exited ${result.error_code} but wrote no report: ${result.reason}`);
  if (result.error_code !== ErrorCode.NONE) {
    await log(phase, `evaluator completed with nonzero status: ${result.reason} (report written, continuing)`);
  }
  const report = await readJson(outputPath, phase);
  await log(phase, `eval report written: ${outputRel}`);
  return report;
}

// Flatten a prompt-eval report into { slug: { status, pass, score, covers } }.
export function perTestStatus(report) {
  const out = {};
  for (const modelReport of Object.values(report.results ?? {})) {
    for (const [slug, test] of Object.entries(modelReport.tests ?? {})) {
      out[slug] = {
        name: test.name,
        status: test.status,
        pass: test.pass,
        score: test.score,
        covers_test_case_ids: test.covers_test_case_ids ?? [],
      };
    }
  }
  return out;
}

// Map each catalog test-case id to the eval tests that claim to cover it,
// annotated with each covering test's latest status. `catalog` is the bare
// array of {group, tests[]} defined by test-cases.schema.json.
export function coverageMap(catalog, perTest) {
  const map = {};
  if (!catalog) return map;
  for (const group of catalog) {
    for (const testCase of group.tests) map[testCase.id] = [];
  }
  for (const [slug, test] of Object.entries(perTest)) {
    for (const id of test.covers_test_case_ids) {
      if (map[id]) map[id].push({ slug, status: test.status, pass: test.pass });
    }
  }
  return map;
}

export function metrics(perTest) {
  const values = Object.values(perTest);
  return {
    total: values.length,
    passing: values.filter((t) => t.status === "pass").length,
    failing: values.filter((t) => t.status === "fail").length,
    errors: values.filter((t) => t.status === "error").length,
  };
}

export function usageTotals(report) {
  const totals = { total_tokens: null, cost_usd: null };
  for (const modelReport of Object.values(report.results ?? {})) {
    if (Number.isFinite(modelReport["test-run-tokens"])) totals.total_tokens = (totals.total_tokens ?? 0) + modelReport["test-run-tokens"];
    if (Number.isFinite(modelReport["test-run-cost"])) totals.cost_usd = (totals.cost_usd ?? 0) + modelReport["test-run-cost"];
  }
  return totals;
}
