#!/usr/bin/env bash
# Usage: ./apply.sh /path/to/cloudstream-desktop-unofficial   (cloned with --recursive)
set -e
REPO="${1:?Usage: apply.sh /path/to/cloudstream-desktop-unofficial}"; HERE="$(cd "$(dirname "$0")" && pwd)"
D="$REPO/desktop-app/src/main/kotlin/com/lagradost/cloudstream3/desktop/bridge"; G="$REPO/desktop-app/build.gradle.kts"
[ -f "$G" ] || { echo "Not a CloudStream Desktop repo: $REPO"; exit 1; }
mkdir -p "$D"; cp "$HERE/LumenBridgeMain.kt" "$D/"
grep -q writeBridgeArgs "$G" || cat "$HERE/bridge.gradle.kts.txt" >> "$G"
echo "Applied. Now run:  cd \"$REPO\" && ./gradlew desktop-app:writeBridgeArgs   (needs JDK 21)"
