import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

/** Phiên bản dùng chung với bản máy tính, ghi ở package.json. */
/** `-PwebcrmVersion`: chỉ để tạo bản "mới hơn" cho bài thử cập nhật. */
val webcrmVersion = providers.gradleProperty("webcrmVersion").orNull ?: (JsonSlurper().parse(rootDir.resolve("../../package.json")) as Map<*, *>)["version"] as String
val webcrmCode = webcrmVersion.split(".").map(String::toInt).let { (a, b, c) -> a * 10000 + b * 100 + c }
/** Khóa ký nằm ngoài kho mã. Không có khóa thì bản release được ký bằng khóa thử của máy đang tạo. */
val signingKey = System.getenv("WEBCRM_KEYSTORE")?.let(::File)?.takeIf(File::exists)

android {
    namespace = "io.github.nguyenyencrm.webcrm"
    compileSdk = 36
    defaultConfig {
        applicationId = "io.github.nguyenyencrm.webcrm"
        minSdk = 26
        targetSdk = 36
        versionCode = webcrmCode
        versionName = webcrmVersion
    }
    signingConfigs {
        if (signingKey != null) create("webcrm") {
            storeFile = signingKey
            storeType = "PKCS12"
            storePassword = "webcrm-android"
            keyAlias = "webcrm"
            keyPassword = "webcrm-android"
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("webcrm") ?: signingConfigs.getByName("debug")
        }
    }
    buildFeatures { buildConfig = true }
    // Giao diện do `npm run mobile:build` tạo ra.
    sourceSets["main"].assets.srcDir("../../ui/dist")
    // Bộ lọc quảng cáo viết cho iPhone.
    androidResources { ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:<dir>_*:!CVS:!thumbs.db:!picasa.ini:!*~:!quang-cao-ios.json" }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint { warningsAsErrors = false; abortOnError = true }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.webkit:webkit:1.14.0")
}

tasks.named("preBuild") {
    doFirst { check(rootDir.resolve("../ui/dist/index.html").exists()) { "Chưa có giao diện. Chạy `npm run mobile:build` ở thư mục gốc trước." } }
}
