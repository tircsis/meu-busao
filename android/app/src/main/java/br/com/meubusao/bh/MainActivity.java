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
    private FrameLayout adContainerView;
    private AdView adView;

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
        adContainerView = findViewById(R.id.ad_banner_container);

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

        // Inicializa o Google Mobile Ads SDK (AdMob) em segundo plano e carrega o Banner no rodapé
        new Thread(() -> MobileAds.initialize(this, initializationStatus ->
            runOnUiThread(this::loadAdaptiveFooterBanner)
        )).start();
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
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " MeuBusaoAndroid/1.2");

        // Ponte nativa para agendar alarmes + push notifications com sinal sonoro
        webView.addJavascriptInterface(new BusAlarmBridge(), "MeuBusaoAlarm");

        webView.setWebViewClient(new LocalAssetsWebViewClient(getAssets()));
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView.HitTestResult result = view.getHitTestResult();
                String extra = result != null ? result.getExtra() : null;
                if (extra != null && (extra.startsWith("http://") || extra.startsWith("https://"))) {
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
            runOnUiThread(() -> {
                ensureNotificationPermission();
                BusAlarmReceiver.scheduleAlarm(
                    getApplicationContext(),
                    id,
                    lineCode,
                    triggerAtMs,
                    title,
                    body,
                    repeatMode
                );
            });
        }

        @JavascriptInterface
        public void cancelAlarm(int id) {
            runOnUiThread(() -> BusAlarmReceiver.cancelAlarm(getApplicationContext(), id));
        }

        @JavascriptInterface
        public void testNotification(String title, String body) {
            runOnUiThread(() -> {
                ensureNotificationPermission();
                BusAlarmReceiver.showAlarmNotification(getApplicationContext(), 999999, null, title, body);
            });
        }
    }

    private void loadAdaptiveFooterBanner() {
        if (isFinishing() || isDestroyed() || adContainerView == null) {
            return;
        }
        String adUnitId = BuildConfig.ADMOB_BANNER_UNIT_ID;
        if (adUnitId == null || adUnitId.trim().isEmpty()) {
            adContainerView.setVisibility(View.GONE);
            return;
        }

        adContainerView.post(() -> {
            if (isFinishing() || isDestroyed()) return;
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

    private void openExternalUrl(String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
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
        if (adView != null) {
            adView.resume();
        }
    }

    @Override
    protected void onDestroy() {
        if (adView != null) {
            adView.destroy();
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

            if (path.contains("..")) {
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
