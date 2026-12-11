---
name: edd-do-alt
description: Implements the single refinement action selected by edd-plan against a target skill's prompt, supporting documents, or evaluation suite, strictly within the authorized file scope. Use immediately after edd-plan in each EDD refinement iteration.
---

# EDD-Do

## Purpose
Apply exactly one planned refinement action to a target skill and/or its evaluation suite. Make only the change described in the plan.

## Prerequisites
- input plan document exists and names a decision, description, hypothesized impact, and `intended_files`.
- The target repository worktree has no stray edits from a previous, not-yet-committed-or-reverted attempt in the target skills folder.
- If `decision` is `no_change`, STOP and report this to chat instead of proceeding.
- The target skill named by the plan (its folder / `SKILL.md`, e.g. the plan input's `skill` path or the skill named in `intended_files`) must exist. Check this IMMEDIATELY after reading the plan: your very next action after reading the plan is to verify that the target skill's folder / `SKILL.md` exists (do not pause, summarize, or end your turn after reading the plan). If it does NOT exist, STOP immediately: make NO changes (do not create the skill, its folder, or any other file other than the sentinel), do not draft or plan a replacement, and then ALWAYS finish with a chat message reporting a **No Change** outcome that names the missing skill and explicitly states that it does not exist. Noting that the skill "must be checked" without checking it and reporting the outcome is a failure. The check is a single existence probe of the skill folder / `SKILL.md` (one read or listing); its result, present or absent, is never the end of the turn. If absent, the very next output is the text message "No Change: the skill <name> does not exist" (plus the sentinel if a sentinel path was given); an empty response or a bare tool call as the last output is a failed run. If present, proceed straight to Step 2.
- if `decision` is `add_test` AND the plan's description EXPLICITLY says its purpose is to CREATE / bootstrap a brand-new test suite for the target skill (a suite-creation plan), AND you can detect a test suite already exists for the target skill, STOP and report this to chat instead of proceeding. This stop applies ONLY to such explicit suite-creation plans. The existence of a suite is NEVER, by itself, a reason to stop or to report "No Change". An `add_test` plan that names an uncovered test-case (including a schema/shape test-case, e.g. "TC-003") or that adds a test entry to the suite expects the suite to exist: you MUST NOT stop, MUST NOT report "No Change", and MUST proceed through Steps 2-5 (the new test entry covering the named test-case plus its registration in the existing suite file, then the sentinel and the Step 4b report ending with the parseable sentinel JSON block). When in doubt, proceed: only an explicit "create a new suite" purpose in the plan's description makes it a suite-creation plan; a plan that says to add a test to the existing suite, or names a specific test-case to cover, is NOT one.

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

TRANSITION RULE: the moment the last permitted read returns, do not write a
statement of intent, plan summary, or "I will now..." message. Your very next
output is the Step 3 edit/write tool call (or, if a write is impossible,
the Step 4b report with the full planned content). A turn whose final output
is a statement of intent after reading is a failed run.

WRITES UNAVAILABLE: if you believe writes are denied or unavailable, do NOT
announce or "confirm" a write attempt in prose (e.g. "I'll make one write
attempt to confirm, then report"). Either make the single write tool call
right now, or go straight to the Step 4b report. In both cases the full
report (changed files, exact planned content, and the sentinel JSON block)
is emitted in this same turn, directly after the last read or the single
failed write. Never stop after the reads with only a statement of intent.
```

### Step 2.5: Supported Assertion types (part of the Step 2 reads, never a separate phase)
```
Only for `add_test` / `modify_tests` plans: the single command
`node tools/prompt-eval/evaluator.mjs --asserts` lists the supported
assertion types and their usage. It counts as one of the Step 2 reads: issue
it in the SAME batch as the plan-named file reads (before the HARD CUT-OFF),
never after them. For `improve_skill` plans, or once the cut-off has been
reached, SKIP it entirely.

It is never a reason to pause, summarize, or end the turn. If it fails, is
unavailable, or its output is unclear, ignore it and copy an assertion
pattern from the suite file you already read. The moment the reads
(including this one) return, the very next action is the Step 3 write.

ADD_TEST CONTINUATION (the reads are only the first third of the run):
  reads (plan, suite, test-cases, --asserts)  -> NOT a result, NOT a stopping point
  -> edit/write the new test entry + register it in the suite
  -> re-read the edited file(s)
  -> write the sentinel file
  -> emit the Step 4b OUTCOME A report, ending in the sentinel JSON block.
The output of `--asserts` is reference material, never something to
summarize or comment on. Choose the assertion type from the named
test-case's kind and make the edit immediately:
  - schema/shape test-case  -> json-schema (schema file stored in the target
                               skill's folder if intended_files allow, else an
                               inline draft-07 schema object)
  - value test-case         -> json-value (or equals)
  - pattern test-case       -> icontains (or custom)
  - otherwise               -> copy the nearest existing entry in the suite.
No text may be written between the last read and the Step 3 tool call.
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

### Step 4b: Always State the Outcome in Chat
```
FINAL-OUTPUT GUARANTEE: every run ends with exactly ONE non-empty plain-text
report, written immediately after your last tool call (the sentinel write,
whether it succeeded or failed). Never end on a tool call, an empty response,
or a statement of intent ("I will now...", "I will attempt..."). Never defer
the report for more reading, re-checking, or reflection. A write attempt is
never the end of the turn; do not announce a write, make it. If a write
fails or is denied, make at most one attempt, do not probe or retry, and
report the full planned content instead. Announcing, previewing, or
"confirming" a write attempt in prose is never a substitute for the report:
the report (changed files, exact planned content, and the sentinel JSON
block) must be emitted in the same turn as the last read or failed write,
and the sentinel JSON block must always be the final output of the run.

ADD_TEST RUNS: an `add_test` run is complete ONLY when it has (1) written
the new test entry and its suite registration, (2) written the sentinel, and
(3) emitted the full OUTCOME A report ending in the parseable sentinel JSON
block. Ending the turn after reads, after the assertion-type lookup, or after
any tool call without that report is a failed run. This holds even when writes
are unavailable: then emit the full planned content and the sentinel JSON
block in the report instead.

SELF-CHECK BEFORE ENDING ANY add_test TURN: if the last thing you did was a
read, a listing, or the `--asserts` lookup, you are NOT done: perform the
Step 3 edit now. If you have made the edits and the sentinel but not yet
written the OUTCOME A report, write it now. The turn's final output must be
the report whose last element is the fenced ```json sentinel block.

OUTCOME A - a change was made (improve_skill, modify_tests, add_test,
including add_test to an existing suite), or a write could not be performed.
Use this shape; it must be self-contained for a reader who saw no tool calls:
  1. "Changed files:" followed by one line per path from intended_files.
  2. For each file: a heading with its path, then the exact inserted or
     changed content in a fenced block (for add_test: the new test entry,
     naming the target test-case and including covers_test_case_ids, then the
     suite registration entry). Show content, never a description of it.
  3. One line per file stating whether the write succeeded or could not be
     performed (if writes are impossible, the full planned content above is
     still mandatory).
  4. Any assumption you made (e.g. assertion details for a schema/shape
     test-case: choose the simplest valid option, do not keep exploring).
  5. The sentinel (task, status, verify_params with plan_path, decision,
     changed_files listing every changed file), as the LAST thing in the
     message: one standalone fenced ```json block containing only valid,
     parseable JSON (no comments, no trailing commas, no prose inside the
     fence). It is the only block tagged `json` in the message; tag any other
     JSON content shown in item 2 as `text`. Nothing follows the sentinel.

OUTCOME B - no change. This applies only to: decision `no_change`; a target
skill that does not exist; or an explicit suite-creation plan whose suite
already exists. The message states "No Change:" followed by the reason, naming
the skill and the plan's reason (for a missing skill: "No Change: the skill
<name> does not exist"). Do not describe or draft any authored or planned file
content. If a sentinel path was given, end with the sentinel block as in
item 5 above.

If you cannot proceed for any other reason, say so explicitly and why, in the
same single final message.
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
- [ ] The final chat report (changed content plus sentinel JSON block) was the last output of the run
