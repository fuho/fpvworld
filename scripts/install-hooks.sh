#!/usr/bin/env bash
#
# install-hooks.sh — install this repo's git hooks (currently: the pre-commit
# WASM-staleness guard). Idempotent. Leaves the existing Git LFS hooks
# (post-commit/post-merge/post-checkout/pre-push) untouched — pre-commit is a
# distinct hook type that LFS doesn't use here.
#
# Run once after cloning:  scripts/install-hooks.sh
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOOKS_DIR="$(git -C "$REPO" rev-parse --git-path hooks)"
PRE_COMMIT="$HOOKS_DIR/pre-commit"

if [ -e "$PRE_COMMIT" ] && ! grep -q 'check-wasm-fresh.sh' "$PRE_COMMIT" 2>/dev/null; then
  echo "⚠ A pre-commit hook already exists and isn't ours: $PRE_COMMIT"
  echo "  Add this line to it manually:  \"\$(git rev-parse --show-toplevel)\"/scripts/check-wasm-fresh.sh"
  exit 1
fi

cat > "$PRE_COMMIT" <<'EOF'
#!/usr/bin/env bash
# Auto-installed by scripts/install-hooks.sh — FPV sim WASM-staleness guard.
exec "$(git rev-parse --show-toplevel)"/scripts/check-wasm-fresh.sh
EOF
chmod +x "$PRE_COMMIT"
echo "✓ Installed pre-commit WASM-staleness guard → $PRE_COMMIT"
