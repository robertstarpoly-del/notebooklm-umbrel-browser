#!/bin/sh
set -eu

DATA_DIR="${BROWSER_DATA_DIR:-/data}"
mkdir -p "$DATA_DIR/chromium"
chown app:app "$DATA_DIR" "$DATA_DIR/chromium"

exec gosu app node /app/runtime/server.mjs
