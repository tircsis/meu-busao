package br.com.meubusao.bh;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.MobileAds;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends AppCompatActivity {

    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + APP_HOST + "/index.html";
    private static final int REQ_POST_NOTIFICATIONS = 2026;

    private WebView webView;
    private View adDividerView;
    private FrameLayout adContainerView;
    private AdView adView;
    private BillingManager billingManager;
    private boolean mobileAdsInitialized = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        BusAlarmReceiver.ensureNotificationChannel(this);

        Window window = getWindow();
        window.setStatusBarColor(0xFF0B3D60);
        window.setNavigationBarColor(0xFFFFFFFF);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            decor.setSystemUiVisibility(flags);
        }

        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webview);
        adDividerView = findViewById(R.id.ad_banner_divider);
        adContainerView = findViewById(R.id.ad_banner_container);

        billingManager = new BillingManager(this, this::handleBillingStateChanged);

        configureWebView();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(buildStartUrl(getIntent()));
        }

        billingManager.startConnection();

        if (billingManager.isAdFree()) {
            hideAndDestroyAds();
        } else {
            initMobileAdsIfNeeded();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String lineCode = intent != null ? intent.getStringExtra(BusAlarmReceiver.EXTRA_LINE_CODE) : null;
        if (lineCode != null && !lineCode.isEmpty() && webView != null) {
            webView.loadUrl(buildStartUrl(intent));
        }
    }

    private String buildStartUrl(Intent intent) {
        if (intent != null) {
            String lineCode = intent.getStringExtra(BusAlarmReceiver.EXTRA_LINE_CODE);
            if (lineCode != null && !lineCode.trim().isEmpty()) {
                try {
                    return START_URL + "?linha=" + URLEncoder.encode(lineCode.trim(), "UTF-8");
                } catch (Exception ignored) {
                }
            }
        }
        return START_URL;
    }

    private void ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    REQ_POST_NOTIFICATIONS
                );
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSaveFormData(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " MeuBusaoAndroid/1.4");

        // Ponte nativa para agendar alarmes + push notifications com sinal sonoro
        webView.addJavascriptInterface(new BusAlarmBridge(), "MeuBusaoAlarm");
        // Ponte nativa para compra única "Versão Sem Anúncios" via Google Play Billing
        webView.addJavascriptInterface(new BillingBridge(), "MeuBusaoBilling");

        webView.setWebViewClient(new LocalAssetsWebViewClient(getAssets()));
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView.HitTestResult result = view.getHitTestResult();
                String extra = result != null ? result.getExtra() : null;
                if (extra != null && isAllowedExternalUrl(extra)) {
                    openExternalUrl(extra);
                    return false;
                }
                WebView tempWebView = new WebView(MainActivity.this);
                tempWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView wv, WebResourceRequest req) {
                        openExternalUrl(req.getUrl().toString());
                        wv.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(tempWebView);
                resultMsg.sendToTarget();
                return true;
            }
        });
    }

    private String sanitizeText(String input, int maxLen) {
        if (input == null) return "";
        String cleaned = input.replaceAll("[\\p{Cntrl}&&[^\n\t]]", "").trim();
        return cleaned.length() > maxLen ? cleaned.substring(0, maxLen) : cleaned;
    }

    private class BusAlarmBridge {
        @JavascriptInterface
        public void scheduleAlarm(
            int id,
            String lineCode,
            String lineName,
            String dirName,
            String targetTime,
            long triggerAtMs,
            String title,
            String body,
            String repeatMode
        ) {
            final String safeLine = sanitizeText(lineCode, 16);
            final String safeTitle = sanitizeText(title, 100);
            final String safeBody = sanitizeText(body, 220);
            final String safeRepeat = ("daily".equals(repeatMode) || "weekdays".equals(repeatMode)) ? repeatMode : "once";
            final long now = System.currentTimeMillis();
            final long safeTrigger = Math.max(now + 5000L, Math.min(triggerAtMs, now + 8L * 86400000L));

            runOnUiThread(() -> {
                ensureNotificationPermission();
                BusAlarmReceiver.scheduleAlarm(
                    getApplicationContext(),
                    id,
                    safeLine,
                    safeTrigger,
                    safeTitle,
                    safeBody,
                    safeRepeat
                );
            });
        }

        @JavascriptInterface
        public void cancelAlarm(int id) {
            runOnUiThread(() -> BusAlarmReceiver.cancelAlarm(getApplicationContext(), id));
        }

        @JavascriptInterface
        public void testNotification(String title, String body) {
            final String safeTitle = sanitizeText(title, 100);
            final String safeBody = sanitizeText(body, 220);
            runOnUiThread(() -> {
                ensureNotificationPermission();
                BusAlarmReceiver.showAlarmNotification(getApplicationContext(), 999999, null, safeTitle, safeBody);
            });
        }
    }

    private class BillingBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return true;
        }

        @JavascriptInterface
        public boolean isAdFree() {
            return billingManager != null && billingManager.isAdFree();
        }

        @JavascriptInterface
        public String getPrice() {
            return billingManager != null ? billingManager.getFormattedPrice() : "";
        }

        @JavascriptInterface
        public void purchaseRemoveAds() {
            runOnUiThread(() -> {
                if (billingManager != null) {
                    billingManager.launchPurchaseFlow(MainActivity.this);
                }
            });
        }

        @JavascriptInterface
        public void restorePurchases() {
            runOnUiThread(() -> {
                if (billingManager != null) {
                    billingManager.queryPurchases(true);
                }
            });
        }
    }

    private void handleBillingStateChanged(boolean adFree, String formattedPrice, String statusMessage) {
        if (isFinishing() || isDestroyed()) {
            return;
        }
        if (adFree) {
            hideAndDestroyAds();
        } else if (adView == null) {
            initMobileAdsIfNeeded();
        }
        pushBillingStateToWeb(adFree, formattedPrice, statusMessage);
    }

    private void pushBillingStateToWeb(boolean adFree, String formattedPrice, String statusMessage) {
        if (webView == null || isFinishing() || isDestroyed()) return;
        String safePrice = JSONObject.quote(formattedPrice != null ? formattedPrice : "");
        String safeMsg = JSONObject.quote(statusMessage != null ? statusMessage : "");
        String js = "window.onMeuBusaoBillingUpdate && window.onMeuBusaoBillingUpdate("
            + (adFree ? "true" : "false") + "," + safePrice + "," + safeMsg + ");";
        webView.evaluateJavascript(js, null);
    }

    private void initMobileAdsIfNeeded() {
        if (billingManager != null && billingManager.isAdFree()) {
            hideAndDestroyAds();
            return;
        }
        if (adDividerView != null) {
            adDividerView.setVisibility(View.VISIBLE);
        }
        if (adContainerView != null) {
            adContainerView.setVisibility(View.VISIBLE);
        }
        if (mobileAdsInitialized) {
            if (adView == null) {
                loadAdaptiveFooterBanner();
            }
            return;
        }
        mobileAdsInitialized = true;
        new Thread(() -> MobileAds.initialize(this, initializationStatus ->
            runOnUiThread(this::loadAdaptiveFooterBanner)
        )).start();
    }

    private void hideAndDestroyAds() {
        if (adView != null) {
            adView.destroy();
            adView = null;
        }
        if (adContainerView != null) {
            adContainerView.removeAllViews();
            adContainerView.setVisibility(View.GONE);
        }
        if (adDividerView != null) {
            adDividerView.setVisibility(View.GONE);
        }
    }

    private void loadAdaptiveFooterBanner() {
        if (isFinishing() || isDestroyed() || adContainerView == null) {
            return;
        }
        if (billingManager != null && billingManager.isAdFree()) {
            hideAndDestroyAds();
            return;
        }
        String adUnitId = BuildConfig.ADMOB_BANNER_UNIT_ID;
        if (adUnitId == null || adUnitId.trim().isEmpty()) {
            hideAndDestroyAds();
            return;
        }

        adContainerView.post(() -> {
            if (isFinishing() || isDestroyed()) return;
            if (billingManager != null && billingManager.isAdFree()) {
                hideAndDestroyAds();
                return;
            }
            adView = new AdView(this);
            adView.setAdUnitId(adUnitId);
            adView.setAdSize(getAdaptiveBannerSize());

            adContainerView.removeAllViews();
            adContainerView.addView(adView);

            AdRequest adRequest = new AdRequest.Builder().build();
            adView.loadAd(adRequest);
        });
    }

    private AdSize getAdaptiveBannerSize() {
        DisplayMetrics outMetrics = getResources().getDisplayMetrics();
        float adWidthPixels = adContainerView.getWidth();
        if (adWidthPixels <= 0) {
            adWidthPixels = outMetrics.widthPixels;
        }
        int adWidth = (int) (adWidthPixels / outMetrics.density);
        return AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(this, adWidth);
    }

    private boolean isAllowedExternalUrl(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        return "https".equalsIgnoreCase(scheme) || "geo".equalsIgnoreCase(scheme);
    }

    private void openExternalUrl(String url) {
        if (!isAllowedExternalUrl(url)) {
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onPause() {
        if (adView != null) {
            adView.pause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (billingManager != null) {
            billingManager.queryPurchases(false);
        }
        if (adView != null) {
            adView.resume();
        }
    }

    @Override
    protected void onDestroy() {
        if (billingManager != null) {
            billingManager.destroy();
            billingManager = null;
        }
        if (adView != null) {
            adView.destroy();
            adView = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    private class LocalAssetsWebViewClient extends WebViewClient {
        private final AssetManager assets;

        LocalAssetsWebViewClient(AssetManager assets) {
            this.assets = assets;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String host = uri.getHost();
            if (APP_HOST.equalsIgnoreCase(host)) {
                return false;
            }
            openExternalUrl(uri.toString());
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!APP_HOST.equalsIgnoreCase(uri.getHost())) {
                return super.shouldInterceptRequest(view, request);
            }

            String path = uri.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) {
                path = "/index.html";
            }
            try {
                path = URLDecoder.decode(path, "UTF-8");
            } catch (Exception ignored) {
            }

            if (path.contains("..") || path.contains("\\") || path.indexOf('\0') >= 0) {
                return notFound();
            }

            String assetPath = "www" + (path.startsWith("/") ? path : "/" + path);
            try {
                InputStream is = assets.open(assetPath);
                String mime = guessMimeType(assetPath);
                Map<String, String> headers = new HashMap<>();
                headers.put("Access-Control-Allow-Origin", "*");
                headers.put("Cache-Control", "no-cache");
                return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, is);
            } catch (IOException e) {
                return notFound();
            }
        }

        private WebResourceResponse notFound() {
            return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                404,
                "Not Found",
                null,
                new ByteArrayInputStream("Not Found".getBytes(StandardCharsets.UTF_8))
            );
        }

        private String guessMimeType(String path) {
            String lower = path.toLowerCase(Locale.ROOT);
            if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
            if (lower.endsWith(".css")) return "text/css";
            if (lower.endsWith(".js")) return "application/javascript";
            if (lower.endsWith(".json")) return "application/json";
            if (lower.endsWith(".svg")) return "image/svg+xml";
            if (lower.endsWith(".png")) return "image/png";
            if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
            if (lower.endsWith(".webp")) return "image/webp";
            if (lower.endsWith(".woff2")) return "font/woff2";
            return "application/octet-stream";
        }
    }
}
