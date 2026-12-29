package br.com.meubusao.bh;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.Window;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class MainActivity extends AppCompatActivity {

    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + APP_HOST + "/index.html";
    private static final int REQ_POST_NOTIFICATIONS = 2026;
    private static final int REQ_LOCATION = 2027;
    private static final String PREFS_ADS = "meubusao_ads_prefs";
    private static final String KEY_LAST_INTERSTITIAL_MS = "last_interstitial_shown_ms";
    private static final long INTERSTITIAL_COOLDOWN_MS = 15L * 60L * 1000L;

    private WebView webView;
    private View adDividerView;
    private FrameLayout adContainerView;
    private AdView adView;
    private InterstitialAd interstitialAd = null;
    private boolean interstitialLoading = false;
    private boolean interstitialShownThisSession = false;
    private BillingManager billingManager;
    private boolean mobileAdsInitialized = false;

    private GeolocationPermissions.Callback pendingGeoCallback = null;
    private String pendingGeoOrigin = null;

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

    private boolean hasLocationPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_LOCATION && pendingGeoCallback != null) {
            boolean granted = false;
            for (int r : grantResults) {
                if (r == PackageManager.PERMISSION_GRANTED) {
                    granted = true;
                    break;
                }
            }
            GeolocationPermissions.Callback cb = pendingGeoCallback;
            String orig = pendingGeoOrigin;
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
            cb.invoke(orig, granted, false);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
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
        settings.setUserAgentString(settings.getUserAgentString() + " MeuBusaoAndroid/2.0");

        // Ponte nativa para agendar alarmes + push notifications com sinal sonoro
        webView.addJavascriptInterface(new BusAlarmBridge(), "MeuBusaoAlarm");
        // Ponte nativa para compra única "Versão Sem Anúncios" via Google Play Billing
        webView.addJavascriptInterface(new BillingBridge(), "MeuBusaoBilling");
        // Ponte nativa para compartilhar horário com 1 toque (WhatsApp e demais apps)
        webView.addJavascriptInterface(new ShareBridge(), "MeuBusaoShare");
        // Ponte nativa para intersticial discreto (1x por sessão + cooldown de 15 min)
        webView.addJavascriptInterface(new AdsBridge(), "MeuBusaoAds");

        webView.setWebViewClient(new LocalAssetsWebViewClient(getAssets()));
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                // Concede geolocalização sob demanda apenas para o host interno do app
                if (origin == null || !origin.contains(APP_HOST)) {
                    callback.invoke(origin, false, false);
                    return;
                }
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                } else {
                    if (pendingGeoCallback != null) {
                        pendingGeoCallback.invoke(pendingGeoOrigin, false, false);
                    }
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        },
                        REQ_LOCATION
                    );
                }
            }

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

    private class ShareBridge {
        @JavascriptInterface
        public void shareText(String text) {
            final String safeText = sanitizeText(text, 1200);
            if (safeText.isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    sendIntent.putExtra(Intent.EXTRA_TEXT, safeText);
                    Intent chooser = Intent.createChooser(sendIntent, "Compartilhar no Meu Busão");
                    startActivity(chooser);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void openWhatsApp(String phoneDigits, String text) {
            final String safeText = sanitizeText(text, 1200);
            if (safeText.isEmpty()) return;
            final String rawDigits = phoneDigits == null ? "" : phoneDigits.replaceAll("[^0-9]", "");
            final String digits = rawDigits.length() > 15 ? rawDigits.substring(0, 15) : rawDigits;
            final String base = digits.length() >= 10
                ? "https://wa.me/" + digits
                : "https://wa.me/";
            final String url = base + "?text=" + Uri.encode(safeText);
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                    intent.addCategory(Intent.CATEGORY_BROWSABLE);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    shareText(safeText);
                }
            });
        }

        @JavascriptInterface
        public void openPlayStore() {
            final String pkg = getPackageName();
            runOnUiThread(() -> {
                try {
                    Intent marketIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg));
                    marketIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(marketIntent);
                } catch (Exception ignored) {
                    openExternalUrl("https://play.google.com/store/apps/details?id=" + pkg);
                }
            });
        }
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

    private class AdsBridge {
        @JavascriptInterface
        public void preloadInterstitial() {
            runOnUiThread(MainActivity.this::preloadInterstitialIfEligible);
        }

        @JavascriptInterface
        public void maybeShowInterstitial(String trigger) {
            final String safeTrigger = sanitizeText(trigger, 32);
            // Somente transições naturais autorizadas (Explore / Notícias / Como Ir / Troca de linha), nunca na abertura ou saída
            if (!"explore".equals(safeTrigger)
                && !"news".equals(safeTrigger)
                && !"route".equals(safeTrigger)
                && !"line_switch".equals(safeTrigger)) {
                return;
            }
            runOnUiThread(MainActivity.this::showInterstitialIfEligible);
        }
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
            // Pré-carregamento do intersticial é sob demanda (lazy) via AdsBridge.preloadInterstitial()
            // para evitar requisições desperdiçadas em consultas rápidas e manter o Show Rate alto (>75%).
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
        interstitialAd = null;
        interstitialLoading = false;
        if (adContainerView != null) {
            adContainerView.removeAllViews();
            adContainerView.setVisibility(View.GONE);
        }
        if (adDividerView != null) {
            adDividerView.setVisibility(View.GONE);
        }
    }

    private boolean isInInterstitialCooldown() {
        SharedPreferences prefs = getSharedPreferences(PREFS_ADS, MODE_PRIVATE);
        long lastShown = prefs.getLong(KEY_LAST_INTERSTITIAL_MS, 0L);
        if (lastShown <= 0L) return false;
        long elapsed = System.currentTimeMillis() - lastShown;
        return elapsed >= 0L && elapsed < INTERSTITIAL_COOLDOWN_MS;
    }

    private void markInterstitialShownNow() {
        interstitialShownThisSession = true;
        SharedPreferences prefs = getSharedPreferences(PREFS_ADS, MODE_PRIVATE);
        prefs.edit().putLong(KEY_LAST_INTERSTITIAL_MS, System.currentTimeMillis()).apply();
    }

    private void preloadInterstitialIfEligible() {
        if (isFinishing() || isDestroyed()) return;
        if (billingManager != null && billingManager.isAdFree()) return;
        if (interstitialShownThisSession || isInInterstitialCooldown()) return;
        if (interstitialAd != null || interstitialLoading) return;

        String adUnitId = BuildConfig.ADMOB_INTERSTITIAL_UNIT_ID;
        if (adUnitId == null || adUnitId.trim().isEmpty()) return;

        interstitialLoading = true;
        AdRequest adRequest = new AdRequest.Builder().build();
        InterstitialAd.load(this, adUnitId, adRequest, new InterstitialAdLoadCallback() {
            @Override
            public void onAdLoaded(@NonNull InterstitialAd ad) {
                interstitialLoading = false;
                if (isFinishing() || isDestroyed() || (billingManager != null && billingManager.isAdFree()) || interstitialShownThisSession) {
                    interstitialAd = null;
                    return;
                }
                interstitialAd = ad;
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError loadAdError) {
                interstitialLoading = false;
                interstitialAd = null;
            }
        });
    }

    private void showInterstitialIfEligible() {
        if (isFinishing() || isDestroyed()) return;
        if (billingManager != null && billingManager.isAdFree()) {
            interstitialAd = null;
            return;
        }
        if (interstitialShownThisSession || isInInterstitialCooldown()) {
            return;
        }
        if (interstitialAd == null) {
            // Não trava a navegação: apenas tenta pré-carregar silenciosamente para uma próxima transição
            if (mobileAdsInitialized) {
                preloadInterstitialIfEligible();
            }
            return;
        }

        final InterstitialAd adToShow = interstitialAd;
        interstitialAd = null;
        adToShow.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdShowedFullScreenContent() {
                markInterstitialShownNow();
            }

            @Override
            public void onAdDismissedFullScreenContent() {
                interstitialAd = null;
            }

            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError adError) {
                interstitialAd = null;
            }
        });
        try {
            adToShow.show(MainActivity.this);
        } catch (Exception ignored) {
            interstitialAd = null;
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
        return "https".equalsIgnoreCase(scheme)
            || "geo".equalsIgnoreCase(scheme)
            || "market".equalsIgnoreCase(scheme);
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
        interstitialAd = null;
        interstitialLoading = false;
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
        private static final String PBH_CKAN_LINES_URL =
            "https://dados.pbh.gov.br/api/3/action/datastore_search?resource_id=b89635c8-9a76-4847-b15e-81266149334d&limit=1000";

        private final AssetManager assets;
        private final Object realtimeLock = new Object();
        private Map<String, Set<String>> lineToNlMap = null;
        private long lineMapLoadedAt = 0L;
        private String cachedFeedD = null;
        private long cachedFeedDAt = 0L;
        private String cachedFeedSD = null;
        private long cachedFeedSDAt = 0L;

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

            // Proxy nativo de Tempo Real GPS da PBH (bypassa CORS do navegador no celular no Brasil)
            if ("/api/realtime".equals(path)) {
                return handlePbhRealtime(uri);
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

        private WebResourceResponse jsonResponse(String jsonBody) {
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "no-store");
            return new WebResourceResponse(
                "application/json",
                "UTF-8",
                200,
                "OK",
                headers,
                new ByteArrayInputStream(jsonBody.getBytes(StandardCharsets.UTF_8))
            );
        }

        private String httpGetText(String urlStr, int timeoutMs) throws IOException {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(timeoutMs);
                conn.setReadTimeout(timeoutMs);
                conn.setRequestProperty("User-Agent", "MeuBusaoBH/1.5 (Android)");
                conn.setRequestProperty("Accept", "application/json, text/plain, */*");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new IOException("HTTP " + code);
                }
                try (BufferedReader br = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                )) {
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = br.readLine()) != null) {
                        sb.append(line);
                    }
                    return sb.toString();
                }
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }

        private Map<String, Set<String>> getLineToNlDictionary() {
            long now = System.currentTimeMillis();
            synchronized (realtimeLock) {
                if (lineToNlMap != null && !lineToNlMap.isEmpty() && (now - lineMapLoadedAt) < 24L * 60L * 60L * 1000L) {
                    return lineToNlMap;
                }
            }
            Map<String, Set<String>> built = new HashMap<>();
            // 1. Dicionário oficial embutido offline (evita depender do CKAN PBH / erros 403)
            try (InputStream is = assets.open("nlmap_bh.json");
                 BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
                JSONObject mapObj = new JSONObject(sb.toString());
                java.util.Iterator<String> keys = mapObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    JSONArray arr = mapObj.optJSONArray(k);
                    if (arr == null || arr.length() == 0) continue;
                    String norm = k.trim().toUpperCase(Locale.ROOT).replaceAll("[^0-9A-Z]", "");
                    if (norm.isEmpty()) continue;
                    Set<String> set = built.get(norm);
                    if (set == null) {
                        set = new HashSet<>();
                        built.put(norm, set);
                    }
                    for (int i = 0; i < arr.length(); i++) {
                        String nl = arr.optString(i, "").trim().toUpperCase(Locale.ROOT);
                        if (!nl.isEmpty()) {
                            set.add(nl);
                            try {
                                set.add(String.valueOf(Integer.parseInt(nl)));
                            } catch (NumberFormatException ignored) {
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
            }
            // 2. Fallback CKAN apenas se o asset embutido estiver vazio
            if (built.isEmpty()) {
                try {
                    String raw = httpGetText(PBH_CKAN_LINES_URL, 6000);
                    JSONObject root = new JSONObject(raw);
                    JSONObject result = root.optJSONObject("result");
                    JSONArray records = result != null ? result.optJSONArray("records") : null;
                    if (records != null) {
                        for (int i = 0; i < records.length(); i++) {
                            JSONObject rec = records.optJSONObject(i);
                            if (rec == null) continue;
                            String linha = rec.optString("Linha", "").trim().toUpperCase(Locale.ROOT);
                            String nl = rec.optString("NumeroLinha", "").trim().toUpperCase(Locale.ROOT);
                            if (!linha.isEmpty() && !nl.isEmpty()) {
                                String norm = linha.replaceAll("[^0-9A-Z]", "");
                                Set<String> set = built.get(norm);
                                if (set == null) {
                                    set = new HashSet<>();
                                    built.put(norm, set);
                                }
                                set.add(nl);
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
            }
            synchronized (realtimeLock) {
                if (!built.isEmpty()) {
                    lineToNlMap = built;
                    lineMapLoadedAt = now;
                }
                return lineToNlMap != null ? lineToNlMap : built;
            }
        }

        private boolean isFreshPbhHr(String hr, long nowMs) {
            if (hr == null || hr.length() != 14) return false;
            try {
                int y = Integer.parseInt(hr.substring(0, 4));
                int mo = Integer.parseInt(hr.substring(4, 6));
                int d = Integer.parseInt(hr.substring(6, 8));
                int h = Integer.parseInt(hr.substring(8, 10));
                int mi = Integer.parseInt(hr.substring(10, 12));
                int sec = Integer.parseInt(hr.substring(12, 14));
                java.util.Calendar cal = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));
                cal.set(y, mo - 1, d, h + 3, mi, sec);
                cal.set(java.util.Calendar.MILLISECOND, 0);
                long ageMs = nowMs - cal.getTimeInMillis();
                return ageMs >= -120000L && ageMs <= 360000L;
            } catch (Exception e) {
                return false;
            }
        }

        private JSONArray parsePbhCsvToJsonArray(String csvText) {
            JSONArray out = new JSONArray();
            if (csvText == null || csvText.isEmpty()) return out;
            String[] lines = csvText.split("\\r?\\n");
            String[] headers = null;
            for (String rawLine : lines) {
                String line = rawLine.trim();
                if (line.isEmpty()) continue;
                String[] cols = line.split(";");
                if (headers == null) {
                    headers = new String[cols.length];
                    for (int j = 0; j < cols.length; j++) {
                        headers[j] = cols[j].trim().toUpperCase(Locale.ROOT);
                    }
                    continue;
                }
                if (cols.length < 7) continue;
                try {
                    JSONObject rec = new JSONObject();
                    for (int j = 0; j < headers.length && j < cols.length; j++) {
                        String k = headers[j];
                        String val = cols[j].trim();
                        if ("LT".equals(k) || "LG".equals(k) || "VL".equals(k)) {
                            val = val.replace(',', '.');
                        }
                        rec.put(k, val);
                    }
                    out.put(rec);
                } catch (Exception ignored) {
                }
            }
            return out;
        }

        private String fetchPbhRealtimeFeed(boolean isSuplementar) throws IOException {
            long now = System.currentTimeMillis();
            String staleFeed = null;
            synchronized (realtimeLock) {
                if (isSuplementar && cachedFeedSD != null) {
                    if ((now - cachedFeedSDAt) < 15000L) return cachedFeedSD;
                    if ((now - cachedFeedSDAt) < 180000L) staleFeed = cachedFeedSD;
                }
                if (!isSuplementar && cachedFeedD != null) {
                    if ((now - cachedFeedDAt) < 15000L) return cachedFeedD;
                    if ((now - cachedFeedDAt) < 180000L) staleFeed = cachedFeedD;
                }
            }
            String csvUrl = isSuplementar
                ? "https://temporeal.pbh.gov.br/?param=SC"
                : "https://temporeal.pbh.gov.br/?param=C";
            String jsonUrl = isSuplementar
                ? "https://temporeal.pbh.gov.br/?param=SD"
                : "https://temporeal.pbh.gov.br/?param=D";
            String raw = null;
            IOException lastErr = null;
            try {
                String candidate = httpGetText(csvUrl, 7000);
                if (candidate != null && candidate.indexOf('\n') > 0) {
                    raw = candidate;
                }
            } catch (IOException e) {
                lastErr = e;
            }
            if (raw == null) {
                try {
                    raw = httpGetText(jsonUrl, 10000);
                } catch (IOException e) {
                    lastErr = e;
                }
            }
            if (raw != null) {
                synchronized (realtimeLock) {
                    if (isSuplementar) {
                        cachedFeedSD = raw;
                        cachedFeedSDAt = now;
                    } else {
                        cachedFeedD = raw;
                        cachedFeedDAt = now;
                    }
                }
                return raw;
            }
            if (staleFeed != null) {
                return staleFeed;
            }
            throw lastErr != null ? lastErr : new IOException("Feed PBH indisponível");
        }

        private WebResourceResponse handlePbhRealtime(Uri uri) {
            try {
                String linhaParam = uri.getQueryParameter("linha");
                String supParam = uri.getQueryParameter("suplementar");
                String shortName = linhaParam != null ? linhaParam.trim().toUpperCase(Locale.ROOT) : "";
                boolean isSup = "1".equals(supParam);
                if (shortName.isEmpty()) {
                    return jsonResponse("{\"available\":false,\"vehicles\":[],\"reason\":\"Linha não informada.\"}");
                }

                String normShort = shortName.replaceAll("[^0-9A-Z]", "");
                String strippedShort = normShort;
                try {
                    if (normShort.matches("\\d+")) {
                        strippedShort = String.valueOf(Integer.parseInt(normShort));
                    }
                } catch (NumberFormatException ignored) {
                }

                Map<String, Set<String>> dict = getLineToNlDictionary();
                Set<String> targetNls = new HashSet<>();
                Set<String> mapped = dict.get(normShort);
                if (mapped == null) mapped = dict.get(strippedShort);
                if (mapped != null && !mapped.isEmpty()) {
                    targetNls.addAll(mapped);
                } else {
                    targetNls.add(shortName);
                    targetNls.add(normShort);
                    targetNls.add(strippedShort);
                }

                String rawFeed = fetchPbhRealtimeFeed(isSup);
                String trimmedFeed = rawFeed.trim();
                JSONArray arr = trimmedFeed.startsWith("[")
                    ? new JSONArray(trimmedFeed)
                    : parsePbhCsvToJsonArray(trimmedFeed);
                long nowMs = System.currentTimeMillis();
                Map<String, JSONObject> byVehicle = new HashMap<>();
                Set<String> globalActiveIds = new HashSet<>();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item == null) continue;

                    double lat = item.optDouble("LT", Double.NaN);
                    double lon = item.optDouble("LG", Double.NaN);
                    if (Double.isNaN(lat) || Double.isNaN(lon)) continue;
                    if (lat < -20.25 || lat > -19.55 || lon < -44.25 || lon > -43.65) continue;

                    String sv = item.optString("SV", "").trim();
                    double speed = item.optDouble("VL", 0.0);
                    if (!isSup) {
                        if (!"1".equals(sv) && !"2".equals(sv)) continue;
                    } else {
                        if (!"1".equals(sv) && !"2".equals(sv) && !(sv.isEmpty() && speed >= 5.0)) continue;
                    }

                    String hr = item.optString("HR", "").trim();
                    if (!isFreshPbhHr(hr, nowMs)) continue;

                    String id = item.optString("NV", "").trim();
                    String key = !id.isEmpty() ? id : String.format(Locale.US, "%.5f,%.5f", lat, lon);
                    globalActiveIds.add(key);

                    String nlRaw = item.optString("NL", "").trim().toUpperCase(Locale.ROOT);
                    String nlStripped = nlRaw;
                    try {
                        if (nlRaw.matches("\\d+")) {
                            nlStripped = String.valueOf(Integer.parseInt(nlRaw));
                        }
                    } catch (NumberFormatException ignored) {
                    }
                    if (!targetNls.contains(nlRaw) && !targetNls.contains(nlStripped)) continue;

                    JSONObject prev = byVehicle.get(key);
                    if (prev == null || hr.compareTo(prev.optString("hr", "")) >= 0) {
                        JSONObject v = new JSONObject();
                        v.put("id", id);
                        v.put("lat", lat);
                        v.put("lon", lon);
                        v.put("speed", speed);
                        v.put("direction", sv);
                        v.put("hr", hr);
                        byVehicle.put(key, v);
                    }
                }
                JSONArray vehicles = new JSONArray();
                for (JSONObject v : byVehicle.values()) {
                    vehicles.put(v);
                }

                int globalFreshActive = globalActiveIds.size();
                java.util.Calendar bhCal = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));
                bhCal.setTimeInMillis(nowMs - 3L * 3600L * 1000L);
                int bhHour = bhCal.get(java.util.Calendar.HOUR_OF_DAY);
                boolean degraded = !isSup && vehicles.length() == 0 && bhHour >= 6 && bhHour <= 22 && globalFreshActive < 25;

                JSONObject out = new JSONObject();
                out.put("available", true);
                out.put("source", "PBH / SUMOB Tempo Real");
                out.put("fleet_active", globalFreshActive);
                out.put("degraded", degraded);
                if (degraded) {
                    out.put("notice", "Central de GPS da PBH com instabilidade momentânea (poucos ônibus transmitindo sinal agora).");
                }
                out.put("vehicles", vehicles);
                return jsonResponse(out.toString());
            } catch (Exception e) {
                try {
                    JSONObject err = new JSONObject();
                    err.put("available", false);
                    err.put("source", "PBH / SUMOB Tempo Real");
                    err.put("vehicles", new JSONArray());
                    err.put("reason", "Sinal GPS da PBH temporariamente indisponível nesta conexão.");
                    return jsonResponse(err.toString());
                } catch (Exception ignored) {
                    return jsonResponse("{\"available\":false,\"vehicles\":[]}");
                }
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
