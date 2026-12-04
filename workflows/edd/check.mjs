import { runEvalSuite, perTestStatus, coverageMap, metrics, usageTotals } from "./lib/eval.mjs";
import { writeJson, repoPath, saveProgress } from "./lib/util.mjs";

const PHASE = "check";

// Compare baseline vs candidate reports, per eval test and per required
// test case. A previously-passing test now failing is a regression; new
// passes or newly-covered required cases with no regressions is improvement.
export async function check(ctx) {
  const { repoRoot, paths, log } = ctx;
  const report = await runEvalSuite(ctx, paths.candidateResults, PHASE);

  const candidate = {
    metrics: metrics(perTestStatus(report)),
    per_test: perTestStatus(report),
    usage: usageTotals(report),
  };
  candidate.coverage = coverageMap(ctx.testCases, candidate.per_test);
  ctx.candidate = candidate;
  await log(PHASE, `candidate metrics: ${JSON.stringify(candidate.metrics)}`);

  const transitions = {};
  for (const [slug, now] of Object.entries(candidate.per_test)) {
    const before = ctx.baseline.per_test[slug];
    transitions[slug] = { before: before?.status ?? "new", after: now.status, covers_test_case_ids: now.covers_test_case_ids };
  }
  const regressed = Object.entries(transitions).filter(([, t]) => t.before === "pass" && t.after !== "pass").map(([s]) => s);
  const improved = Object.entries(transitions).filter(([, t]) => t.before !== "pass" && t.after === "pass").map(([s]) => s);
  const added = Object.entries(transitions).filter(([, t]) => t.before === "new").map(([s]) => s);

  const coveredBefore = Object.entries(ctx.baseline.coverage).filter(([, covers]) => covers.some((c) => c.pass)).map(([id]) => id);
  const coveredAfter = Object.entries(candidate.coverage).filter(([, covers]) => covers.some((c) => c.pass)).map(([id]) => id);
  const newlyCovered = coveredAfter.filter((id) => !coveredBefore.includes(id));
  const uncovered = Object.entries(candidate.coverage).filter(([, covers]) => covers.length === 0).map(([id]) => id);

  const outcome =
    regressed.length > 0 ? "regressed"
    : improved.length > 0 || newlyCovered.length > 0 ? "improved"
    : "neutral";

  const checkDoc = {
    outcome,
    baseline: ctx.baseline.metrics,
    candidate: candidate.metrics,
    regressed_tests: regressed,
    improved_tests: improved,
    added_tests: added,
    required_coverage: candidate.coverage,
    newly_covered_test_cases: newlyCovered,
    uncovered_test_cases: uncovered,
    expected_effect: ctx.plan?.hypothesized_impact?.explanation ?? null,
    impacted_test_case_ids: ctx.plan?.hypothesized_impact?.impacted_test_case_ids ?? [],
    transitions,
  };
  await writeJson(repoPath(repoRoot, paths.check, PHASE), checkDoc);
  ctx.checkOutcome = outcome;
  await log(PHASE, `check outcome: ${outcome} (regressed=${regressed.length}, improved=${improved.length}, newly_covered=${newlyCovered.length})`);
  await saveProgress(ctx, PHASE, { outcome, metrics: candidate.metrics });
  return ctx;
}
