#!/bin/sh
# Runs the two Baton suites: the engine tests and the static audit.
# Needs Node 20 or newer and nothing else (no npm install).
#   TZ=UTC node --test tests/engine.test.mjs tests/static_audit.mjs
set -e
cd "$(dirname "$0")/.."
TZ=UTC exec node --test tests/engine.test.mjs tests/static_audit.mjs
