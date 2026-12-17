#!/usr/bin/env bash
# Build the built-in solver engine (foam-engine) and place it where the app finds and ships it:
# demo/engine/foam-engine (gitignored; electron-builder packs demo/**).
#
# The engine's source is the private solver repo, never this repo. Point at a checkout with
#   OFS_SOLVER_REPO=/path/to/openfoam-solver   (default: ./rust-core, a local symlink)
# Options:
#   --universal   macOS: arm64 + x86_64 in one binary (needs `rustup target add x86_64-apple-darwin`)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOLVER="${OFS_SOLVER_REPO:-$ROOT/rust-core}"
[ -f "$SOLVER/crates/foam-engine/Cargo.toml" ] || { echo "No foam-engine crate in $SOLVER (set OFS_SOLVER_REPO)"; exit 1; }
command -v cargo >/dev/null || export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
OUT="$ROOT/demo/engine"
mkdir -p "$OUT"
EXE=foam-engine; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) EXE=foam-engine.exe;; esac

if [ "${1:-}" = "--universal" ]; then
  for t in aarch64-apple-darwin x86_64-apple-darwin; do
    (cd "$SOLVER" && cargo build --release --locked -p foam-engine --target "$t")
  done
  lipo -create -output "$OUT/$EXE" \
    "$SOLVER/target/aarch64-apple-darwin/release/foam-engine" \
    "$SOLVER/target/x86_64-apple-darwin/release/foam-engine"
else
  (cd "$SOLVER" && cargo build --release --locked -p foam-engine)
  cp "$SOLVER/target/release/$EXE" "$OUT/$EXE"
fi
chmod +x "$OUT/$EXE"
REV="$(git -C "$SOLVER" rev-parse --short HEAD 2>/dev/null || echo unknown)"
printf '{"solverRevision":"%s","builtAt":"%s"}\n' "$REV" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$OUT/BUILD.json"
"$OUT/$EXE" version
echo "Built $OUT/$EXE from $SOLVER @ $REV"
