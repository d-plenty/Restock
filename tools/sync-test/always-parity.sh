#!/bin/bash
# 0.10.3: Deals.java's Always on special against the shared answers (tools/sync-test/always-fixtures-0103.json)
# that src/lib/always.test.ts checks on the TypeScript side. Needs Java 17+ and org.json.
# Run from the repo root:  ORGJSON=~/json-20240303.jar bash tools/sync-test/always-parity.sh

set -e
cd "$(dirname "$0")/../.."
: "${ORGJSON:?Set ORGJSON to the org.json jar (https://github.com/stleary/JSON-java)}"
npx vitest run src/lib/always.test.ts >/dev/null
J=android/app/src/main/java/org/plentysoftware/restock
O=$(mktemp -d)
trap 'rm -rf "$O"' EXIT
javac -nowarn -d "$O" -cp "$ORGJSON" tools/sync-test/org/plentysoftware/restock/AlwaysTest0103.java $J/Deals.java
java -cp "$O:$ORGJSON" org.plentysoftware.restock.AlwaysTest0103 tools/sync-test/always-fixtures-0103.json
