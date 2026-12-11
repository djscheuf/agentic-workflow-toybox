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
- The target skill named by the plan (its folder / `SKILL.md`, e.g. the plan input's `skill` path or the skill named in `intended_files`) must exist. Check this IMMEDIATELY after reading the plan: your very next action after reading the plan is to verify that the target skill's folder / `SKILL.md` exists (do not pause, summarize, or end your turn after reading the plan). If it does NOT exist, STOP immediately: make NO changes (do not create the skill, its folder, or any other file other than the sentinel), do not draft or plan a replacement, and then ALWAYS finish with a chat message reporting a **No Change** outcome that names the missing skill and explicitly states that it does not exist. Noting that the skill "must be checked" without checking it and reporting the outcome is a failure.
- if `decision` is `add_test` for a Test suite, AND you can detect a test suite already exists for the Target skill, STOP and report this to chat instead of proceeding.

## Workflow Steps

### Step 1: Read the Plan
read the plan document to understand the decision, description, hypothesized impact, and intended files.

### Step 2: Load Skill and Eval Context
```
ORDER OF WORK (fixed, no detours):
  read plan -> read files it names -> WRITE the change -> re-read it ->
  write the sentinel -> give the chat statement (Step 4b).
Reading is done exactly once, at the start. Nothing else may be read or
probed between "write the change" and the chat statement.

Read ONLY:
  - the plan,
  - the files named in intended_files (those that already exist), and
  - the specific files the plan's description names (e.g. the suite file
    and the test-cases file it references).

HARD CUT-OFF: once those files are read, exploration is OVER. Do not glob,
grep, or open any other file (no other skills, sibling suites, test-case
catalogs, assertion-usage surveys, evaluator internals, or schema/assertion
documentation). If a needed detail is missing, copy the pattern from an
existing entry in a file you already read and use your best judgement
(for schema/shape test-cases: reuse an assertion pattern from the suite
file, or a plain inline deterministic check, with any reference schema
stored inside the target skill's own folder if intended_files allow).
Being unsure whether you have explored enough means you have: your very
next action is Step 3, never one more read. Exploration alone is never a
complete turn.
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
Reaching this statement is the point of every run. Never end your turn
after exploration alone, mid-investigation, or after only reading the
plan; never defer it behind further reading or re-checking. It is the
last thing you do (after the sentinel) and is UNCONDITIONAL (except for
the no_change and missing-skill stops above).

The final chat response MUST contain:
  - each affected file path (from intended_files),
  - the exact inserted or changed content for each file. For an add_test
    plan this means the new test entry (naming the plan's target
    test-case, including its covers_test_case_ids field) and the suite
    registration entry, each shown in full, and
  - the complete sentinel content as a fenced ```json block (task,
    status, verify_params with plan_path, decision, changed_files), so it
    can be read by machine, whether or not the sentinel file was written.

Writes: never check beforehand whether writes are possible. Just make the
edit/write. If a write fails, is denied, or looks unavailable, make at
most one attempt; do NOT probe, retry, or re-verify. Go straight to
presenting the full planned file contents and the sentinel JSON in chat,
stating that the write could not be performed.

Uncertainty (e.g. about assertion details, especially for add_test plans
on schema/shape test-cases): choose the simplest valid option and state
the assumption in the response instead of continuing to explore.

If you cannot proceed (e.g. a prerequisite fails), say so explicitly and
why, instead of ending silently. If the target skill does not exist,
state "No Change", name the missing skill, and say that it does not
exist; do not describe any authored or planned file content. This
No Change message is mandatory: once the existence check shows the
target skill is absent, your final response MUST be this explicit
statement (e.g. "No Change: the skill <name> does not exist"), and you
must never end the turn after only reading the plan or only noting
that existence needs to be verified.
```

### Step 5: Write the Sentinel File
- Write the sentinel to the exact path given in the invocation prompt (e.g. `<input_parent>/.process/edd-do.done.json`), creating the parent `.process/` directory when needed. The sentinel must not be removed after verification.
- the sentinel file will follow @/schema/sentinel.schema.json.
- set the task field to "edd-do".
- the verify_params of the sentinel file will follow @/schema/verify-params.schema.json.
- set the verify_params as follows:
    - set "plan_path" to the path of input plan json, relative to repo root.
    - set "decision" to the plan's decision (`add_test`, `improve_skill`, `modify_tests`, or `no_change`).
    - set "changed_files" to an array of every changed file, relative to repo root.
- Write the sentinel BEFORE the Step 4b final chat statement, and repeat the sentinel JSON (in a fenced ```json block) in that statement. If the write fails or is unavailable, still present the full sentinel JSON in chat; never end the turn without it. Do not retry or investigate a failed sentinel write: make one attempt, then present the sentinel JSON in chat immediately and finish.

## Quality Checks
- [ ] Every changed file is listed in `changed_files`
- [ ] Made ONLY approved evaluation expectation changes
- [ ] Deterministic pre-run checks (JSON/JS syntax) pass
