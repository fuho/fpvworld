#!/usr/bin/env bash
#
# watch.sh — tight inner-loop feedback. Re-runs the *scoped* tests on every save
# so the heavyweight full gate (scripts/gate.sh) is only the final pre-commit
# step, not your feedback mechanism.
#
# Usage:
#   scripts/watch.sh            # both: Rust unit tests (cargo-watch) + vitest watch
#   scripts/watch.sh rust       # only Rust unit tests on change
#   scripts/watch.sh front      # only vitest in watch mode
#
# Rust watching needs cargo-watch (one-time): cargo install cargo-watch
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:-both}"

start_rust() {
  if ! command -v cargo-watch >/dev/null 2>&1; then
    echo "⚠ cargo-watch not installed — skipping Rust watch."
    echo "  Install once with:  cargo install cargo-watch"
    return 1
  fi
  echo "▶ Rust: cargo watch -x 'test --lib' (opt-level=1 fast profile)"
  ( cd "$REPO/rust" && exec cargo watch -x 'test --lib' )
}

start_front() {
  echo "▶ Frontend: vitest --watch"
  ( cd "$REPO/frontend" && exec npx vitest )   # vitest watches by default (no --run)
}

case "$MODE" in
  rust)  start_rust ;;
  front) start_front ;;
  both)
    # Run Rust watch in the background, vitest in the foreground; clean up on exit.
    start_rust & RUST_PID=$!
    trap 'kill "$RUST_PID" 2>/dev/null || true' EXIT INT TERM
    start_front
    ;;
  *) echo "watch.sh: unknown mode '$MODE' (use: rust | front | both)" >&2; exit 2 ;;
esac
