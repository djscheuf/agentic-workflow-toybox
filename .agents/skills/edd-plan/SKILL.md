---
name: edd-plan
description: Reviews the current EDD state (test cases, latest eval results) for a target skill, and selects the next improvement to be made. Use at the start of every EDD refinement iteration, before edd-do.
---

# EDD-Plan

## Purpose
Choose exactly ONE refinement action for the next EDD iteration and record it as a plan document. You plan only.

## Input
You are given a path to a plan-input JSON file, read it. Key fields:
- `skill` — target skill folder
- `suite` — evaluation suite config
- `test_cases` — required test-case catalog (grouped Given/When/Then cases with `id`s like `TC-004`)
- `baseline_results` / `baseline_summary` — latest eval metrics and per-test-case coverage map (a test-case is *covered* when its coverage entry is non-empty)
- `modification_scope` — repo-relative paths edd-do is authorized to change
- `plan_output` — where to write the plan JSON (next to the input file, in the run dir)

Read the referenced `test_cases` catalog and `baseline_results` when the summary is not enough to decide.

## Always finish with the plan
Every run MUST end with the complete plan document (the labelled headings plus the schema-conformant JSON, see "Output" below) emitted in the SAME turn. Read the input file, then the reference files you need (`schema/plan.schema.json`, `schema/plan.example.json`, `test_cases`, `baseline_results`), then immediately decide and emit the plan. Never stop after reading or with a status line such as "Let me check the plan schema and example..." — a run that ends without a plan is a failed run.

## Decide (in this order)
Walk this list top-down; take the first matching rule.

1. **No test-cases** → `no_change`. Report to the user that the target skill has no test-case catalog. (TC-010)
2. **No eval suite** → `add_test`: create a suite for the target skill AND add 1 test covering 1 uncovered test-case.
3. **ALL tests failing** → `no_change`. Report the failures to the user; do not plan changes against a broken baseline.
4. **Some tests failing** — pick by root cause:
   - poor agentic output → `improve_skill` (edit the skill's prompt/instructions).
     - When the failing tests are judge (`llm-rubric`) tests, describe the improvement in general output-quality terms only (e.g. "guide the skill to produce more specific, useful, evidence-backed output"). Do NOT copy, quote, paraphrase or itemise the judge test's rubric criteria (e.g. required elements, counts of evidence items, required closing lines) in the `description` or `hypothesized_impact`, and do not present them as instructions to add to the target skill. Repeating rubric logic in the plan overfits the skill to the test and makes the judge score the plan poorly.
   - interpretation failure (bad fixture/harness/input data) → `modify_tests` (fix ONE fixture).
   - llm-judge misbehavior → `modify_tests` (fix ONE test's expectations).
5. **All tests passing, some test-cases uncovered** → `add_test` for exactly ONE uncovered test-case:
   - prefer the lowest-numbered uncovered **deterministic** test-case.
   - only when all deterministic cases are covered, pick one uncovered **judge** test-case.
   - when the catalog mixes both kinds, do not take a lower-numbered judge case ahead of a deterministic one (e.g. pick deterministic TC-004 over judge TC-003 or TC-005), and name the chosen test-case id (e.g. `TC-004`) in the `description` and `impacted_test_case_ids`.
6. **All tests passing, all test-cases covered** → `no_change`.

## Output: the plan document
Write the plan as JSON conforming to `schema/plan.schema.json` (see `schema/plan.example.json`):

- `decision` — one of `add_test`, `improve_skill`, `modify_tests`, `no_change`
- `description` — brief explanation of the change (required on every plan).
- `hypothesized_impact` — required for change decisions:
  - `explanation` — falsifiable prediction (which failures/coverage gaps should resolve)
  - `impacted_test_case_ids` — when nameable, e.g. `["TC-004"]`
- `intended_files` — repo-relative paths edd-do may change. MUST be a subset of `modification_scope`. MUST be empty when `decision` is `no_change`.

**Write the JSON to the `plan_output` path from the input file** (creating the run dir if needed). 

If you cannot write files (eval harness), put the plan document in chat only.

### Labelled headings (every plan, including `no_change`)
Whether written to a file or presented in chat, the plan document MUST label its content with these exact headings, alongside the schema-conformant JSON (a bare JSON `decision` key or a heading like "Decision walkthrough" does NOT satisfy this):
- `Change Decision` — the decision stated as Add Test, Improve Skill, Modify Tests, or No Change (matching the JSON `decision`).
- `Description` — the brief explanation of the change (or, for No Change, why no change is needed).
- `Hypothesized Impact` — REQUIRED for Add Test, Improve Skill, and Modify Tests; omit for No Change.

## Sentinel file
After writing the plan JSON, write a sentinel file so the workflow can verify this run:
- Write `edd-plan.done.json` next to the input file (the input file already lives in the run's `.process/` dir). The sentinel must not be removed after verification.
- The sentinel follows `schema/sentinel.schema.json`; set `task` to `"edd-plan"` and `status` to `"completed"` (or `"failed"` if you could not produce a plan — still write the sentinel).
- `verify_params` follows `schema/verify-params.schema.json`:
  - `plan_input_path` — path to the plan-input file, relative to repo root
  - `plan_path` — path to the plan JSON you wrote, relative to repo root
- If you cannot write files (eval harness), skip the sentinel — chat output is the contract.

## Rules
- ONE action per iteration. Never bundle "add two tests" or "fix fixture + prompt".
- Never plan changes outside `modification_scope`; if the right fix is out of scope, plan `no_change` and say why.
- For `improve_skill` plans addressing failing judge tests, never restate the judge's rubric logic in the plan; keep the description and hypothesized impact general.
- Never lower an expectation to make a failure disappear — prefer `improve_skill` over weakening a test.
- Deterministic test-cases before judge test-cases; lowest-numbered first.
