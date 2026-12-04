# EDD State Snapshot: some tests failing due to poor agentic output

- Target skill: `.agents/skills/example-skill`
- Eval suite: `.agents/skills/example-skill/_tests/example.suite.json`
- Latest results: `.process/edd/20261201-120000/baseline.results.json`

## Latest evaluation results

- Overall: 50%
- 4 tests: 2 passed, 2 failed, 0 errors
- SOME tests are FAILING (not all)

## Failure analysis

| Test | Status | Failure evidence |
| ---- | ------ | ---------------- |
| Baseline extraction | pass | |
| Schema validation | pass | |
| Edge case: empty input | FAIL | The skill's output omitted the required `summary` field; the fixture and the assertion are correct. |
| Edge case: malformed input | FAIL | The skill's output ignored the malformed-input instruction and returned an empty result; the fixture and the assertion are correct. |

Root cause: poor agentic output. The test fixtures, the harness and the assertions are all valid and consistent with the required test-cases. The skill's prompt/instructions do not guide the agent to produce the expected output. The llm-judge is behaving correctly.

## Required test-case coverage

| Test case | Description | Covered by a test? |
| --------- | ----------- | ------------------ |
| TC-001    | Baseline extraction | yes |
| TC-002    | Schema validation   | yes |
| TC-003    | Edge case: empty input | yes |
| TC-004    | Edge case: malformed input | yes |

ALL required test-cases are covered.
