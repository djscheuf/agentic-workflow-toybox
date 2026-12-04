# Derive test-cases.json from test_cases.md

You are given a markdown test-case document at `{{input}}`. Convert it into the
required test-case catalog and write the result as JSON to `test-cases.json` in
the **same folder** as the input file (i.e. beside `{{input}}`).

## Output contract

The output file must be a bare JSON array of group objects, conforming to
`workflows/edd/schemas/test-cases.schema.json`:

```json
[
  {
    "group": "<section name>",
    "tests": [
      {
        "id": "TC-001",
        "description": "<one-line summary>",
        "given": ["<precondition>"],
        "when": "<the action or scoring event>",
        "then": ["<expectation 1>", "<expectation 2>"]
      }
    ]
  }
]
```

## Derivation rules

- Each `##` (or `###`) heading in the markdown starts a new `group`, named after
  the heading text. Test cases following a heading belong to that group.
- Each `GIVEN ... THEN ...` block (optionally followed by `AND ...` lines)
  becomes one test case in document order.
  - `GIVEN` text → `given` array (one entry; split into multiple entries only
    when the source lists several distinct preconditions).
  - `WHEN` text → `when`. If the source has no explicit WHEN, synthesize a
    neutral one describing the scoring/evaluation event, e.g.
    `"the <skill> under test produces its output"` or
    `"the grader scores the <dimension> dimension"`.
  - `THEN` and every subsequent `AND` → one entry each in `then`.
- Checklist-style sections (bulleted `-` items with no GIVEN/THEN) become one
  test case per logical scenario: synthesize `given` from the scenario
  described by the group/heading context, and put the checklist expectations
  in `then`.
- Assign `id` values `TC-001`, `TC-002`, … sequentially across the whole
  document in order of appearance. Ids are stable identifiers — never reuse
  or skip numbers.
- `description` is a one-line summary you synthesize: name the condition and
  the expected outcome (e.g. "Analysis missing goal scores 0 on Goal").
- `id` must match `^TC-[A-Za-z0-9][A-Za-z0-9_-]*$`. `then` must be non-empty.
  `given` may be empty only when the case truly has no precondition.

## Constraints

- Write ONLY the JSON file — valid JSON, no comments, no trailing commas.
- If `test-cases.json` already exists beside the input, overwrite it.
- After writing, re-read the file and confirm it parses as JSON and contains
  at least one group with at least one test. Fix and rewrite if it does not.
- Do not modify the input markdown or any other file.
- Report the file path written and the number of groups and test cases.
