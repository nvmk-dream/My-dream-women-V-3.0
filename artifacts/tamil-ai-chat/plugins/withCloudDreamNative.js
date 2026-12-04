const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const KOTLIN_COMPOSE_VERSION = "2.1.20";
const PACKAGE_IMPORT = "import com.smk1.tamilaichat.CloudDreamPackage";
const PACKAGE_NAME = "CloudDreamPackage";

function ensureItem(list, keyAttr, keyVal, itemObj) {
  const idx = list.findIndex((item) => item && item.$ && item.$[keyAttr] === keyVal);
  if (idx >= 0) {
    list[idx] = itemObj;
  } else {
    list.push(itemObj);
  }
}

function injectHostRImportRecursive(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      injectHostRImportRecursive(full);
    } else if (entry.name.endsWith(".kt")) {
      let content = fs.readFileSync(full, "utf8");
      if (content.includes("R.") && !content.includes("import com.smk1.tamilaichat.R")) {
        content = content.replace(
          /^(package\s+com\.nvmkdream\.clouddreamstudio[^\n]*\n)/m,
          "$1import com.smk1.tamilaichat.R\n",
        );
        fs.writeFileSync(full, content, "utf8");
      }
    }
  }
}

function withCloudDreamNative(config) {
  config = withDangerousMod(config, [
    "android",
    async (config) => {
      const appMainDir = path.join(
        config.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
      );
      const pluginDir = path.join(__dirname, "cloud-dream-native");
      const hostJavaDir = path.join(appMainDir, "java");
      const hostPackageDir = path.join(hostJavaDir, "com", "smk1", "tamilaichat");
      const cdJavaDest = path.join(hostJavaDir, "com", "nvmkdream", "clouddreamstudio");

      fs.mkdirSync(hostPackageDir, { recursive: true });
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "CloudDreamModule.kt"),
        path.join(hostPackageDir, "CloudDreamModule.kt"),
      );
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "CloudDreamPackage.kt"),
        path.join(hostPackageDir, "CloudDreamPackage.kt"),
      );

      const javaSrc = path.join(pluginDir, "java", "com", "nvmkdream", "clouddreamstudio");
      if (fs.existsSync(javaSrc)) {
        fs.mkdirSync(cdJavaDest, { recursive: true });
        fs.cpSync(javaSrc, cdJavaDest, { recursive: true, force: true });
        injectHostRImportRecursive(cdJavaDest);
      }

      const resSrc = path.join(pluginDir, "res");
      const resDest = path.join(appMainDir, "res");
      if (fs.existsSync(resSrc)) {
        fs.mkdirSync(resDest, { recursive: true });
        fs.cpSync(resSrc, resDest, { recursive: true, force: true });
      }

      return config;
    },
  ]);

  config = withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    manifest["uses-permission"] = manifest["uses-permission"] ?? [];
    for (const perm of [
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE",
    ]) {
      ensureItem(manifest["uses-permission"], "android:name", perm, {
        $: { "android:name": perm },
      });
    }

    const application = manifest.application?.[0];
    if (!application) {
      throw new Error("Cloud Dream integration could not find the Android application manifest.");
    }
    application.$ = application.$ ?? {};
    application.$["android:usesCleartextTraffic"] = "true";

    application.activity = application.activity ?? [];
    ensureItem(
      application.activity,
      "android:name",
      "com.nvmkdream.clouddreamstudio.MainActivity",
      {
        $: {
          "android:name": "com.nvmkdream.clouddreamstudio.MainActivity",
          "android:exported": "false",
          "android:label": "@string/cloud_dream_app_name",
          "android:theme": "@style/Theme.CloudDreamStudio",
          "android:launchMode": "singleTop",
          "android:configChanges":
            "orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden|uiMode",
          "android:windowSoftInputMode": "adjustResize",
        },
      },
    );

    return config;
  });

  config = withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents;
    if (!contents.includes("org.jetbrains.kotlin.plugin.compose")) {
      contents =
        `plugins {\n    id 'org.jetbrains.kotlin.plugin.compose' version '${KOTLIN_COMPOSE_VERSION}'\n}\n\n` +
        contents;
    }

    const marker = "// Cloud Dream Studio native dependencies";
    if (!contents.includes(marker)) {
      const dependencyBlock = /dependencies\s*\{/;
      if (!dependencyBlock.test(contents)) {
        throw new Error("Cloud Dream integration could not find the Android dependencies block.");
      }
      const lines = [
        marker,
        '    implementation(platform("androidx.compose:compose-bom:2024.12.01"))',
        '    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")',
        '    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")',
        '    implementation("androidx.compose.material:material-icons-extended")',
        '    implementation("com.squareup.okhttp3:okhttp:4.12.0")',
        '    implementation("io.coil-kt:coil-compose:2.7.0")',
        '    implementation("androidx.media3:media3-exoplayer:1.5.1")',
        '    implementation("androidx.media3:media3-ui:1.5.1")',
      ].join("\n");
      contents = contents.replace(dependencyBlock, (match) => `${match}\n${lines}`);
    }

    if (!contents.includes("compose true")) {
      contents += `\n// Cloud Dream Compose config\nandroid {\n    buildFeatures {\n        compose true\n    }\n}\n`;
    }

    config.modResults.contents = contents;
    return config;
  });

  return withMainApplication(config, (config) => {
    const { contents, language } = config.modResults;
    if (contents.includes(PACKAGE_IMPORT)) return config;

    if (language === "kotlin" || language === "kt") {
      config.modResults.contents = contents
        .replace(/^(package [^\n]+\n)/m, `$1\n${PACKAGE_IMPORT}\n`)
        .replace(
          "PackageList(this).packages.apply {",
          `PackageList(this).packages.apply {\n      add(${PACKAGE_NAME}())`,
        );
    } else {
      config.modResults.contents = contents
        .replace(/^(package [^\n]+;\n)/m, `$1\n${PACKAGE_IMPORT};\n`)
        .replace(
          "List<ReactPackage> packages = new PackageList(this).getPackages();",
          `List<ReactPackage> packages = new PackageList(this).getPackages();\n    packages.add(new ${PACKAGE_NAME}());`,
        );
    }
    return config;
  });
}

module.exports = withCloudDreamNative;
