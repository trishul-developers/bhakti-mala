import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun readPackageVersion(): String {
    val pkgFile = rootProject.file("../package.json")
    require(pkgFile.exists()) { "package.json not found at ${pkgFile.absolutePath}" }
    val match = Regex(""""version"\s*:\s*"(\d+\.\d+\.\d+)"""").find(pkgFile.readText())
        ?: error("Unable to parse SemVer 'version' from ${pkgFile.absolutePath}")
    return match.groupValues[1]
}

fun deriveVersionCode(versionName: String): Int {
    val parts = versionName.split(".")
    require(parts.size == 3) { "Expected SemVer X.Y.Z, got $versionName" }
    val major = parts[0].toInt()
    val minor = parts[1].toInt()
    val patch = parts[2].toInt()
    return major * 1_000_000 + minor * 1_000 + patch
}

val appVersionName = readPackageVersion()
val appVersionCode = deriveVersionCode(appVersionName)

val generatedWebAssetsDir = layout.buildDirectory.dir("generated/assets/web")

val generateIcons by tasks.registering(Exec::class) {
    workingDir = rootProject.file("..")
    commandLine("node", "scripts/generate-icons.mjs")
    onlyIf {
        !file("src/main/res/mipmap-mdpi/ic_launcher.png").exists() ||
            !rootProject.file("../www/icons/icon-192.png").exists()
    }
}

val syncWebAssets by tasks.registering(Sync::class) {
    dependsOn(generateIcons)
    from(rootProject.file("../www")) {
        exclude("sw.js", "manifest.webmanifest")
    }
    into(generatedWebAssetsDir)
}

android {
    namespace = "com.trishul.bhaktimala"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.trishul.bhaktimala"
        minSdk = 24
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersionName
    }

    sourceSets {
        getByName("main") {
            assets.srcDir(generatedWebAssetsDir)
        }
    }

    signingConfigs {
        val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
        val ksPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        val keyAliasEnv = System.getenv("ANDROID_KEY_ALIAS")
        val keyPasswordEnv = System.getenv("ANDROID_KEY_PASSWORD")

        if (!ksPath.isNullOrBlank() && File(ksPath).exists() &&
            !ksPassword.isNullOrBlank() && !keyAliasEnv.isNullOrBlank() && !keyPasswordEnv.isNullOrBlank()
        ) {
            create("release") {
                storeFile = File(ksPath)
                storePassword = ksPassword
                keyAlias = keyAliasEnv
                keyPassword = keyPasswordEnv
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
                enableV4Signing = false
            }
        }
    }

    buildTypes {
        getByName("debug") {
            isMinifyEnabled = false
            isShrinkResources = false
        }
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfigs.findByName("release")?.let { releaseSigning ->
                signingConfig = releaseSigning
            }
        }
    }

    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += setOf(
                "/META-INF/{AL2.0,LGPL2.1}",
                "/META-INF/*.kotlin_module"
            )
        }
    }
}

tasks.named("preBuild") {
    dependsOn(generateIcons, syncWebAssets)
}

dependencies {
    // Zero AndroidX / Capacitor / third-party runtime dependencies.
    // Uses pure Android framework android.app.Activity + android.webkit.WebView.
}
