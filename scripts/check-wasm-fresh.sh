#!/usr/bin/env bash
#
# check-wasm-fresh.sh — pre-commit guard against shipping stale WASM.
#
# The frontend sees the Rust physics core ONLY through rust/pkg/ (the wasm-pack
# output). A commit that changes rust/src non-test code but does NOT also stage a
# rebuilt rust/pkg/ silently ships the OLD physics — this has cost a full rebuilt
# work-wave in this repo. This guard blocks exactly that case.
#
# It is deliberately NOT annoying about the common case: test-only Rust edits
# (changes confined to the `#[cfg(test)]` module at the bottom of a file) don't
# affect the release WASM, so they're allowed through without a pkg rebuild.
#
# Bypass (rarely needed): SKIP_WASM_GUARD=1 git commit ...   or   git commit --no-verify
set -euo pipefail

[ "${SKIP_WASM_GUARD:-0}" = "1" ] && exit 0

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"

# Staged Rust source / manifest changes (Added/Copied/Modified/Renamed).
# Portable read loop (macOS ships Bash 3.2 — no mapfile/readarray).
rust_changes=()
while IFS= read -r line; do
  [ -n "$line" ] && rust_changes+=("$line")
done < <(git diff --cached --name-only --diff-filter=ACMR -- rust/src rust/Cargo.toml)
[ "${#rust_changes[@]}" -eq 0 ] && exit 0   # no Rust staged → nothing to guard

# pkg already staged? Then the WASM was rebuilt with this commit → fine.
if git diff --cached --name-only --diff-filter=ACMR -- rust/pkg | grep -q .; then
  exit 0
fi

# Is every staged Rust change test-only? A file's change is test-only when all of
# its staged added/removed lines fall at or after the first `#[cfg(test)]` line in
# the new version of the file (this repo's convention: tests live in one cfg(test)
# module at the bottom). Cargo.toml changes are never test-only.
is_test_only_change() {
  local f="$1"
  case "$f" in
    rust/Cargo.toml) return 1 ;;
    *) : ;;
  esac
  # Line number of the first cfg(test) marker in the staged (new) content.
  local staged cfg_line
  staged="$(git show ":$f" 2>/dev/null || true)"
  cfg_line="$(printf '%s\n' "$staged" | grep -nE '#\[cfg\(test\)\]|mod tests' | head -1 | cut -d: -f1 || true)"
  [ -z "$cfg_line" ] && return 1   # no test module → treat as production code

  # First changed line number on the new side, from -U0 hunk headers (@@ -a,b +c,d @@).
  local first_changed
  first_changed="$(git diff --cached -U0 -- "$f" \
    | grep -E '^@@' \
    | sed -E 's/^@@ -[0-9,]+ \+([0-9]+).*/\1/' \
    | sort -n | head -1 || true)"
  [ -z "$first_changed" ] && return 0   # only deletions/metadata → no new prod lines

  [ "$first_changed" -ge "$cfg_line" ]
}

prod_files=()
for f in "${rust_changes[@]}"; do
  if ! is_test_only_change "$f"; then
    prod_files+=("$f")
  fi
done

[ "${#prod_files[@]}" -eq 0 ] && exit 0   # all staged Rust changes are test-only → allow

cat >&2 <<EOF

✗ pre-commit: Rust production code is staged without a rebuilt rust/pkg/.

  The frontend loads physics ONLY from rust/pkg/ (the wasm-pack output), so this
  commit would ship the OLD WASM and silently run stale physics.

  Production-code files staged without a pkg rebuild:
$(printf '    - %s\n' "${prod_files[@]}")

  Fix:  cd rust && wasm-pack build --target web && git add pkg
        (or run: scripts/gate.sh --full)

  Bypass (test-only / intentional): SKIP_WASM_GUARD=1 git commit ...   or   --no-verify
EOF
exit 1
