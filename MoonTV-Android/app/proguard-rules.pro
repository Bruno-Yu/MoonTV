# Add project specific ProGuard rules here.
-keepattributes *Annotation*
-keepattributes JavascriptInterface
-keep class com.moontv.android.WebAppInterface { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Bridge payloads are (de)serialised with Gson by field name; the web page
# reads these names (src/lib/tv-native-player.ts), so keep them.
-keep class com.moontv.android.bridge.** { *; }
