#!/usr/bin/env bash
#
# gate.sh — the one-command green-gate for the FPV sim.
#
# Mirrors .claude/skills/gate-check/SKILL.md as an executable so nobody has to
# remember the 7-command checklist (and can't silently skip a step — the two
# worst incidents in this repo's history came from skipping one: `cargo test
# --lib` hid an integration-golden regression across multiple merges, and a
# Rust edit committed without a `pkg/` rebuild shipped stale physics).
#
# Usage:
#   scripts/gate.sh              # auto: detect if Rust changed vs origin/dev; run the right gate
#   scripts/gate.sh --full       # force the full gate (Rust steps + WASM rebuild) regardless
#   scripts/gate.sh --no-rust    # frontend-only (vitest + build + e2e), skip Rust even if changed
#   scripts/gate.sh --no-e2e     # skip the e2e smoke (NOT for user-facing changes)
#   scripts/gate.sh --quick      # vitest + build only — fast inner-loop check, NOT a merge gate
#
# Exit 0 = green. Any red stops the run immediately.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND="$REPO/frontend"
RUST="$REPO/rust"

FORCE_RUST=auto
RUN_E2E=1
QUICK=0
for arg in "$@"; do
  case "$arg" in
    --full)    FORCE_RUST=1 ;;
    --no-rust) FORCE_RUST=0 ;;
    --no-e2e)  RUN_E2E=0 ;;
    --quick)   QUICK=1; RUN_E2E=0; FORCE_RUST=0 ;;
    *) echo "gate.sh: unknown arg '$arg'" >&2; exit 2 ;;
  esac
done

# --- pretty section headers + timing -----------------------------------------
START=$(date +%s)
say() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }
ok()  { printf '\033[1;32m✓ %s\033[0m\n' "$1"; }
die() { printf '\n\033[1;31m✗ GATE FAILED: %s\033[0m\n' "$1" >&2; exit 1; }

# --- decide whether Rust is in scope -----------------------------------------
RUST_IN_SCOPE=0
if [ "$FORCE_RUST" = "1" ]; then
  RUST_IN_SCOPE=1
elif [ "$FORCE_RUST" = "auto" ]; then
  BASE="origin/dev"
  git -C "$REPO" rev-parse --verify --quiet "$BASE" >/dev/null || BASE="HEAD"
  if git -C "$REPO" diff --name-only "$BASE"...HEAD -- rust/src rust/Cargo.toml 2>/dev/null | grep -q . \
     || git -C "$REPO" status --porcelain -- rust/src rust/Cargo.toml | grep -q .; then
    RUST_IN_SCOPE=1
  fi
fi

echo "Gate scope: frontend$([ "$RUST_IN_SCOPE" = 1 ] && echo ' + Rust + WASM rebuild')$([ "$RUN_E2E" = 1 ] && echo ' + e2e')$([ "$QUICK" = 1 ] && echo ' (QUICK — not a merge gate)')"

# --- 1. Rust first (so the WASM the frontend loads is fresh) ------------------
if [ "$RUST_IN_SCOPE" = 1 ]; then
  say "Rust: cargo test (ALL targets — includes integration goldens / fingerprint)"
  ( cd "$RUST" && cargo test ) || die "cargo test"
  ok "cargo test"

  say "Rust: wasm-pack build --target web  (rebuilds rust/pkg/)"
  ( cd "$RUST" && wasm-pack build --target web ) || die "wasm-pack build"
  ok "WASM rebuilt — remember to commit rust/pkg/* with this change"
fi

# --- 2. Frontend tests + build -----------------------------------------------
if [ "$QUICK" = 1 ]; then
  say "Frontend: vitest (run)"
  ( cd "$FRONTEND" && npm test ) || die "vitest"
  ok "vitest"
  say "Frontend: vite build"
  ( cd "$FRONTEND" && npm run build ) || die "vite build"
  ok "build"
  printf '\n\033[1;33m⚡ QUICK gate green in %ss — this is NOT a merge gate (no e2e%s).\033[0m\n' \
    "$(( $(date +%s) - START ))" "$([ "$RUST_IN_SCOPE" = 1 ] || echo ', no Rust')"
  exit 0
fi

say "Frontend: vitest (run)"
( cd "$FRONTEND" && npm test ) || die "vitest"
ok "vitest"

say "Frontend: vite build"
( cd "$FRONTEND" && npm run build ) || die "vite build"
ok "build"

# --- 3. Runtime e2e smoke ----------------------------------------------------
if [ "$RUN_E2E" = 1 ]; then
  say "Runtime: e2e smoke (boots headless Chromium, arms + flies a drone)"
  ( cd "$FRONTEND" && npm run e2e ) || die "e2e smoke"
  ok "e2e smoke"
fi

# --- 4. Scope sanity ---------------------------------------------------------
say "Scope sanity"
if git -C "$REPO" status --short | grep -qE '(^|/)node_modules'; then
  die "node_modules is staged/dirty — the worktree symlink trap. Run: git rm --cached node_modules"
fi
git -C "$REPO" diff --stat || true
ok "no node_modules churn"

DUR=$(( $(date +%s) - START ))
printf '\n\033[1;32m✅ GATE GREEN in %ss.%s\033[0m\n' "$DUR" \
  "$([ "$RUST_IN_SCOPE" = 1 ] && echo ' Commit rust/pkg/* with your change. For feel changes, run the physics-fingerprint skill.')"
