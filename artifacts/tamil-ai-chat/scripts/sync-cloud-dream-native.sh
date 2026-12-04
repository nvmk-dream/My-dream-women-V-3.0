#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGIN_DIR="$APP_DIR/plugins/cloud-dream-native"
CD_REPO_SLUG="nvmk-dream/cloud-dream-studio"
CD_REPO_URL="https://github.com/${CD_REPO_SLUG}.git"
CD_API_URL="https://api.github.com/repos/${CD_REPO_SLUG}/releases/latest"
CD_WEB_LATEST="https://github.com/${CD_REPO_SLUG}/releases/latest"
TMP_REPO="/tmp/cloud_dream_sync_repo"

rm -rf "$TMP_REPO"
echo "[sync-cloud-dream] Cloning $CD_REPO_URL (main)..."
git clone --depth 1 --branch main "$CD_REPO_URL" "$TMP_REPO"

echo "[sync-cloud-dream] Syncing Kotlin sources & resources into $PLUGIN_DIR..."
rm -rf "$PLUGIN_DIR/java" "$PLUGIN_DIR/res"
mkdir -p "$PLUGIN_DIR/java/com/nvmkdream/clouddreamstudio"          "$PLUGIN_DIR/res/drawable-nodpi"          "$PLUGIN_DIR/res/values"

cp -r "$TMP_REPO/app/src/main/java/com/nvmkdream/clouddreamstudio/"*    "$PLUGIN_DIR/java/com/nvmkdream/clouddreamstudio/"

if [ -f "$TMP_REPO/app/src/main/res/drawable-nodpi/bg_studio_feather.jpg" ]; then
  cp "$TMP_REPO/app/src/main/res/drawable-nodpi/bg_studio_feather.jpg"      "$PLUGIN_DIR/res/drawable-nodpi/"
fi

if [ -f "$TMP_REPO/app/src/main/res/values/themes.xml" ]; then
  cp "$TMP_REPO/app/src/main/res/values/themes.xml"      "$PLUGIN_DIR/res/values/cloud_dream_themes.xml"
fi

cat > "$PLUGIN_DIR/res/values/cloud_dream_strings.xml" <<'XML'
<resources>
    <string name="cloud_dream_app_name">Cloud Dream Studio</string>
</resources>
XML

TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
CD_TAG=""
if [ -n "$TOKEN" ]; then
  RELEASE_JSON="$(curl -fsSL -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "$CD_API_URL" 2>/dev/null || true)"
  if [ -n "$RELEASE_JSON" ]; then
    CD_TAG="$(python3 -c 'import json,sys; print(json.loads(sys.stdin.read()).get("tag_name",""))' <<< "$RELEASE_JSON" 2>/dev/null || true)"
  fi
fi

if [ -z "$CD_TAG" ]; then
  LOC_URL="$(curl -sI "$CD_WEB_LATEST" | awk 'tolower($1)=="location:"{print $2}' | tr -d '\r\n')"
  CD_TAG="${LOC_URL##*/}"
fi

if [ -n "${GITHUB_ENV:-}" ] && [ -n "$CD_TAG" ]; then
  echo "CLOUD_DREAM_RELEASE_TAG=$CD_TAG" >> "$GITHUB_ENV"
fi
echo "[sync-cloud-dream] Upstream release tag: ${CD_TAG:-unknown}"

rm -rf "$TMP_REPO"
echo "[sync-cloud-dream] Synced Kotlin packages:"
find "$PLUGIN_DIR/java/com/nvmkdream/clouddreamstudio" -type f -name "*.kt" | sort
