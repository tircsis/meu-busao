# Regras ProGuard / R8 — Meu Busão (Google Mobile Ads SDK + WebView)
-keep class br.com.meubusao.bh.** { *; }
-keepattributes *Annotation*,JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
