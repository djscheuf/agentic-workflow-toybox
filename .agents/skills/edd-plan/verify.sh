#!/usr/bin/env bash
# verify.sh - Verify edd-plan skill completion against its sentinel.
#
# Checks:
#   1. The plan path recorded in the sentinel exists and is valid JSON.
#   2. The plan conforms to schema/plan.schema.json (required fields,
#      decision enum, hypothesized_impact shape, intended_files rules).
#   3. The sentinel's recorded decision matches the plan's decision.
#
# Requires: jq (available via nix-shell on this system).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCHEMA_PATH="$SCRIPT_DIR/schema/plan.schema.json"

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

FAILURES=()

fail() {
    FAILURES+=("$1")
}

exit_if_failed() {
    if [[ ${#FAILURES[@]} -gt 0 ]]; then
        echo -e "${RED}edd-plan verification failed:${NC}" >&2
        printf '%s\n' "${FAILURES[@]}" >&2
        exit 2
    fi
}

usage() {
    echo "Usage: verify.sh <sentinel_file>" >&2
    exit 2
}

# Check a plan document against schema/plan.schema.json.
verify_plan_schema() {
    local plan_abs="$1"
    local plan
    plan=$(jq '.' "$plan_abs")

    if [[ ! -f "$SCHEMA_PATH" ]]; then
        fail "Schema file not found: $SCHEMA_PATH"
        return
    fi

    # Required top-level properties.
    local required_props=("decision" "description" "hypothesized_impact" "intended_files")
    for prop in "${required_props[@]}"; do
        if ! jq -e "has(\"$prop\")" <<< "$plan" &>/dev/null; then
            fail "Schema validation failed: missing required property '$prop'"
        fi
    done

    # decision must be one of the schema enum values.
    local decision
    decision=$(jq -r '.decision // empty' <<< "$plan")
    if [[ -n "$decision" && ! "$decision" =~ ^(add_test|improve_skill|modify_tests|no_change)$ ]]; then
        fail "Schema validation failed: invalid decision '$decision'"
    fi

    # description must be a non-empty string.
    if jq -e 'has("description")' <<< "$plan" &>/dev/null; then
        if ! jq -e '.description | type == "string" and length > 0' <<< "$plan" &>/dev/null; then
            fail "Schema validation failed: 'description' must be a non-empty string"
        fi
    fi

    # hypothesized_impact must be an object with non-empty explanation.
    if jq -e 'has("hypothesized_impact")' <<< "$plan" &>/dev/null; then
        if ! jq -e '.hypothesized_impact | type == "object"' <<< "$plan" &>/dev/null; then
            fail "Schema validation failed: 'hypothesized_impact' must be an object"
        elif ! jq -e '.hypothesized_impact.explanation | type == "string" and length > 0' <<< "$plan" &>/dev/null; then
            fail "Schema validation failed: 'hypothesized_impact.explanation' must be a non-empty string"
        fi

        # impacted_test_case_ids, when present, must match ^TC-...
        local bad_ids
        bad_ids=$(jq -r '.hypothesized_impact.impacted_test_case_ids // [] | map(select(type != "string" or (test("^TC-[A-Za-z0-9][A-Za-z0-9_-]*$") | not))) | .[]' <<< "$plan" 2>/dev/null || true)
        for id in $bad_ids; do
            fail "Schema validation failed: invalid impacted_test_case_id '$id'"
        done
    fi

    # intended_files must be an array of strings; empty when no_change.
    if jq -e 'has("intended_files")' <<< "$plan" &>/dev/null; then
        if ! jq -e '.intended_files | type == "array"' <<< "$plan" &>/dev/null; then
            fail "Schema validation failed: 'intended_files' must be an array"
        else
            local non_string_count
            non_string_count=$(jq '[.intended_files[] | select(type != "string")] | length' <<< "$plan")
            if [[ "$non_string_count" -gt 0 ]]; then
                fail "Schema validation failed: 'intended_files' entries must be strings"
            fi
            if [[ "$decision" == "no_change" ]]; then
                local file_count
                file_count=$(jq '.intended_files | length' <<< "$plan")
                if [[ "$file_count" -gt 0 ]]; then
                    fail "Schema validation failed: 'intended_files' must be empty when decision is 'no_change'"
                fi
            fi
        fi
    fi
}

main() {
    local sentinel_path="${1:-}"

    if [[ -z "$sentinel_path" ]]; then
        usage
    fi

    if [[ ! -f "$sentinel_path" ]]; then
        fail "Sentinel file not found: $sentinel_path"
        exit_if_failed
    fi

    if ! jq empty "$sentinel_path" 2>/dev/null; then
        fail "Sentinel file is not valid JSON: $sentinel_path"
        exit_if_failed
    fi

    # Sentinel status should not be failed.
    local status
    status=$(jq -r '.status // empty' "$sentinel_path")
    if [[ "$status" == "failed" ]]; then
        fail "Sentinel reports status 'failed'"
    fi

    # Extract verify_params from the sentinel.
    local plan_path decision
    plan_path=$(jq -r '.verify_params.plan_path // empty' "$sentinel_path")
    decision=$(jq -r '.verify_params.decision // empty' "$sentinel_path")

    if [[ -z "$plan_path" ]]; then
        fail "verify_params.plan_path is missing from sentinel"
        exit_if_failed
    fi

    # Locate the git repository root; sentinel paths are repo-relative.
    local repo_root
    repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
    local plan_abs="$repo_root/$plan_path"

    # --- Check 1: plan exists and is valid JSON. ---
    if [[ ! -f "$plan_abs" ]]; then
        fail "Plan file not found: $plan_path"
        exit_if_failed
    elif ! jq empty "$plan_abs" 2>/dev/null; then
        fail "Plan file is not valid JSON: $plan_path"
        exit_if_failed
    fi

    # --- Check 2: plan conforms to plan.schema.json. ---
    verify_plan_schema "$plan_abs"

    # --- Check 3: sentinel decision matches plan decision. ---
    local plan_decision
    plan_decision=$(jq -r '.decision // empty' "$plan_abs")
    if [[ -n "$decision" && -n "$plan_decision" && "$decision" != "$plan_decision" ]]; then
        fail "Sentinel decision '$decision' does not match plan decision '$plan_decision'"
    fi

    exit_if_failed
    echo -e "${GREEN}edd-plan verification passed${NC}" >&2
}

main "$@"
