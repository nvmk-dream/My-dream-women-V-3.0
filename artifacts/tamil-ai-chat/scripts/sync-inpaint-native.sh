#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGIN_DIR="$APP_DIR/plugins/inpaint-native"

INPAINT_REPO_URL="https://github.com/nvmk-dream/inpaint-Hcode91-StableAndroid.git"
INPAINT_API_URL="https://api.github.com/repos/nvmk-dream/inpaint-Hcode91-StableAndroid/releases/latest"

TMP_REPO="/tmp/inpaint_sync_repo"
TMP_APK="/tmp/inpaint_upstream.apk"
TMP_EXTRACT="/tmp/inpaint_apk_extract"

rm -rf "$TMP_REPO" "$TMP_APK" "$TMP_EXTRACT"

echo "[sync-inpaint] Cloning $INPAINT_REPO_URL (main)..."
git clone --depth 1 --branch main "$INPAINT_REPO_URL" "$TMP_REPO"

echo "[sync-inpaint] Syncing Kotlin sources & resources into $PLUGIN_DIR..."
rm -rf "$PLUGIN_DIR/java" "$PLUGIN_DIR/res" "$PLUGIN_DIR/assets" "$PLUGIN_DIR/jniLibs"
mkdir -p "$PLUGIN_DIR/java/com/hcode91/stableandroid" \
         "$PLUGIN_DIR/res/layout" \
         "$PLUGIN_DIR/res/values" \
         "$PLUGIN_DIR/res/drawable" \
         "$PLUGIN_DIR/res/drawable-nodpi" \
         "$PLUGIN_DIR/assets" \
         "$PLUGIN_DIR/jniLibs/arm64-v8a"

cp "$TMP_REPO/app/src/main/java/com/hcode91/stableandroid/"*.kt \
   "$PLUGIN_DIR/java/com/hcode91/stableandroid/"

cp "$TMP_REPO/app/src/main/res/layout/"inpaint_*.xml "$PLUGIN_DIR/res/layout/"
cp "$TMP_REPO/app/src/main/res/values/"inpaint_*.xml "$PLUGIN_DIR/res/values/"

shopt -s nullglob
for f in "$TMP_REPO/app/src/main/res/drawable/"*; do
  base="$(basename "$f")"
  case "$base" in
    ic_launcher*|img_app_icon*) continue ;;
    *) cp "$f" "$PLUGIN_DIR/res/drawable/" ;;
  esac
done

if [ -f "$TMP_REPO/app/src/main/res/drawable-nodpi/img_floral_bg.jpg" ]; then
  cp "$TMP_REPO/app/src/main/res/drawable-nodpi/img_floral_bg.jpg" "$PLUGIN_DIR/res/drawable-nodpi/"
fi

echo "[sync-inpaint] Fetching latest Inpaint release APK URL..."
RELEASE_JSON="$(curl -fsSL "$INPAINT_API_URL")"
INPAINT_TAG="$(python3 -c 'import json,sys; print(json.loads(sys.stdin.read()).get("tag_name",""))' <<< "$RELEASE_JSON")"
if [ -n "${GITHUB_ENV:-}" ] && [ -n "$INPAINT_TAG" ]; then
  echo "INPAINT_RELEASE_TAG=$INPAINT_TAG" >> "$GITHUB_ENV"
fi
echo "[sync-inpaint] Upstream release tag: ${INPAINT_TAG:-unknown}"
APK_URL="$(python3 -c '
import json, sys
d = json.loads(sys.stdin.read())
for a in d.get("assets", []):
    if a.get("name", "").endswith(".apk"):
        print(a["browser_download_url"])
        break
' <<< "$RELEASE_JSON")"

if [ -z "$APK_URL" ]; then
  echo "::error::Could not find APK asset in latest inpaint-Hcode91-StableAndroid release"
  exit 1
fi

echo "[sync-inpaint] Downloading $APK_URL..."
curl -fSL -o "$TMP_APK" "$APK_URL"

mkdir -p "$TMP_EXTRACT"
unzip -q "$TMP_APK" "lib/arm64-v8a/*.so" "assets/*" -d "$TMP_EXTRACT"

for so in "$TMP_EXTRACT/lib/arm64-v8a/"*.so; do
  base="$(basename "$so")"
  case "$base" in
    libonnxruntime.so|libonnxruntime4j_jni.so|libc++_shared.so)
      echo "[sync-inpaint] Skipping duplicate runtime library: $base"
      ;;
    *)
      cp "$so" "$PLUGIN_DIR/jniLibs/arm64-v8a/"
      ;;
  esac
done

if [ ! -f "$PLUGIN_DIR/jniLibs/arm64-v8a/libstableandroid.so" ]; then
  echo "::error::libstableandroid.so missing after extraction"
  exit 1
fi

if [ -d "$TMP_EXTRACT/assets" ]; then
  cp -r "$TMP_EXTRACT/assets/"* "$PLUGIN_DIR/assets/"
fi

rm -rf "$TMP_REPO" "$TMP_APK" "$TMP_EXTRACT"

echo "[sync-inpaint] Synced Kotlin files:"
ls -1 "$PLUGIN_DIR/java/com/hcode91/stableandroid/"
echo "[sync-inpaint] Synced jniLibs:"
ls -lh "$PLUGIN_DIR/jniLibs/arm64-v8a/"
echo "[sync-inpaint] Synced assets:"
ls -lh "$PLUGIN_DIR/assets/"
