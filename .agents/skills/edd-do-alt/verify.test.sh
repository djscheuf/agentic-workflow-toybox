#!/usr/bin/env bash
# verify.test.sh - Tests for edd-do/verify.sh
#
# Creates throwaway git repositories, installs fake EDD process artifacts,
# and asserts that verify.sh accepts the valid cases and rejects the invalid ones.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VERIFY_SCRIPT="$SCRIPT_DIR/verify.sh"
ORIGINAL_DIR="$(pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

PASS=0
FAIL=0

# Ensure we always return to the original working directory on exit.
cleanup() {
    cd "$ORIGINAL_DIR" || true
}
trap cleanup EXIT

# Create a temp repo, cd into it, and return the temp path via a variable.
mk_temp_repo() {
    local tmp
    tmp=$(mktemp -d)
    cd "$tmp"
    git init -q
    CURRENT_TMP=$tmp
}

# Common fixture layout: an improve_skill plan/sentinel pair scoped to
# .agents/skills/skill/SKILL.md.
write_process_artifacts() {
    mkdir -p .process/edd/run-1
    cat > .process/edd/run-1/plan.json <<'EOF'
{"decision":"improve_skill","description":"Improve skill output quality","hypothesized_impact":{"explanation":"Failing test should pass"},"intended_files":[".agents/skills/skill/SKILL.md"]}
EOF
    cat > .process/edd-do.done.json <<'EOF'
{"task":"edd-do","status":"completed","verify_params":{"plan_path":".process/edd/run-1/plan.json","decision":"improve_skill","changed_files":[".agents/skills/skill/SKILL.md"]}}
EOF
}

# Create a tracked, committed skill file so git can report real modifications.
write_tracked_skill_file() {
    mkdir -p .agents/skills/skill
    echo "original skill content" > .agents/skills/skill/SKILL.md
    git add .agents/skills/skill/SKILL.md
    git commit -q -m "baseline skill"
}

# Variant: a no_change plan/sentinel pair with empty scope.
make_no_change() {
    cat > .process/edd/run-1/plan.json <<'EOF'
{"decision":"no_change","description":"Nothing to improve this iteration","hypothesized_impact":{"explanation":"Baseline stays green"},"intended_files":[]}
EOF
    cat > .process/edd-do.done.json <<'EOF'
{"task":"edd-do","status":"completed","verify_params":{"plan_path":".process/edd/run-1/plan.json","decision":"no_change","changed_files":[]}}
EOF
}

# Variant: an add_test plan/sentinel pair scoped to the _tests dir.
make_add_test() {
    cat > .process/edd/run-1/plan.json <<'EOF'
{"decision":"add_test","description":"Add a test for TC-004","hypothesized_impact":{"explanation":"TC-004 becomes covered"},"intended_files":[".agents/skills/skill/_tests/suite.json"]}
EOF
    cat > .process/edd-do.done.json <<'EOF'
{"task":"edd-do","status":"completed","verify_params":{"plan_path":".process/edd/run-1/plan.json","decision":"add_test","changed_files":[".agents/skills/skill/_tests/suite.json"]}}
EOF
    mkdir -p .agents/skills/skill/_tests
    echo '{"tests":[]}' > .agents/skills/skill/_tests/suite.json
}

# Variant: no_change plan but the sentinel lies about changed files.
make_no_change_dirty() {
    make_no_change
    jq '.verify_params.changed_files=[".agents/skills/skill/SKILL.md"]' \
        .process/edd-do.done.json > tmp.json && mv tmp.json .process/edd-do.done.json
    echo modified > .agents/skills/skill/SKILL.md
}

run_case() {
    local name="$1"
    local expected_rc="$2"
    shift 2

    # Every case runs in its own temp repo, cd'd here in the current shell.
    mk_temp_repo
    write_process_artifacts
    write_tracked_skill_file

    # Apply per-test setup commands passed as args.
    "$@"

    set +e
    bash "$VERIFY_SCRIPT" .process/edd-do.done.json >/dev/null 2>&1
    local actual_rc=$?
    set -e

    rm -rf "$CURRENT_TMP"
    cd "$ORIGINAL_DIR"

    if [[ $actual_rc -eq $expected_rc ]]; then
        echo -e "${GREEN}PASS${NC} $name (rc=$actual_rc)"
        PASS=$((PASS + 1))
    else
        echo -e "${RED}FAIL${NC} $name: expected rc=$expected_rc, got rc=$actual_rc"
        FAIL=$((FAIL + 1))
    fi
}

pass_case() {
    run_case "$1" 0 "${@:2}"
}

fail_case() {
    run_case "$1" 2 "${@:2}"
}

# --- Positive cases ----------------------------------------------------------
pass_case "valid improve_skill change matches changed_files" bash -c 'echo modified > .agents/skills/skill/SKILL.md'

pass_case "no_change with empty changed_files" make_no_change

pass_case "add_test change under _tests dir" make_add_test

# --- Negative cases ----------------------------------------------------------
fail_case "missing plan file" rm .process/edd/run-1/plan.json

fail_case "sentinel decision mismatches plan decision" bash -c 'jq ".verify_params.decision=\"add_test\"" .process/edd-do.done.json > tmp.json && mv tmp.json .process/edd-do.done.json && echo modified > .agents/skills/skill/SKILL.md'

fail_case "no_change with non-empty changed_files" make_no_change_dirty

fail_case "changed file not in plan intended_files" bash -c 'jq ".verify_params.changed_files=[\".agents/skills/skill/SKILL.md\",\".agents/skills/skill/extra.md\"]" .process/edd-do.done.json > tmp.json && mv tmp.json .process/edd-do.done.json && echo modified > .agents/skills/skill/SKILL.md && echo x > .agents/skills/skill/extra.md'

fail_case "changed file outside target skill directory" bash -c 'jq ".verify_params.changed_files=[\".agents/skills/other/SKILL.md\"]" .process/edd-do.done.json > tmp.json && mv tmp.json .process/edd-do.done.json && mkdir -p .agents/skills/other && echo x > .agents/skills/other/SKILL.md'

fail_case "improve_skill may not change _tests files" bash -c 'jq ".intended_files=[\".agents/skills/skill/_tests/new.json\"]" .process/edd/run-1/plan.json > tmp.json && mv tmp.json .process/edd/run-1/plan.json && jq ".verify_params.changed_files=[\".agents/skills/skill/_tests/new.json\"]" .process/edd-do.done.json > tmp.json && mv tmp.json .process/edd-do.done.json && mkdir -p .agents/skills/skill/_tests && echo "{}" > .agents/skills/skill/_tests/new.json'

fail_case "extra unexpected working-tree change" bash -c 'echo modified > .agents/skills/skill/SKILL.md && echo surprise > extra.txt'

fail_case "expected change was reverted before verification" git -C . checkout -- .agents/skills/skill/SKILL.md

fail_case "decision is a change but changed_files empty" bash -c 'jq ".verify_params.changed_files=[]" .process/edd-do.done.json > tmp.json && mv tmp.json .process/edd-do.done.json && echo modified > .agents/skills/skill/SKILL.md'

# --- Summary ----------------------------------------------------------------
echo ""
if [[ $FAIL -eq 0 ]]; then
    echo -e "${GREEN}All $PASS tests passed.${NC}"
else
    echo -e "${RED}$FAIL test(s) failed, $PASS passed.${NC}"
    exit 1
fi
