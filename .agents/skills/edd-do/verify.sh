#!/usr/bin/env bash
# verify.sh - Verify edd-do skill completion against its sentinel.
#
# Checks:
#   1. The plan path recorded in the sentinel exists and is valid JSON.
#   2. The sentinel's decision matches the plan's decision.
#   3. Scope: every changed_file is listed in the plan's intended_files
#      and lives under the single target skill directory (*/skills/<name>/)
#      derived from the plan.
#   4. Change-type pattern: changed files fit the plan's decision kind:
#        add_test / modify_tests -> files under <skill_dir>/_tests/
#        improve_skill           -> files outside <skill_dir>/_tests/
#        no_change               -> no changed files
#   5. The working tree contains changes ONLY for the files listed in the
#      sentinel's changed_files array (no extra modified/untracked files,
#      no missing expected changes).

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

FAILURES=()

fail() {
    FAILURES+=("$1")
}

exit_if_failed() {
    if [[ ${#FAILURES[@]} -gt 0 ]]; then
        echo -e "${RED}edd-do verification failed:${NC}" >&2
        printf '%s\n' "${FAILURES[@]}" >&2
        exit 2
    fi
}

usage() {
    echo "Usage: verify.sh <sentinel_file>" >&2
    exit 2
}

# Extract the leading "<something>/skills/<name>" directory from a path,
# or print nothing when the path is not under a skills directory.
skill_dir_of() {
    if [[ "$1" =~ ^(.*/)?skills/[^/]+ ]]; then
        printf '%s' "${BASH_REMATCH[0]}"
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

    # Extract verify_params from the sentinel.
    local plan_path decision
    plan_path=$(jq -r '.verify_params.plan_path // empty' "$sentinel_path")
    decision=$(jq -r '.verify_params.decision // empty' "$sentinel_path" | tr '[:upper:]' '[:lower:]')

    if [[ -z "$plan_path" ]]; then
        fail "verify_params.plan_path is missing from sentinel"
    fi
    if [[ -z "$decision" ]]; then
        fail "verify_params.decision is missing from sentinel"
    elif [[ ! "$decision" =~ ^(add_test|improve_skill|modify_tests|no_change)$ ]]; then
        fail "verify_params.decision '$decision' is not a valid plan decision"
    fi

    local -a changed_files=()
    while IFS= read -r f; do
        [[ -n "$f" ]] && changed_files+=("$f")
    done < <(jq -r '.verify_params.changed_files[]?' "$sentinel_path" 2>/dev/null || true)

    # Locate the git repository root; all paths in the sentinel are relative
    # to the repository root.
    local repo_root
    repo_root=$(git rev-parse --show-toplevel 2>/dev/null || true)
    if [[ -z "$repo_root" ]]; then
        fail "Cannot locate git repository root"
        exit_if_failed
    fi

    # --- Check 1: plan path exists and is valid JSON. ---
    local plan_abs="$repo_root/$plan_path"
    local plan_decision=""
    local -a intended_files=()

    if [[ -z "$plan_path" ]]; then
        : # already reported above
    elif [[ ! -f "$plan_abs" ]]; then
        fail "Plan path does not exist: $plan_path"
    elif ! jq empty "$plan_abs" 2>/dev/null; then
        fail "Plan file is not valid JSON: $plan_path"
    else
        plan_decision=$(jq -r '.decision // empty' "$plan_abs" | tr '[:upper:]' '[:lower:]')
        while IFS= read -r f; do
            [[ -n "$f" ]] && intended_files+=("$f")
        done < <(jq -r '.intended_files[]?' "$plan_abs" 2>/dev/null || true)
    fi
    exit_if_failed

    # --- Check 2: sentinel decision matches plan decision. ---
    if [[ -n "$decision" && -n "$plan_decision" && "$decision" != "$plan_decision" ]]; then
        fail "Sentinel decision '$decision' does not match plan decision '$plan_decision'"
    fi

    # --- Check 3: no_change produces no changes. ---
    if [[ "$decision" == "no_change" ]]; then
        if [[ ${#changed_files[@]} -gt 0 ]]; then
            fail "Decision is 'no_change' but sentinel lists changed_files: ${changed_files[*]}"
        fi
    elif [[ ${#changed_files[@]} -eq 0 ]]; then
        fail "Decision is '$decision' but sentinel lists no changed_files"
    fi

    # --- Check 4: scope and change-type pattern. ---
    # Derive the single target skill directory from the plan's
    # intended_files; all changed files must live beneath it.
    if [[ "$decision" != "no_change" && ${#changed_files[@]} -gt 0 ]]; then
        local skill_dir="" d
        for f in "${intended_files[@]}"; do
            d=$(skill_dir_of "$f")
            if [[ -n "$d" ]]; then
                if [[ -z "$skill_dir" ]]; then
                    skill_dir="$d"
                elif [[ "$d" != "$skill_dir" ]]; then
                    fail "Plan intended_files span multiple skill directories: '$skill_dir' and '$d'"
                fi
            fi
        done

        if [[ -z "$skill_dir" ]]; then
            fail "Cannot determine target skill directory from plan intended_files"
        else
            for f in "${changed_files[@]}"; do
                local in_intended=false
                for i in "${intended_files[@]}"; do
                    if [[ "$f" == "$i" ]]; then
                        in_intended=true
                        break
                    fi
                done
                if [[ "$in_intended" == false ]]; then
                    fail "changed_file '$f' is not listed in the plan's intended_files"
                fi

                if [[ "$f" != "$skill_dir/"* ]]; then
                    fail "changed_file '$f' is outside the target skill directory '$skill_dir/'"
                fi

                case "$decision" in
                    add_test|modify_tests)
                        if [[ "$f" != "$skill_dir/_tests/"* ]]; then
                            fail "Decision '$decision' may only change test files under '$skill_dir/_tests/', got '$f'"
                        fi
                        ;;
                    improve_skill)
                        if [[ "$f" == "$skill_dir/_tests/"* ]]; then
                            fail "Decision 'improve_skill' may not change test files, got '$f'"
                        fi
                        ;;
                esac
            done
        fi
    fi

    # --- Check 5: working tree changes match changed_files exactly. ---
    local -a actual_files=()
    while IFS= read -r line; do
        [[ -z "$line" ]] && continue

        # git status --porcelain format: "XY PATH" or "XY OLD -> NEW".
        local status_code="${line:0:2}"
        local rest="${line:3}"
        local file_entry=""

        case "$status_code" in
            R?|?R)
                # Renamed: use the new path (after " -> ").
                file_entry=$(printf '%s' "$rest" | sed 's/.* -> //')
                ;;
            *)
                file_entry="$rest"
                ;;
        esac

        # Process artifacts live under .process/ and are gitignored.
        # They are not part of the candidate change set.
        if [[ "$file_entry" == .process/* || "$file_entry" == .process ]]; then
            continue
        fi

        actual_files+=("$file_entry")
    done < <(git -C "$repo_root" status --porcelain --untracked-files=all)

    # Compare actual vs expected.
    local -a extra=() missing=()

    for a in "${actual_files[@]}"; do
        local found=false
        for e in "${changed_files[@]}"; do
            if [[ "$a" == "$e" ]]; then
                found=true
                break
            fi
        done
        if [[ "$found" == false ]]; then
            extra+=("$a")
        fi
    done

    for e in "${changed_files[@]}"; do
        local found=false
        for a in "${actual_files[@]}"; do
            if [[ "$a" == "$e" ]]; then
                found=true
                break
            fi
        done
        if [[ "$found" == false ]]; then
            missing+=("$e")
        fi
    done

    if [[ ${#extra[@]} -gt 0 ]]; then
        for f in "${extra[@]}"; do
            fail "Unexpected working-tree change not listed in changed_files: $f"
        done
    fi

    if [[ ${#missing[@]} -gt 0 ]]; then
        for f in "${missing[@]}"; do
            fail "File listed in changed_files is not modified in working tree: $f"
        done
    fi

    exit_if_failed
    echo -e "${GREEN}edd-do verification passed${NC}" >&2
}

main "$@"
