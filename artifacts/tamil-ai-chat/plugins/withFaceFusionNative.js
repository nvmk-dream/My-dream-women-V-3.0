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
const PACKAGE_IMPORT = "import com.smk1.tamilaichat.FaceFusionPackage";
const PACKAGE_NAME = "FaceFusionPackage";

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

function withFaceFusionNative(config) {
  config = withGradleProperties(config, (config) => {
    setGradleProp(config.modResults, "reactNativeArchitectures", "arm64-v8a");
    setGradleProp(config.modResults, "expo.useLegacyPackaging", "true");
    setGradleProp(
      config.modResults,
      "org.gradle.jvmargs",
      "-Xmx4096m -XX:MaxMetaspaceSize=1024m",
    );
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
      const pluginDir = path.join(__dirname, "facefusion-native");
      const hostJavaDir = path.join(appMainDir, "java");
      const hostPackageDir = path.join(hostJavaDir, "com", "smk1", "tamilaichat");
      const ffJavaDest = path.join(hostJavaDir, "com", "facefusion", "mobile");

      fs.mkdirSync(hostPackageDir, { recursive: true });
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "FaceFusionModule.kt"),
        path.join(hostPackageDir, "FaceFusionModule.kt"),
      );
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "FaceFusionPackage.kt"),
        path.join(hostPackageDir, "FaceFusionPackage.kt"),
      );

      fs.mkdirSync(ffJavaDest, { recursive: true });
      fs.cpSync(
        path.join(pluginDir, "java", "com", "facefusion", "mobile"),
        ffJavaDest,
        { recursive: true, force: true },
      );

      const resSrc = path.join(pluginDir, "res");
      const resDest = path.join(appMainDir, "res");
      fs.mkdirSync(resDest, { recursive: true });
      fs.cpSync(resSrc, resDest, { recursive: true, force: true });

      const assetsSrc = path.join(pluginDir, "assets");
      const assetsDest = path.join(appMainDir, "assets");
      fs.mkdirSync(assetsDest, { recursive: true });
      fs.cpSync(assetsSrc, assetsDest, { recursive: true, force: true });

      const jniSrc = path.join(pluginDir, "jniLibs");
      if (fs.existsSync(jniSrc)) {
        const jniDest = path.join(appMainDir, "jniLibs");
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
      "android.permission.CAMERA",
      "android.permission.RECORD_AUDIO",
      "android.permission.ACCESS_NETWORK_STATE",
    ]) {
      ensureItem(manifest["uses-permission"], "android:name", perm, {
        $: { "android:name": perm },
      });
    }

    manifest["uses-feature"] = manifest["uses-feature"] ?? [];
    ensureItem(manifest["uses-feature"], "android:name", "android.hardware.camera.any", {
      $: {
        "android:name": "android.hardware.camera.any",
        "android:required": "false",
      },
    });

    const application = manifest.application?.[0];
    if (!application) {
      throw new Error("FaceFusion integration could not find the Android application manifest.");
    }
    application.$ = application.$ ?? {};
    application.$["android:largeHeap"] = "true";
    application.$["android:extractNativeLibs"] = "true";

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
      "com.facefusion.mobile.FaceFusionFileProvider",
      {
        $: {
          "android:name": "com.facefusion.mobile.FaceFusionFileProvider",
          "android:authorities": "${applicationId}.fffileprovider",
          "android:exported": "false",
          "android:grantUriPermissions": "true",
        },
        "meta-data": [
          {
            $: {
              "android:name": "android.support.FILE_PROVIDER_PATHS",
              "android:resource": "@xml/ff_file_paths",
            },
          },
        ],
      },
    );

    application.activity = application.activity ?? [];
    ensureItem(application.activity, "android:name", "com.facefusion.mobile.MainActivity", {
      $: {
        "android:name": "com.facefusion.mobile.MainActivity",
        "android:exported": "false",
        "android:theme": "@style/Theme.FaceFusion",
        "android:configChanges": "orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden",
      },
    });

    application.service = application.service ?? [];
    for (const svcName of [
      "com.facefusion.mobile.DownloadService",
      "com.facefusion.mobile.BatchService",
      "com.facefusion.mobile.ApiService",
    ]) {
      ensureItem(application.service, "android:name", svcName, {
        $: {
          "android:name": svcName,
          "android:exported": "false",
          "android:foregroundServiceType": "dataSync",
        },
      });
    }

    return config;
  });

  config = withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents;

    if (!contents.includes("org.jetbrains.kotlin.plugin.compose")) {
      contents =
        `plugins {\n    id 'org.jetbrains.kotlin.plugin.compose' version '${KOTLIN_COMPOSE_VERSION}'\n}\n\n` +
        contents;
    }

    const dependencyMarker = "// FaceFusion native dependencies";
    if (!contents.includes(dependencyMarker)) {
      const dependencyBlock = /dependencies\s*\{/;
      if (!dependencyBlock.test(contents)) {
        throw new Error("FaceFusion integration could not find the Android dependencies block.");
      }
      const lines = [
        dependencyMarker,
        '    implementation(platform("androidx.compose:compose-bom:2024.10.01"))',
        '    implementation("androidx.activity:activity-compose:1.10.1")',
        '    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")',
        '    implementation("androidx.compose.ui:ui")',
        '    implementation("androidx.compose.material3:material3")',
        '    implementation("androidx.compose.ui:ui-tooling-preview")',
        '    implementation("androidx.core:core-ktx:1.15.0")',
        '    implementation("androidx.camera:camera-core:1.3.4")',
        '    implementation("androidx.camera:camera-camera2:1.3.4")',
        '    implementation("androidx.camera:camera-lifecycle:1.3.4")',
        '    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")',
        '    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.28.0")',
        '    implementation("androidx.documentfile:documentfile:1.0.1")',
      ].join("\n");
      contents = contents.replace(dependencyBlock, (match) => `${match}\n${lines}`);
    }

    const ffAndroidMarker = "// FaceFusion Android packaging and ABI config";
    if (!contents.includes(ffAndroidMarker)) {
      contents += `\n${ffAndroidMarker}\nandroid {\n    defaultConfig {\n        ndk {\n            abiFilters "arm64-v8a"\n        }\n    }\n    buildFeatures {\n        compose true\n        buildConfig true\n    }\n    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n            keepDebugSymbols += "**/*.so"\n            pickFirsts += "**/libc++_shared.so"\n        }\n    }\n}\n`;
    }

    config.modResults.contents = contents;
    return config;
  });

  return withMainApplication(config, (config) => {
    const { contents, language } = config.modResults;
    if (contents.includes(PACKAGE_IMPORT)) return config;

    if (language === "kotlin" || language === "kt") {
      if (!contents.includes("PackageList(this).packages.apply {")) {
        throw new Error("FaceFusion integration could not find the Kotlin package registration point.");
      }
      config.modResults.contents = contents
        .replace(/^(package [^\n]+\n)/m, `$1\n${PACKAGE_IMPORT}\n`)
        .replace(
          "PackageList(this).packages.apply {",
          `PackageList(this).packages.apply {\n      add(${PACKAGE_NAME}())`,
        );
    } else {
      if (!contents.includes("List<ReactPackage> packages = new PackageList(this).getPackages();")) {
        throw new Error("FaceFusion integration could not find the Java package registration point.");
      }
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

module.exports = withFaceFusionNative;
