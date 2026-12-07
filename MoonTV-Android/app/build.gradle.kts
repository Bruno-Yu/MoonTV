plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.moontv.android"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.moontv.android"
        minSdk = 21
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // 正式站（Cloudflare Pages，前面有 Cloudflare Access）。release 一律用這個。
        buildConfigField("String", "MOONTV_URL", "\"https://moontv-52s.pages.dev\"")
    }

    buildTypes {
        debug {
            // 只有 debug 可以改網址，給區網測試用：
            //   ./gradlew assembleDebug -PMOONTV_DEBUG_URL=http://192.168.x.x:3000
            val debugUrl = (project.findProperty("MOONTV_DEBUG_URL") as String?)
                ?.trim()?.takeIf { it.isNotEmpty() }
            if (debugUrl != null) {
                buildConfigField("String", "MOONTV_URL", "\"$debugUrl\"")
            }
        }
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
    
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    
    kotlinOptions {
        jvmTarget = "17"
    }
    
    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    // AndroidX
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
    
    // Gson
    implementation("com.google.code.gson:gson:2.10.1")

    // Native player (Media3 1.4.x is the last line that builds with compileSdk 34)
    val media3 = "1.4.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-ui:$media3")
    
    // Testing
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.5")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.1")
}
