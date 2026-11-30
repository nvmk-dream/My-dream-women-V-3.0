#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PLUGIN_DIR="$APP_DIR/plugins/facefusion-native"

FF_REPO_SLUG="nvmk-dream/facefusion-mobile"
FF_REPO_URL="https://github.com/${FF_REPO_SLUG}.git"
FF_API_URL="https://api.github.com/repos/${FF_REPO_SLUG}/releases/latest"
FF_WEB_LATEST="https://github.com/${FF_REPO_SLUG}/releases/latest"

TMP_REPO="/tmp/facefusion_sync_repo"
rm -rf "$TMP_REPO"

echo "[sync-facefusion] Resolving latest release tag from ${FF_REPO_SLUG}..."
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
FF_TAG=""
if [ -n "$TOKEN" ]; then
  FF_TAG="$(curl -fsSL -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "$FF_API_URL" 2>/dev/null \
    | python3 -c 'import json,sys; print(json.load(sys.stdin).get("tag_name",""))' 2>/dev/null || true)"
fi
if [ -z "$FF_TAG" ]; then
  LOC_URL="$(curl -sI "$FF_WEB_LATEST" | awk 'tolower($1)=="location:"{print $2}' | tr -d '\r\n' || true)"
  FF_TAG="${LOC_URL##*/}"
fi
if [ -n "${GITHUB_ENV:-}" ] && [ -n "$FF_TAG" ]; then
  echo "FACEFUSION_RELEASE_TAG=$FF_TAG" >> "$GITHUB_ENV"
fi
echo "[sync-facefusion] Upstream release tag: ${FF_TAG:-unknown}"

echo "[sync-facefusion] Cloning $FF_REPO_URL (main)..."
git clone --depth 1 --branch main "$FF_REPO_URL" "$TMP_REPO"

UP_MAIN="$TMP_REPO/work/android/app/src/main"
UP_JAVA="$UP_MAIN/java/com/facefusion/mobile"
DST_JAVA="$PLUGIN_DIR/java/com/facefusion/mobile"

# Backup MDW-customized UI/host files so they are NEVER overwritten
TMP_BACKUP="/tmp/ff_mdw_preserve"
rm -rf "$TMP_BACKUP"
mkdir -p "$TMP_BACKUP"
for keep in \
  "FaceFusionFileProvider.kt" \
  "ui/Theme.kt" \
  "ui/AppScaffold.kt"; do
  if [ -f "$DST_JAVA/$keep" ]; then
    mkdir -p "$TMP_BACKUP/$(dirname "$keep")"
    cp "$DST_JAVA/$keep" "$TMP_BACKUP/$keep"
  fi
done

echo "[sync-facefusion] Syncing shared Kotlin sources while preserving MDW customizations..."
rm -rf "$DST_JAVA"
mkdir -p "$DST_JAVA"
cp -r "$UP_JAVA/"* "$DST_JAVA/"

# Restore MDW-preserved files
for keep in \
  "FaceFusionFileProvider.kt" \
  "ui/Theme.kt" \
  "ui/AppScaffold.kt"; do
  if [ -f "$TMP_BACKUP/$keep" ]; then
    mkdir -p "$DST_JAVA/$(dirname "$keep")"
    cp "$TMP_BACKUP/$keep" "$DST_JAVA/$keep"
  fi
done
rm -rf "$TMP_BACKUP"

# Sync non-launcher drawables from upstream
mkdir -p "$PLUGIN_DIR/res/drawable"
shopt -s nullglob
for f in "$UP_MAIN/res/drawable/"*; do
  base="$(basename "$f")"
  case "$base" in
    ic_launcher*|ff_mark*) continue ;;
    *) cp "$f" "$PLUGIN_DIR/res/drawable/" ;;
  esac
done

# Sync webui.html / assets if updated upstream
if [ -d "$UP_MAIN/assets" ]; then
  mkdir -p "$PLUGIN_DIR/assets"
  cp -r "$UP_MAIN/assets/"* "$PLUGIN_DIR/assets/"
fi

# Apply deterministic MDW adaptations & merge any brand-new string keys
python3 - "$DST_JAVA" "$UP_MAIN/res/values/strings.xml" "$PLUGIN_DIR/res/values/ff_strings.xml" <<'PY'
import os, re, sys, xml.etree.ElementTree as ET

dst_java, up_strings_path, mdw_strings_path = sys.argv[1], sys.argv[2], sys.argv[3]

for dp, _, fns in os.walk(dst_java):
    for fn in sorted(fns):
        if not fn.endswith(".kt"):
            continue
        rel = os.path.relpath(os.path.join(dp, fn), dst_java).replace("\\", "/")
        if rel in ("FaceFusionFileProvider.kt", "ui/Theme.kt", "ui/AppScaffold.kt"):
            continue
        p = os.path.join(dp, fn)
        s = open(p, encoding="utf-8").read()

        # 1. Host R & BuildConfig package adaptation
        s = s.replace("import com.facefusion.mobile.R", "import com.smk1.tamilaichat.R")
        if "import com.smk1.tamilaichat.R" not in s and re.search(r'(?<![.\w])R\.(string|drawable|color|xml|raw)\b', s):
            s = re.sub(r'^(package\s+[^\n]+\n)', r'\1\nimport com.smk1.tamilaichat.R\n', s, count=1)
        s = s.replace("com.facefusion.mobile.BuildConfig.", "com.smk1.tamilaichat.BuildConfig.")

        # 2. MainActivity authority & AppScaffold Back button
        if rel == "MainActivity.kt":
            s = s.replace('"$packageName.fileprovider"', '"$packageName.fffileprovider"')
            if "onBack =" not in s:
                target_block = "                    showLive = true,\n                ) { pad ->"
                repl_block = '''                    showLive = true,
                    onBack = {
                        if (screen == Screen.Live) stopLive()
                        finish()
                    },
                ) { pad ->'''
                if target_block in s:
                    s = s.replace(target_block, repl_block, 1)
                else:
                    s = re.sub(
                        r'(\n\s*showLive\s*=\s*true,)(\s*\n\s*\)\s*\{\s*pad\s*->)',
                        r'\1\n                    onBack = {\n                        if (screen == Screen.Live) stopLive()\n                        finish()\n                    },\2',
                        s,
                        count=1,
                    )

        # 3. MDW Pastel accent preservation in shared screens
        if rel in ("ui/SourceRow.kt", "ui/SwapScreen.kt"):
            s = s.replace("FfRedDeep", "MdwPinkDeep")
            s = re.sub(r'\bFfRed\b', "MdwPink", s)

        # 4. Keep MDW rounded pill TabRow styling in SettingsScreen.kt
        if rel == "ui/SettingsScreen.kt":
            for imp in [
                "import androidx.compose.foundation.BorderStroke",
                "import androidx.compose.foundation.shape.RoundedCornerShape",
            ]:
                if imp not in s:
                    s = s.replace("import androidx.compose.material3.*\n", f"{imp}\nimport androidx.compose.material3.*\n", 1)
            old_tab = """    TabRow(selectedTabIndex = tab) {
        listOf(R.string.set_tab_models, R.string.set_tab_device,
               R.string.set_tab_api, R.string.set_tab_about).forEachIndexed { i, res ->
            Tab(selected = tab == i, onClick = { tab = i },
                text = { Text(stringResource(res)) })
        }
    }"""
            new_tab = """    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp),
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        TabRow(
            selectedTabIndex = tab,
            containerColor = androidx.compose.ui.graphics.Color.Transparent,
            contentColor = MaterialTheme.colorScheme.primary,
        ) {
            listOf(R.string.set_tab_models, R.string.set_tab_device,
                   R.string.set_tab_api, R.string.set_tab_about).forEachIndexed { i, res ->
                Tab(
                    selected = tab == i,
                    onClick = { tab = i },
                    text = {
                        Text(
                            stringResource(res),
                            fontWeight = if (tab == i) FontWeight.Bold else FontWeight.Medium,
                            color = if (tab == i) MaterialTheme.colorScheme.primary
                                    else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                )
            }
        }
    }"""
            if old_tab in s:
                s = s.replace(old_tab, new_tab, 1)

        open(p, "w", encoding="utf-8").write(s)

# 5. Merge any new string keys added in facefusion-mobile without overwriting existing ff_strings.xml entries
if os.path.exists(up_strings_path) and os.path.exists(mdw_strings_path):
    up_tree = ET.parse(up_strings_path)
    mdw_tree = ET.parse(mdw_strings_path)
    mdw_root = mdw_tree.getroot()
    existing_keys = {el.attrib.get("name") for el in mdw_root.findall("string")}
    added = 0
    for el in up_tree.getroot().findall("string"):
        name = el.attrib.get("name")
        if name and name not in existing_keys:
            mdw_root.append(el)
            existing_keys.add(name)
            added += 1
    if added > 0:
        ET.indent(mdw_tree, space="    ")
        mdw_tree.write(mdw_strings_path, encoding="utf-8", xml_declaration=True)
        print(f"[sync-facefusion] Merged {added} new string keys into ff_strings.xml")
PY

rm -rf "$TMP_REPO"
echo "[sync-facefusion] Synced Kotlin files cleanly (MDW Theme, AppScaffold, Bridge, FileProvider preserved)."
