#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Tobias Eichert
# SPDX-License-Identifier: GPL-2.0-or-later
set -euo pipefail
source "$(dirname "$0")/../scripts/lib/common.sh"

tmp=$(mktemp -d -t basedock-build-test.XXXXXX)
trap 'rm -rf "$tmp"' EXIT
cp -r "$BASEDOCK_ROOT"/{metadata.json,icons,schemas} "$tmp/"
BASEDOCK_ROOT="$tmp"

# A failed compiler can still leave output behind. Use a real schema so
# reaching the last step would mask both this failure and a missing asset.
npx() {
  mkdir -p dist
  return "$compiler_status"
}

compiler_status=42
status=0
basedock_build || status=$?
if [[ $status != 42 || -e "$tmp/dist/metadata.json" ]]; then
  echo 'FAIL: build continued after compiler failure' >&2
  exit 1
fi

compiler_status=0
if basedock_build 2>"$tmp/copy.log" || [[ -d "$tmp/dist/schemas" ]] ||
   ! grep -q 'stylesheet.css' "$tmp/copy.log"; then
  echo 'FAIL: build did not stop at the missing stylesheet' >&2
  exit 1
fi

touch "$tmp/stylesheet.css"
basedock_build
test -f "$tmp/dist/schemas/gschemas.compiled"
echo 'PASS: build stops at compiler and asset failures'
