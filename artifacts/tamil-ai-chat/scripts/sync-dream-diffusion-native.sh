#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGIN_DIR="$APP_DIR/plugins/dream-diffusion-native"

DD_REPO_SLUG="nvmk-dream/dream-diffusion-image-generator"
DD_REPO_URL="https://github.com/${DD_REPO_SLUG}.git"
DD_API_URL="https://api.github.com/repos/${DD_REPO_SLUG}/releases/latest"
DD_WEB_LATEST="https://github.com/${DD_REPO_SLUG}/releases/latest"
LOCALDREAM_FALLBACK_APK="https://github.com/xororz/local-dream/releases/download/v2.8.1/LocalDream_armv8a_2.8.1.apk"
LOCALDREAM_LICENSE_URL="https://raw.githubusercontent.com/xororz/local-dream/v2.8.1/LICENSE"

TMP_REPO="/tmp/dream_diffusion_sync_repo"
TMP_APK="/tmp/dream_diffusion_upstream.apk"
TMP_EXTRACT="/tmp/dream_diffusion_apk_extract"

rm -rf "$TMP_REPO" "$TMP_APK" "$TMP_EXTRACT"

echo "[sync-dream-diffusion] Cloning $DD_REPO_URL (main)..."
git clone --depth 1 --branch main "$DD_REPO_URL" "$TMP_REPO"

echo "[sync-dream-diffusion] Syncing Kotlin sources & resources into $PLUGIN_DIR..."
rm -rf "$PLUGIN_DIR/java" "$PLUGIN_DIR/res" "$PLUGIN_DIR/assets" "$PLUGIN_DIR/jniLibs"
mkdir -p "$PLUGIN_DIR/java/com/dreamdiffusion/app" \
         "$PLUGIN_DIR/res/drawable" \
         "$PLUGIN_DIR/res/values" \
         "$PLUGIN_DIR/res/xml" \
         "$PLUGIN_DIR/assets/qnnlibs" \
         "$PLUGIN_DIR/assets/licenses" \
         "$PLUGIN_DIR/jniLibs/arm64-v8a"

cp -r "$TMP_REPO/app/src/main/java/com/dreamdiffusion/app/"* \
   "$PLUGIN_DIR/java/com/dreamdiffusion/app/"

# Sync drawables (exclude ic_launcher* so host MDW app icon is never overwritten)
for d in "$TMP_REPO/app/src/main/res/drawable"*; do
  [ -d "$d" ] || continue
  dname="$(basename "$d")"
  mkdir -p "$PLUGIN_DIR/res/$dname"
  shopt -s nullglob
  for f in "$d/"*; do
    base="$(basename "$f")"
    case "$base" in
      ic_launcher*) continue ;;
      *) cp "$f" "$PLUGIN_DIR/res/$dname/" ;;
    esac
  done
  shopt -u nullglob
done

# Isolated FileProvider paths
if [ -f "$TMP_REPO/app/src/main/res/xml/dd_file_paths.xml" ]; then
  cp "$TMP_REPO/app/src/main/res/xml/dd_file_paths.xml" "$PLUGIN_DIR/res/xml/dd_file_paths.xml"
fi

# Non-colliding strings & theme resources
cat > "$PLUGIN_DIR/res/values/dream_diffusion_strings.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="dream_diffusion_app_name">Dream Diffusion</string>
</resources>
XML

cat > "$PLUGIN_DIR/res/values/dream_diffusion_themes.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.DreamDiffusion" parent="android:Theme.Material.Light.NoActionBar">
        <item name="android:windowBackground">#E6F4F9</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
    </style>
</resources>
XML

echo "[sync-dream-diffusion] Fetching latest Dream Diffusion release APK URL..."
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
DD_TAG=""
APK_URL=""

if [ -n "$TOKEN" ]; then
  RELEASE_JSON="$(curl -fsSL -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "$DD_API_URL" 2>/dev/null || true)"
  if [ -n "$RELEASE_JSON" ]; then
    DD_TAG="$(python3 -c 'import json,sys; print(json.loads(sys.stdin.read()).get("tag_name",""))' <<< "$RELEASE_JSON" 2>/dev/null || true)"
    APK_URL="$(python3 -c 'import json, sys
d = json.loads(sys.stdin.read())
for a in d.get("assets", []):
    if a.get("name", "").endswith(".apk"):
        print(a["browser_download_url"])
        break' <<< "$RELEASE_JSON" 2>/dev/null || true)"
  fi
fi

if [ -z "$APK_URL" ]; then
  echo "[sync-dream-diffusion] Resolving latest release via web redirect..."
  LOC_URL="$(curl -sI "$DD_WEB_LATEST" | awk 'tolower($1)=="location:"{print $2}' | tr -d '\r\n' || true)"
  DD_TAG="${LOC_URL##*/}"
  if [ -n "$DD_TAG" ]; then
    ASSETS_HTML="$(curl -fsSL "https://github.com/${DD_REPO_SLUG}/releases/expanded_assets/${DD_TAG}" 2>/dev/null || true)"
    APK_PATH="$(python3 -c 'import re, sys
html = sys.stdin.read()
m = re.search(r"href=\"(/[^\"]+/releases/download/[^\"]+\.apk)\"", html)
print(m.group(1) if m else "")' <<< "$ASSETS_HTML")"
    if [ -n "$APK_PATH" ]; then
      APK_URL="https://github.com${APK_PATH}"
    fi
  fi
fi

if [ -n "${GITHUB_ENV:-}" ] && [ -n "$DD_TAG" ]; then
  echo "DREAM_DIFFUSION_RELEASE_TAG=$DD_TAG" >> "$GITHUB_ENV"
fi
echo "[sync-dream-diffusion] Upstream release tag: ${DD_TAG:-unknown}"

ENGINE_SRC_URL="${APK_URL:-$LOCALDREAM_FALLBACK_APK}"
echo "[sync-dream-diffusion] Downloading engine binaries from $ENGINE_SRC_URL..."
curl -fSL -o "$TMP_APK" "$ENGINE_SRC_URL"

mkdir -p "$TMP_EXTRACT"
unzip -o -j "$TMP_APK" "lib/arm64-v8a/libstable_diffusion_core.so" -d "$PLUGIN_DIR/jniLibs/arm64-v8a/" || true
unzip -o -j "$TMP_APK" "assets/qnnlibs/*" -d "$PLUGIN_DIR/assets/qnnlibs/" || true
unzip -o -j "$TMP_APK" "assets/licenses/*" -d "$PLUGIN_DIR/assets/licenses/" || true

if [ ! -s "$PLUGIN_DIR/jniLibs/arm64-v8a/libstable_diffusion_core.so" ] || [ ! -s "$PLUGIN_DIR/assets/qnnlibs/libQnnHtp.so" ]; then
  echo "[sync-dream-diffusion] Fallback to LocalDream v2.8.1 engine APK..."
  curl -fSL -o "$TMP_APK" "$LOCALDREAM_FALLBACK_APK"
  unzip -o -j "$TMP_APK" "lib/arm64-v8a/libstable_diffusion_core.so" -d "$PLUGIN_DIR/jniLibs/arm64-v8a/"
  unzip -o -j "$TMP_APK" "assets/qnnlibs/*" -d "$PLUGIN_DIR/assets/qnnlibs/"
  unzip -o -j "$TMP_APK" "assets/licenses/*" -d "$PLUGIN_DIR/assets/licenses/" || true
  curl -fsSL "$LOCALDREAM_LICENSE_URL" -o "$PLUGIN_DIR/assets/licenses/LOCAL_DREAM_LICENSE_CC_BY_NC_4.0.txt" || true
fi

test -s "$PLUGIN_DIR/jniLibs/arm64-v8a/libstable_diffusion_core.so"
test -s "$PLUGIN_DIR/assets/qnnlibs/libQnnHtp.so"

rm -rf "$TMP_REPO" "$TMP_APK" "$TMP_EXTRACT"

echo "[sync-dream-diffusion] Synced Kotlin files:"
find "$PLUGIN_DIR/java/com/dreamdiffusion/app" -type f -name "*.kt" | sort
echo "[sync-dream-diffusion] Synced jniLibs:"
ls -lh "$PLUGIN_DIR/jniLibs/arm64-v8a/"
echo "[sync-dream-diffusion] Synced qnnlibs:"
ls -lh "$PLUGIN_DIR/assets/qnnlibs/"
