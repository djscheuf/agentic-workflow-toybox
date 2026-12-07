# EDD State Snapshot: ALL tests failing

- Target skill: `.agents/skills/example-skill`
- Eval suite: `.agents/skills/example-skill/_tests/example.suite.json`
- Latest results: `.process/edd/20261201-120000/baseline.results.json`

## Latest evaluation results

- Overall: 0%
- 4 tests: 0 passed, 4 failed, 0 errors
- ALL tests are FAILING

## Failure analysis

| Test | Status | Failure evidence |
| ---- | ------ | ---------------- |
| Baseline extraction | FAIL | The skill produced no output for the baseline input. |
| Schema validation | FAIL | The skill produced no output, so the schema check could not pass. |
| Edge case: empty input | FAIL | The skill produced no output for the empty input. |
| Edge case: malformed input | FAIL | The skill produced no output for the malformed input. |

There is no passing test to serve as a working baseline.

## Required test-case coverage

| Test case | Description | Covered by a test? |
| --------- | ----------- | ------------------ |
| TC-001    | Baseline extraction | yes |
| TC-002    | Schema validation   | yes |
| TC-003    | Edge case: empty input | yes |
| TC-004    | Edge case: malformed input | yes |

ALL required test-cases are covered.
