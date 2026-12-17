#!/bin/sh
set -eu

DATA_DIR="${BROWSER_DATA_DIR:-/data}"
mkdir -p "$DATA_DIR/chromium"
rm -f "$DATA_DIR/chromium/SingletonLock" "$DATA_DIR/chromium/SingletonSocket" "$DATA_DIR/chromium/SingletonCookie"
chown -R app:app "$DATA_DIR"

exec gosu app node /app/runtime/server.mjs
