---
name: edd-do
description: Implements the single refinement action selected by edd-plan against a target skill's prompt, supporting documents, or evaluation suite, strictly within the authorized file scope. Use immediately after edd-plan in each EDD refinement iteration.
---

# EDD-Do

## Purpose
Apply exactly one planned refinement action to a target skill and/or its evaluation suite. Make only the change described in the plan.

## Prerequisites
- input plan document exists and names a decision, description, hypothesized impact, and `intended_files`.
- The target repository worktree has no stray edits from a previous, not-yet-committed-or-reverted attempt in the target skills folder.
- If `decision` is `no_change`, STOP and report this to chat instead of proceeding.
- if `decision` is `add_test` for a Test suite, AND you can detect a test suite already exists for the Target skill, STOP and report this to chat instead of proceeding.

## Workflow Steps

### Step 1: Read the Plan
read the plan document to understand the decision, description, hypothesized impact, and intended files.

### Step 2: Load Skill and Eval Context
```
Read the target skill's SKILL.md / prompt and any supporting documents
named in intended_files.

If the change touches suite.json, test json, custom
assertion/transform JS, or fixtures:
  → Consult the prompt evaluation tools within the repository
```

### Step 3: Make the Minimal Change
```
Modify ONLY the files listed in intended_files.

By action type:

- modify_skill:
    Edit only the prompt/instruction sections implicated by the
    failure evidence in the plan. Do not rewrite unrelated sections.

- fix_test:
    Fix the fixture/assertion/helper defect without lowering the bar
    the evaluation is meant to enforce. Prefer fixing an internally
    inconsistent fixture over relaxing an assertion. If the true cause
    is a helper bug (e.g. `||` treating `0` as falsy), fix the helper,
    not the test data.

- add_tests:
    Add the missing required test case(s). Prefer an existing,
    already-rich fixture over authoring a new one; follow the target
    skill's own fixture-naming and YAML-block conventions (copy an
    existing block, change only what differs).

- Editing a file not listed in intended_files IS FORBIDDEN  
- Refactoring, renaming, or "improving" anything the plan did not ask for IS FORBIDDEN
- Weakening an expectation to make a failure disappear instead of
  fixing the underlying fixture, helper, or skill behavior IS FORBIDDEN
```

### Step 4: Re-read and Validate Every Edit
```
Do NOT run the evaluation suite or any shell command here —
validation is a separate deterministic workflow step
that runs after this skill completes.

Instead, re-read each file you edited and confirm by inspection:
- JSON files are valid (balanced braces, quoted keys, no trailing commas)
- Helper JS is syntactically consistent

Fix and re-check until every edited file reads cleanly.
```

### Step 4: Write the Sentinel File
- Write the sentinel to the exact path given in the invocation prompt (e.g. `<input_parent>/.process/edd-do.done.json`), creating the parent `.process/` directory when needed. The sentinel must not be removed after verification.
- the sentinel file will follow @/schema/sentinel.schema.json.
- set the task field to "edd-do".
- the verify_params of the sentinel file will follow @/schema/verify-params.schema.json.
- set the verify_params as follows:
    - set "plan_path" to the path of input plan json, relative to repo root.
    - set "decision" to the plan's decision (`add_test`, `improve_skill`, `modify_tests`, or `no_change`).
    - set "changed_files" to an array of every changed file, relative to repo root.

## Quality Checks
- [ ] Every changed file is listed in `changed_files`
- [ ] Made ONLY approved evaluation expectation changes
- [ ] Deterministic pre-run checks (JSON/JS syntax) pass
