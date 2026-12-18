const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
  withMainApplication,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const KOTLIN_COMPOSE_VERSION = "2.1.20";
const PACKAGE_IMPORT = "import com.smk1.tamilaichat.DreamDiffusionPackage";
const PACKAGE_NAME = "DreamDiffusionPackage";

function ensureItem(list, keyAttr, keyVal, itemObj) {
  const idx = list.findIndex((item) => item && item.$ && item.$[keyAttr] === keyVal);
  if (idx >= 0) {
    list[idx] = itemObj;
  } else {
    list.push(itemObj);
  }
}

function setGradleProp(propsList, key, value) {
  const existing = propsList.find((item) => item.type === "property" && item.key === key);
  if (existing) {
    existing.value = value;
  } else {
    propsList.push({ type: "property", key, value });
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
      let changed = false;
      if (content.includes("com.dreamdiffusion.app.R")) {
        content = content.replace(/com\.dreamdiffusion\.app\.R\b/g, "com.smk1.tamilaichat.R");
        changed = true;
      }
      if (content.includes("com.dreamdiffusion.app.BuildConfig")) {
        content = content.replace(/com\.dreamdiffusion\.app\.BuildConfig\b/g, "com.smk1.tamilaichat.BuildConfig");
        changed = true;
      }
      if (/\bR\.(drawable|string|color|xml|style|mipmap|raw)\b/.test(content) && !content.includes("import com.smk1.tamilaichat.R")) {
        content = content.replace(
          /^(package\s+com\.dreamdiffusion\.app[^\n]*\n)/m,
          "$1import com.smk1.tamilaichat.R\n",
        );
        changed = true;
      }
      if (changed) {
        fs.writeFileSync(full, content, "utf8");
      }
    }
  }
}

function withDreamDiffusionNative(config) {
  config = withGradleProperties(config, (config) => {
    setGradleProp(config.modResults, "android.minSdkVersion", "29");
    return config;
  });

  config = withDangerousMod(config, [
    "android",
    async (config) => {
      const appMainDir = path.join(
        config.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
      );
      const pluginDir = path.join(__dirname, "dream-diffusion-native");
      const hostJavaDir = path.join(appMainDir, "java");
      const hostPackageDir = path.join(hostJavaDir, "com", "smk1", "tamilaichat");
      const ddJavaDest = path.join(hostJavaDir, "com", "dreamdiffusion", "app");

      fs.mkdirSync(hostPackageDir, { recursive: true });
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "DreamDiffusionModule.kt"),
        path.join(hostPackageDir, "DreamDiffusionModule.kt"),
      );
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "DreamDiffusionPackage.kt"),
        path.join(hostPackageDir, "DreamDiffusionPackage.kt"),
      );

      const javaSrc = path.join(pluginDir, "java", "com", "dreamdiffusion", "app");
      if (fs.existsSync(javaSrc)) {
        fs.mkdirSync(ddJavaDest, { recursive: true });
        fs.cpSync(javaSrc, ddJavaDest, { recursive: true, force: true });
        injectHostRImportRecursive(ddJavaDest);
      }

      const resSrc = path.join(pluginDir, "res");
      const resDest = path.join(appMainDir, "res");
      if (fs.existsSync(resSrc)) {
        fs.mkdirSync(resDest, { recursive: true });
        fs.cpSync(resSrc, resDest, { recursive: true, force: true });
      }

      const assetsSrc = path.join(pluginDir, "assets");
      const assetsDest = path.join(appMainDir, "assets");
      if (fs.existsSync(assetsSrc)) {
        fs.mkdirSync(assetsDest, { recursive: true });
        fs.cpSync(assetsSrc, assetsDest, { recursive: true, force: true });
      }

      const jniSrc = path.join(pluginDir, "jniLibs");
      const jniDest = path.join(appMainDir, "jniLibs");
      if (fs.existsSync(jniSrc)) {
        fs.mkdirSync(jniDest, { recursive: true });
        fs.cpSync(jniSrc, jniDest, { recursive: true, force: true });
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
      "android.permission.FOREGROUND_SERVICE",
      "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.WAKE_LOCK",
    ]) {
      ensureItem(manifest["uses-permission"], "android:name", perm, {
        $: { "android:name": perm },
      });
    }

    const application = manifest.application?.[0];
    if (!application) {
      throw new Error("Dream Diffusion integration could not find the Android application manifest.");
    }

    application.$ = application.$ ?? {};
    application.$["android:largeHeap"] = "true";
    application.$["android:extractNativeLibs"] = "true";
    application.$["android:usesCleartextTraffic"] = "true";

    application["uses-native-library"] = application["uses-native-library"] ?? [];
    for (const libName of ["libcdsprpc.so", "libadsprpc.so"]) {
      ensureItem(application["uses-native-library"], "android:name", libName, {
        $: {
          "android:name": libName,
          "android:required": "false",
        },
      });
    }

    application.provider = application.provider ?? [];
    ensureItem(
      application.provider,
      "android:name",
      "com.dreamdiffusion.app.data.DreamDiffusionFileProvider",
      {
        $: {
          "android:name": "com.dreamdiffusion.app.data.DreamDiffusionFileProvider",
          "android:authorities": "${applicationId}.ddfileprovider",
          "android:exported": "false",
          "android:grantUriPermissions": "true",
        },
        "meta-data": [
          {
            $: {
              "android:name": "android.support.FILE_PROVIDER_PATHS",
              "android:resource": "@xml/dd_file_paths",
            },
          },
        ],
      },
    );

    application.activity = application.activity ?? [];
    ensureItem(
      application.activity,
      "android:name",
      "com.dreamdiffusion.app.MainActivity",
      {
        $: {
          "android:name": "com.dreamdiffusion.app.MainActivity",
          "android:exported": "false",
          "android:label": "@string/dream_diffusion_app_name",
          "android:theme": "@style/Theme.DreamDiffusion",
          "android:launchMode": "singleTop",
          "android:configChanges":
            "orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden|uiMode",
          "android:windowSoftInputMode": "adjustResize",
        },
      },
    );

    application.service = application.service ?? [];
    ensureItem(
      application.service,
      "android:name",
      "com.dreamdiffusion.app.data.DownloadForegroundService",
      {
        $: {
          "android:name": "com.dreamdiffusion.app.data.DownloadForegroundService",
          "android:enabled": "true",
          "android:exported": "false",
          "android:foregroundServiceType": "dataSync",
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

    const marker = "// Dream Diffusion native dependencies";
    if (!contents.includes(marker)) {
      const dependencyBlock = /dependencies\s*\{/;
      if (!dependencyBlock.test(contents)) {
        throw new Error("Dream Diffusion integration could not find the Android dependencies block.");
      }
      const lines = [
        marker,
        '    implementation(platform("androidx.compose:compose-bom:2024.12.01"))',
        '    implementation("androidx.compose.material3:material3")',
        '    implementation("androidx.compose.foundation:foundation")',
        '    implementation("androidx.compose.material:material-icons-extended")',
        '    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")',
        '    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")',
        '    implementation("com.squareup.okhttp3:okhttp:4.12.0")',
        '    implementation("io.coil-kt:coil-compose:2.7.0")',
        '    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")',
        '    implementation("com.google.mlkit:translate:17.0.3")',
        '    implementation("com.google.mlkit:face-detection:16.1.7")',
        '    implementation("com.google.mlkit:pose-detection-accurate:18.0.0-beta5")',
        '    implementation("androidx.documentfile:documentfile:1.0.1")',
        '    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.28.0")',
      ].join("\n");
      contents = contents.replace(dependencyBlock, (match) => `${match}\n${lines}`);
    }

    const pkgMarker = "// Dream Diffusion packaging and resource config";
    if (!contents.includes(pkgMarker)) {
      contents += `\n${pkgMarker}\nandroid {\n    buildFeatures {\n        compose true\n    }\n    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n            pickFirsts += "**/libc++_shared.so"\n        }\n    }\n}\n`;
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

module.exports = withDreamDiffusionNative;
