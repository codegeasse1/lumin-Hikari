#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

SKIP_JRE=false
TARGET_OS=""
TARGET_ARCH=""

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-jre) SKIP_JRE=true ;;
    --os) shift; TARGET_OS="${1:-}" ;;
    --arch) shift; TARGET_ARCH="${1:-}" ;;
  esac
  shift || true
done

if [ -z "$TARGET_OS" ]; then
  case "$(uname -s)" in
    Darwin*) TARGET_OS="mac" ;;
    Linux*)  TARGET_OS="linux" ;;
    *)       echo "Unsupported OS: $(uname -s)"; exit 1 ;;
  esac
fi

if [ -z "$TARGET_ARCH" ]; then
  case "$(uname -m)" in
    x86_64|amd64) TARGET_ARCH="x64" ;;
    arm64|aarch64) TARGET_ARCH="aarch64" ;;
    armv7l|arm*) TARGET_ARCH="arm" ;;
    *) TARGET_ARCH="$(uname -m)" ;;
  esac
fi

if [ "$SKIP_JRE" = false ] && [ ! -x "jre/bin/java" ]; then
  if [ "$TARGET_ARCH" = "arm" ] || [ "$TARGET_ARCH" = "armv7l" ]; then
    echo "Note: Adoptium Temurin 21 does not publish 32-bit ARM JRE; app will use system java on PATH."
  else
    echo "Downloading Eclipse Temurin 21 JRE for $TARGET_OS/$TARGET_ARCH..."
    rm -rf jre jre-tmp
    mkdir -p jre jre-tmp
    curl -fSL -o jre.tar.gz "https://api.adoptium.net/v3/binary/latest/21/ga/${TARGET_OS}/${TARGET_ARCH}/jre/hotspot/normal/eclipse"
    tar -xzf jre.tar.gz -C jre-tmp
    if [ "$TARGET_OS" = "mac" ]; then
      HOME_DIR=$(find jre-tmp -maxdepth 3 -type d -name Home | head -n 1 || true)
      if [ -n "$HOME_DIR" ]; then cp -R "$HOME_DIR"/* jre/; else TOP=$(find jre-tmp -mindepth 1 -maxdepth 1 -type d | head -n 1); cp -R "$TOP"/* jre/; fi
    else
      TOP=$(find jre-tmp -mindepth 1 -maxdepth 1 -type d | head -n 1)
      cp -R "$TOP"/* jre/
    fi
    rm -rf jre.tar.gz jre-tmp
    chmod +x jre/bin/java
  fi
fi

if [ ! -f "cs-engine/lumen-bridge.args" ]; then
  echo "Building CloudStream engine..."
  rm -rf cs-src
  git clone --depth 1 --recurse-submodules https://github.com/errorcode26/cloudstream-desktop-unofficial cs-src
  BD="cs-src/desktop-app/src/main/kotlin/com/lagradost/cloudstream3/desktop/bridge"
  mkdir -p "$BD"
  cp cloudstream-bridge/LumenBridgeMain.kt "$BD/"
  if ! grep -q "writeBridgeArgs" cs-src/desktop-app/build.gradle.kts; then
    cat cloudstream-bridge/bridge.gradle.kts.txt >> cs-src/desktop-app/build.gradle.kts
  fi
  chmod +x cs-src/gradlew
  (cd cs-src && ./gradlew desktop-app:jar desktop-app:writeBridgeArgs)
  mkdir -p cs-engine/lib
  python3 - <<'PY'
import os, re, shutil, zipfile
with open('cs-src/desktop-app/build/lumen-bridge.args', 'r', encoding='utf-8') as f:
    text = f.read()
m = re.search(r'-cp\s+"([^"]+)"', text)
if not m:
    raise SystemExit('Could not parse classpath from lumen-bridge.args')
jars = [j.strip() for j in re.split(r'[:;]', m.group(1)) if j.strip()]
seen = {}
rel = []
for j in jars:
    if not os.path.exists(j) or os.path.isdir(j):
        continue
    base = os.path.basename(j)
    if base in seen:
        seen[base] += 1
        stem, ext = os.path.splitext(base)
        base = f"{stem}-{seen[base]}{ext}"
    else:
        seen[base] = 0
    shutil.copy2(j, os.path.join('cs-engine/lib', base))
    rel.append(f"lib/{base}")
libs_dir = 'cs-src/desktop-app/build/libs'
if os.path.isdir(libs_dir):
    for fn in sorted(os.listdir(libs_dir)):
        if not fn.endswith('.jar') or 'sources' in fn or 'javadoc' in fn:
            continue
        shutil.copy2(os.path.join(libs_dir, fn), os.path.join('cs-engine/lib', fn))
        rel.append(f"lib/{fn}")
cp = ':'.join(rel)
with open('cs-engine/lumen-bridge.args', 'w', encoding='ascii') as f:
    f.write(f'-Xmx1g\n-Djava.security.manager=allow\n-Djava.awt.headless=true\n-Dfile.encoding=UTF-8\n-cp\n"{cp}"\ncom.lagradost.cloudstream3.desktop.bridge.LumenBridgeMain\n')
found = False
for fn in os.listdir('cs-engine/lib'):
    if fn.endswith('.jar'):
        try:
            with zipfile.ZipFile(os.path.join('cs-engine/lib', fn)) as z:
                if 'com/lagradost/cloudstream3/desktop/bridge/LumenBridgeMain.class' in z.namelist():
                    found = True
                    break
        except Exception:
            pass
if not found:
    raise SystemExit('cs-engine bundle missing LumenBridgeMain.class')
print(f"cs-engine OK: {len(rel)} jars")
PY
  rm -rf cs-src
fi

echo "Building hikari-runner..."
chmod +x hikari-runner/gradlew
(cd hikari-runner && ./gradlew installDist)
