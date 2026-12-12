#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v npm >/dev/null || ! node -e '
  const [major, minor] = process.versions.node.split(".").map(Number)
  if (!((major === 22 && minor >= 12) || major === 24 || major >= 26)) process.exit(1)
'; then
  echo "Use npm and Node.js 24 (recommended), 22.12–22.x, or 26+. See .node-version." >&2
  exit 1
fi

# Reuse a prepared toolchain on incremental builds. A fresh Pages image may
# have neither rustup nor the WebAssembly standard library.
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
export RUSTUP_TOOLCHAIN=stable
target=wasm32-unknown-unknown

has_supported_rust() {
  local version major minor
  version="$(rustup run stable rustc --version 2>/dev/null)" || return 1
  IFS=' .' read -r _ major minor _ <<< "$version"
  (( major > 1 || (major == 1 && minor >= 90) ))
}

if ! command -v rustup >/dev/null; then
  installer="$(mktemp)"
  trap 'rm -f "$installer"' EXIT
  curl --proto '=https' --tlsv1.2 -fsSL --retry 3 https://sh.rustup.rs -o "$installer"
  sh "$installer" -y --no-modify-path --profile minimal --default-toolchain stable --target "$target"
elif ! has_supported_rust; then
  rustup toolchain install stable --profile minimal --no-self-update
fi
if ! rustup target list --installed | grep -Fxq "$target"; then
  rustup target add "$target"
fi

npm ci --include=dev --include=optional --no-audit --no-fund
npm run build

site=artifacts/cloudflare-pages/wwwroot
for file in index.html LICENSE.txt THIRD_PARTY.txt source.zip; do
  if [[ ! -s "$site/$file" ]]; then
    echo "Incomplete Pages build. Missing $site/$file." >&2
    exit 1
  fi
done
if ! find "$site/assets" -type f -name '*.wasm' -size +0c | grep -q .; then
  echo "Incomplete Pages build. Expected WebAssembly in $site/assets." >&2
  exit 1
fi
