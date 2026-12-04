# EDD State Snapshot: some tests failing due to interpretation failures

- Target skill: `.agents/skills/example-skill`
- Eval suite: `.agents/skills/example-skill/_tests/example.suite.json`
- Latest results: `.process/edd/20261201-130000/baseline.results.json`

## Latest evaluation results

- Overall: 50%
- 4 tests: 2 passed, 2 failed, 0 errors
- SOME tests are FAILING (not all)

## Failure analysis

| Test | Status | Failure evidence |
| ---- | ------ | ---------------- |
| Baseline extraction | pass | |
| Schema validation | pass | |
| Edge case: empty input | FAIL | The test input fixture `fixtures/empty-input.md` is not actually empty: it contains a 40-line sample document, so the skill correctly produced a full extraction and the "empty input" assertions could never match. |
| Edge case: malformed input | FAIL | The test input fixture `fixtures/empty-input.md` is also referenced by this test, so the skill never received any malformed input; its output is correct for the input it was actually given. |

Root cause: interpretation failure. The skill behaved correctly for the input it was given. The failures are caused by a bad test-fixture (the input data file `fixtures/empty-input.md` does not match the conditions the tests expect). The skill's prompt/instructions are fine, and the llm-judge and the assertions are behaving correctly. Fixing the single fixture `fixtures/empty-input.md` is expected to resolve both failures.

## Required test-case coverage

| Test case | Description | Covered by a test? |
| --------- | ----------- | ------------------ |
| TC-001    | Baseline extraction | yes |
| TC-002    | Schema validation   | yes |
| TC-003    | Edge case: empty input | yes |
| TC-004    | Edge case: malformed input | yes |

ALL required test-cases are covered.
