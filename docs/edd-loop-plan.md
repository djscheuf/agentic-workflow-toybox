# EDD Loop Workflow Plan

## Overview
The EDD workflow (`workflows/edd/edd-workflow.mjs`) performs a single iteration of
Eval-Driven Development: `inspect → baseline-eval → plan → do → check → review`.
The EDD *loop* runs that workflow repeatedly, managing iteration count, budgets,
and cross-iteration state, until a termination condition is hit.

Responsibilities are separated deliberately:

- **Loop** — looping. Iteration count, overall time budget, cross-run state,
  run indexing, termination decisions, final report.
- **EDD workflow** — one iteration. Step sequencing, per-run limits
  (`limits.max_seconds`, `limits.max_tokens`), producing `result.json`.

## Interface

```
node workflows/edd-loop/edd-loop.mjs <edd-config.json> <loop-config.json>
```

- `edd-config.json` — the existing EDD workflow config (see
  `workflows/edd/schemas/config.schema.json`), extended as described below.
- `loop-config.json` — loop-specific controls:
  - `max_iterations`
  - `max_total_seconds` (overall wall-clock budget for the whole loop)
  - `max_total_tokens` (overall token budget across all runs + wobble checks)
  - `state_root` for the loop's own state directory
  - per-iteration overrides/clamps for the EDD `limits` (optional)

## Requirement 1 — Cross-Iteration Baseline (provided baseline results)

Each iteration currently pays for a full baseline eval run. To avoid that, the
loop carries forward the last accepted candidate results and hands them to the
next iteration as its baseline.

- Add a flag/field to the EDD workflow config to accept a **baseline result
  file** produced by a previous run.
- Extend `inspect` to validate that file and, when provided, **skip the
  baseline-eval step**.
- **Verification (rev 1):** path match — the provided baseline must reference
  the same suite path as the configured suite.
- **Verification (rev 2, deferred until loop exists):** compute a hash over the
  eval suite and its underlying test documents as a verification key — path +
  hash match proves the suite is substantively the same, not just same-named.
- The loop decides which prior result file becomes the next baseline — initially
  the most recent accepted/improved candidate results; on the first iteration
  there is no baseline file, so the workflow runs baseline-eval normally.

## Requirement 2 — Budget Enforcement Split

- **Tokens (per-run)** — enforced inside the EDD workflow by the existing
  `checkBudget` (per-run `max_tokens`, always as configured by the human).
  The loop does not watch tokens mid-run and never rewrites the run's limits.
- **Tokens (overall)** — `max_total_tokens` enforced by the loop at two
  control-plane checkpoints, evaluated against cumulative spend:
  1. before starting each EDD run
  2. before starting each wobble-check eval run

  A run may overshoot (mid-run spend isn't visible to the loop), but no new
  token-spending operation starts once the cumulative total has reached the
  budget. This bounds total spend at operation granularity.
- **Run-limit headroom check** — the run's configured `limits.max_tokens` is
  left exactly as the human set it; the loop never clamps it. Instead, the
  loop refuses to start an EDD run when the remaining overall budget is less
  than that configured `max_tokens` — i.e. it only starts a run it expects can
  complete within budget. Same check for `max_seconds` against remaining
  overall time, where both limits are configured.
- **Both per-run limits are loop-level requirements** — the loop bails out at
  startup with a config error if the EDD config does not define
  `limits.max_tokens` or `limits.max_seconds`. Without per-run caps the
  headroom checks have no grounding, so running without them is rejected
  rather than defaulted.
- **Iteration count** — enforced by the loop (hard cap on spawned runs).
- **Overall time** — enforced by the loop. The loop should also clamp each
  iteration's `max_seconds` to the remaining overall budget so a run
  self-terminates rather than needing to be killed. A wall-clock kill on the
  child process remains a backstop for hangs.

## Requirement 3 — Regression & Failure Policy (ratchet)

- **Regression** (`check` outcome `regressed` → run result `failure`) — punch
  out of the loop and finalize at current state. Regressions currently require
  human intervention; the loop must not silently continue on a regressed skill.
- **Failed EDD run** (workflow error, not a clean regressed outcome) — the loop
  inspects the failure and may retry once (e.g. re-run). If the failure
  persists, punch out for human intervention.
- Failure-phase detection uses the run's `progress.json` — it records which
  phases completed, so the loop knows whether a failure happened before or
  after `do` (i.e. whether skill files may have been mutated).
- In both cases the loop's final report needs enough detail to diagnose: which
  run failed, the phase, the error, and pointers into that run's state
  directory (`result.json`, `workflow.log`, `check.json`).

## Requirement 4 — No-Change Policy

- `no_change` from `plan` terminates the loop, and the final result indicates
  the loop ended on no-change.
- Leave a **placeholder hook**: a `modelLadder` (name TBD) function that today
  only logs `TODO: Implement Model Ladder` when a no-change result is hit.
  Future work may escalate to a stronger model instead of terminating — do not
  design that yet, just leave the seam.

## Requirement 5 — Loop State & Reporting

Follow the same state-document convention as the EDD workflow: a loop state
directory (under loop `state_root`) with JSON documents written between steps.

- **Run index** — a document listing every EDD run the loop spawned:
  - run_id, path to the run's state directory
  - run result (`success`/`neutral`/`no_change`/`failure`)
  - pointers to the run's eval results — baseline and candidate
    (`baseline.results.json`, `candidate.results.json`) — linked, not copied
  - pointers to any loop-owned wobble-check eval results triggered by that run
- **Loop state** — cumulative counters: total elapsed time, total tokens,
  iterations completed. Total tokens = each run's `result.json` `token_usage`
  **plus** the usage from any loop-owned wobble-check eval runs.
- **Final report** — written at loop termination:
  - totals (time, tokens, iteration count)
  - termination reason (iteration cap, time budget, token budget, regression,
    persistent failure, no-change)
  - final outcome pointer — link to the final accepted
    `candidate.results.json` (or baseline if nothing was ever accepted), not a
    duplicated copy

## Requirement 6 — Loop-Owned Commits

The loop commits the skill changes after each successful iteration — the EDD
workflow itself never commits.

- Commit only the changed files within `modification_scope` (the run's
  `result.json` `changes` list, intersected with scope).
- Commit message format:

  ```
  edd(<planned change>): <planned change description>
  ```

  The planned change type and description come from that run's `plan.json`.
- Commit only on successful runs — including runs that initially appeared to
  fail but proved intermittent (see wobble handling below). No commit on
  regression, persistent failure, or no-change termination.

### Eval suite wobble

An eval "wobble" = a run whose eval failure is intermittent — e.g. re-running
the baseline eval shows the baseline itself failing the same way, so the
candidate change isn't the cause.

- **Wobble detection is loop-owned and explicit**: when a run fails on eval,
  the loop itself invokes the eval suite against the *pre-change* baseline
  state to check whether the baseline fails the same way. This leaks eval
  mechanics into the loop slightly — accepted, for the protection it provides
  against misattributing eval flakiness to candidate changes.
- **The wobble-check eval run costs tokens, and the loop owns that cost.** Its
  usage must be captured (from the eval results it produces) and added to the
  loop's cumulative token total and recorded in the run index — it counts
  against the overall budget exactly like an EDD run's usage.
- On detected wobble: commit the iteration's changes with the wobble noted —
  append ` - eval suite wobble detected` to the commit message.
- If the wobble persists — the *next* iteration exhibits similar
  characteristics — commit that iteration's change with the normal message,
  then punch out for human intervention. The loop's final report must call out
  the continued eval suite instability.

## Open Questions / Deferred

- Model Ladder behavior on no-change (placeholder only, see Requirement 4).
- Whether the loop ever passes accumulated run *history* into `plan` input
  (ADR-019's `progress_record` did this in the Cadence version); currently each
  iteration is memoryless beyond the mutated skill files and the carried
  baseline.
- Rollback on regression: today nothing reverts a regressed candidate — the
  loop stops instead. If auto-rollback is ever wanted, decide whether it lives
  in the loop (git-level) or the workflow.
