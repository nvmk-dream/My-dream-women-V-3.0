const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
  withMainApplication,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const PACKAGE_IMPORT = "import com.smk1.tamilaichat.InpaintPackage";
const PACKAGE_NAME = "InpaintPackage";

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

function injectHostRImport(ktFilePath) {
  let content = fs.readFileSync(ktFilePath, "utf8");
  if (!content.includes("R.") || content.includes("import com.smk1.tamilaichat.R")) {
    return;
  }
  content = content.replace(
    /^(package\s+com\.hcode91\.stableandroid[^\n]*\n)/m,
    "$1import com.smk1.tamilaichat.R\n",
  );
  fs.writeFileSync(ktFilePath, content, "utf8");
}

function withInpaintNative(config) {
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
      const pluginDir = path.join(__dirname, "inpaint-native");
      const hostJavaDir = path.join(appMainDir, "java");
      const hostPackageDir = path.join(hostJavaDir, "com", "smk1", "tamilaichat");
      const inpaintJavaDest = path.join(hostJavaDir, "com", "hcode91", "stableandroid");

      fs.mkdirSync(hostPackageDir, { recursive: true });
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "InpaintModule.kt"),
        path.join(hostPackageDir, "InpaintModule.kt"),
      );
      fs.copyFileSync(
        path.join(pluginDir, "bridge", "InpaintPackage.kt"),
        path.join(hostPackageDir, "InpaintPackage.kt"),
      );

      const javaSrc = path.join(pluginDir, "java", "com", "hcode91", "stableandroid");
      if (fs.existsSync(javaSrc)) {
        fs.mkdirSync(inpaintJavaDest, { recursive: true });
        fs.cpSync(javaSrc, inpaintJavaDest, { recursive: true, force: true });
        for (const entry of fs.readdirSync(inpaintJavaDest)) {
          if (entry.endsWith(".kt")) {
            injectHostRImport(path.join(inpaintJavaDest, entry));
          }
        }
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
      throw new Error("Inpaint integration could not find the Android application manifest.");
    }
    application.$ = application.$ ?? {};
    application.$["android:largeHeap"] = "true";
    application.$["android:extractNativeLibs"] = "true";

    application.activity = application.activity ?? [];
    ensureItem(application.activity, "android:name", "com.hcode91.stableandroid.MainActivity", {
      $: {
        "android:name": "com.hcode91.stableandroid.MainActivity",
        "android:exported": "false",
        "android:label": "@string/inpaint_app_name",
        "android:theme": "@style/Theme.InpaintSD",
        "android:launchMode": "singleTop",
        "android:configChanges": "orientation|screenSize|screenLayout|keyboardHidden|uiMode",
        "android:windowSoftInputMode": "adjustResize",
      },
    });

    application.service = application.service ?? [];
    ensureItem(application.service, "android:name", "com.hcode91.stableandroid.WorkService", {
      $: {
        "android:name": "com.hcode91.stableandroid.WorkService",
        "android:exported": "false",
        "android:foregroundServiceType": "dataSync",
      },
    });

    return config;
  });

  config = withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents;
    contents = contents.replace(
      /minSdkVersion\s+rootProject\.ext\.minSdkVersion/g,
      "minSdkVersion Math.max(29, rootProject.ext.minSdkVersion.toString().toInteger())",
    );
    contents = contents.replace(
      /minSdkVersion\s+(2[0-8])\b/g,
      "minSdkVersion 29",
    );

    if (!contents.includes("onnxruntime-android")) {
      const dependencyBlock = /dependencies\s*\{/;
      if (dependencyBlock.test(contents)) {
        contents = contents.replace(
          dependencyBlock,
          (m) => `${m}\n    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.28.0")`,
        );
      }
    }

    if (!contents.includes("// Inpaint packaging config")) {
      contents += `\n// Inpaint packaging config\nandroid {\n    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n            pickFirsts += "**/libc++_shared.so"\n        }\n    }\n}\n`;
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

module.exports = withInpaintNative;
