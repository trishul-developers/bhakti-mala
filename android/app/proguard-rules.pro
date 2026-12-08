-keepattributes JavascriptInterface,*Annotation*

-keep class com.trishul.bhaktimala.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
