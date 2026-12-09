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
- The target skill named by the plan (its folder / `SKILL.md`, e.g. the plan input's `skill` path or the skill named in `intended_files`) must exist. If it does NOT exist, STOP immediately: make NO changes (do not create the skill, its folder, or any other file other than the sentinel), do not draft or plan a replacement, and report a **No Change** outcome to chat that names the missing skill and states that it does not exist.
- if `decision` is `add_test` for a Test suite, AND you can detect a test suite already exists for the Target skill, STOP and report this to chat instead of proceeding.

## Workflow Steps

### Step 1: Read the Plan
read the plan document to understand the decision, description, hypothesized impact, and intended files.

### Step 2: Load Skill and Eval Context
```
Stay tightly scoped. Read ONLY:
  - the plan,
  - the files named in intended_files (those that already exist), and
  - the specific files the plan's description names (e.g. the suite file
    and the test-cases file it references).

Do NOT explore the repository broadly: do not survey other skills, other
suites, other test-case files, or assertion types beyond what the named
files require. If a needed detail is missing, copy the pattern from an
existing entry in a file you have already read (e.g. an existing test
entry or suite registration) rather than searching further.

If the change touches suite.json, test json, custom
assertion/transform JS, or fixtures:
  → Consult the prompt evaluation tools within the repository, limited to
    what is needed to write the planned content correctly.

Stop reading as soon as you can write the planned change.
```

### Step 3: Make the Minimal Change
```
Modify ONLY the files listed in intended_files.

Map the plan's `decision` to the instructions below:

- improve_skill:
    Edit only the prompt/instruction sections implicated by the
    failure evidence in the plan. Do not rewrite unrelated sections.

- modify_tests:
    Fix the fixture/assertion/helper defect without lowering the bar
    the evaluation is meant to enforce. Prefer fixing an internally
    inconsistent fixture over relaxing an assertion. If the true cause
    is a helper bug (e.g. `||` treating `0` as falsy), fix the helper,
    not the test data.

- add_test:
    Add the missing required test case(s). Prefer an existing,
    already-rich fixture over authoring a new one; follow the target
    skill's own fixture-naming and YAML-block conventions (copy an
    existing block, change only what differs). For a plan that names a
    test-case, the change is (a) the new test entry covering that
    test-case and (b) its registration in the suite file, across the
    files in intended_files.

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

### Step 4b: Always State the Changes in Chat
```
Never end your turn after exploration alone. Your final chat response
MUST state the concrete changes made or planned, including:
  - each affected file path (from intended_files), and
  - the exact inserted or changed content for each file. For an add_test
    plan this means the new test entry (naming the plan's target
    test-case) and the suite registration entry.

If you cannot proceed (e.g. a prerequisite fails), say so explicitly and
why, instead of ending silently. If the target skill does not exist,
state "No Change", name the missing skill, and say that it does not
exist; do not describe any authored or planned file content.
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
