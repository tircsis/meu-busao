package br.com.meubusao.bh;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import java.util.Collections;
import java.util.List;

/**
 * Gerencia a compra única "remove_ads" (Versão Sem Banner) via Google Play Billing v7.
 */
public class BillingManager implements PurchasesUpdatedListener {

    public static final String PRODUCT_REMOVE_ADS = "remove_ads";

    private static final String PREFS_NAME = "meubusao_billing_prefs";
    private static final String KEY_AD_FREE = "ad_free_remove_ads_v1";

    public interface Listener {
        void onBillingStateChanged(boolean adFree, @NonNull String formattedPrice, @Nullable String statusMessage);
    }

    private final Context appContext;
    private final SharedPreferences prefs;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private BillingClient billingClient;
    private volatile boolean adFree;
    private volatile String formattedPrice = "";
    private volatile ProductDetails removeAdsProductDetails;
    private volatile boolean isConnecting = false;
    private Runnable pendingActionAfterConnect = null;

    public BillingManager(@NonNull Context context, @NonNull Listener listener) {
        this.appContext = context.getApplicationContext();
        this.prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.listener = listener;
        this.adFree = prefs.getBoolean(KEY_AD_FREE, false);

        this.billingClient = BillingClient.newBuilder(appContext)
            .setListener(this)
            .enablePendingPurchases(
                PendingPurchasesParams.newBuilder()
                    .enableOneTimeProducts()
                    .build()
            )
            .enableAutoServiceReconnection()
            .build();
    }

    public boolean isAdFree() {
        return adFree;
    }

    @NonNull
    public String getFormattedPrice() {
        return formattedPrice != null ? formattedPrice : "";
    }

    public void startConnection() {
        if (billingClient == null) return;
        if (billingClient.isReady()) {
            queryProductDetails(null);
            queryPurchases(false);
            return;
        }
        if (isConnecting) return;
        isConnecting = true;

        billingClient.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult billingResult) {
                isConnecting = false;
                if (billingResult.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    queryProductDetails(() -> {
                        Runnable action = pendingActionAfterConnect;
                        pendingActionAfterConnect = null;
                        if (action != null) {
                            mainHandler.post(action);
                        }
                    });
                    queryPurchases(false);
                } else {
                    Runnable action = pendingActionAfterConnect;
                    pendingActionAfterConnect = null;
                    if (action != null) {
                        notifyListener("Google Play Billing indisponível no momento. Verifique sua conta Google Play.");
                    }
                }
            }

            @Override
            public void onBillingServiceDisconnected() {
                isConnecting = false;
            }
        });
    }

    private void queryProductDetails(@Nullable Runnable onDone) {
        if (billingClient == null || !billingClient.isReady()) {
            if (onDone != null) onDone.run();
            return;
        }

        QueryProductDetailsParams.Product product = QueryProductDetailsParams.Product.newBuilder()
            .setProductId(PRODUCT_REMOVE_ADS)
            .setProductType(BillingClient.ProductType.INAPP)
            .build();

        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
            .setProductList(Collections.singletonList(product))
            .build();

        billingClient.queryProductDetailsAsync(params, (billingResult, queryProductDetailsResult) -> {
            List<ProductDetails> productDetailsList =
                queryProductDetailsResult != null ? queryProductDetailsResult.getProductDetailsList() : null;
            if (billingResult.getResponseCode() == BillingClient.BillingResponseCode.OK
                && productDetailsList != null
                && !productDetailsList.isEmpty()) {
                ProductDetails pd = productDetailsList.get(0);
                removeAdsProductDetails = pd;
                ProductDetails.OneTimePurchaseOfferDetails offer = pd.getOneTimePurchaseOfferDetails();
                if (offer != null && offer.getFormattedPrice() != null) {
                    formattedPrice = offer.getFormattedPrice();
                }
                notifyListener(null);
            }
            if (onDone != null) {
                onDone.run();
            }
        });
    }

    public void queryPurchases(boolean userInitiated) {
        if (billingClient == null || !billingClient.isReady()) {
            if (userInitiated) {
                pendingActionAfterConnect = () -> queryPurchases(true);
                startConnection();
            }
            return;
        }

        QueryPurchasesParams params = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP)
            .build();

        billingClient.queryPurchasesAsync(params, (billingResult, purchasesList) -> {
            if (billingResult.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                if (userInitiated) {
                    notifyListener("Não foi possível consultar a Google Play agora. Tente novamente.");
                }
                return;
            }

            boolean foundPurchased = false;
            boolean foundPending = false;
            if (purchasesList != null) {
                for (Purchase purchase : purchasesList) {
                    if (purchase.getProducts().contains(PRODUCT_REMOVE_ADS)) {
                        if (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                            foundPurchased = true;
                            acknowledgeIfNeeded(purchase);
                        } else if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                            foundPending = true;
                        }
                    }
                }
            }

            setAdFreePersisted(foundPurchased);
            if (foundPurchased) {
                notifyListener(userInitiated ? "Compra restaurada! Versão sem anúncios ativada." : null);
            } else if (foundPending) {
                notifyListener(userInitiated ? "Pagamento pendente na Google Play. Os anúncios somem assim que confirmar." : null);
            } else if (userInitiated) {
                notifyListener("Nenhuma compra ativa encontrada nesta conta Google Play.");
            } else {
                notifyListener(null);
            }
        });
    }

    public void launchPurchaseFlow(@NonNull Activity activity) {
        if (adFree) {
            notifyListener("Você já possui a versão sem anúncios ativa!");
            return;
        }
        if (billingClient == null || !billingClient.isReady()) {
            pendingActionAfterConnect = () -> launchPurchaseFlow(activity);
            notifyListener("Conectando à Google Play...");
            startConnection();
            return;
        }
        if (removeAdsProductDetails == null) {
            notifyListener("Consultando preço na Google Play...");
            queryProductDetails(() -> mainHandler.post(() -> {
                if (removeAdsProductDetails == null) {
                    notifyListener("Produto 'remove_ads' ainda não ativado na Google Play Store.");
                } else {
                    launchFlowInternal(activity, removeAdsProductDetails);
                }
            }));
            return;
        }
        launchFlowInternal(activity, removeAdsProductDetails);
    }

    private void launchFlowInternal(@NonNull Activity activity, @NonNull ProductDetails pd) {
        if (activity.isFinishing() || activity.isDestroyed()) return;

        BillingFlowParams.ProductDetailsParams pdParams = BillingFlowParams.ProductDetailsParams.newBuilder()
            .setProductDetails(pd)
            .build();

        BillingFlowParams flowParams = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(Collections.singletonList(pdParams))
            .build();

        BillingResult result = billingClient.launchBillingFlow(activity, flowParams);
        if (result.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            setAdFreePersisted(true);
            queryPurchases(true);
        } else if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
            notifyListener("Não foi possível abrir a tela de compra da Google Play.");
        }
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult billingResult, @Nullable List<Purchase> purchases) {
        int code = billingResult.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase purchase : purchases) {
                if (!purchase.getProducts().contains(PRODUCT_REMOVE_ADS)) continue;
                if (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                    setAdFreePersisted(true);
                    acknowledgeIfNeeded(purchase);
                    notifyListener("Compra concluída! Anúncios removidos permanentemente.");
                } else if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                    notifyListener("Pagamento pendente na Google Play. Os anúncios serão removidos assim que confirmado.");
                }
            }
        } else if (code == BillingClient.BillingResponseCode.USER_CANCELED) {
            notifyListener("Compra cancelada.");
        } else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            setAdFreePersisted(true);
            queryPurchases(true);
        } else {
            notifyListener("Erro ao processar pagamento na Google Play (código " + code + ").");
        }
    }

    private void acknowledgeIfNeeded(@NonNull Purchase purchase) {
        if (purchase.isAcknowledged() || billingClient == null || !billingClient.isReady()) {
            return;
        }
        AcknowledgePurchaseParams params = AcknowledgePurchaseParams.newBuilder()
            .setPurchaseToken(purchase.getPurchaseToken())
            .build();
        billingClient.acknowledgePurchase(params, billingResult -> {
            // Confirmado junto à Google Play para evitar estorno automático após 3 dias
        });
    }

    private void setAdFreePersisted(boolean value) {
        this.adFree = value;
        prefs.edit().putBoolean(KEY_AD_FREE, value).apply();
    }

    private void notifyListener(@Nullable String message) {
        final boolean currentAdFree = this.adFree;
        final String currentPrice = getFormattedPrice();
        mainHandler.post(() -> listener.onBillingStateChanged(currentAdFree, currentPrice, message));
    }

    public void destroy() {
        pendingActionAfterConnect = null;
        if (billingClient != null) {
            billingClient.endConnection();
            billingClient = null;
        }
    }
}
