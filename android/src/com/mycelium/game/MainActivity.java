package com.mycelium.game;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import android.content.SharedPreferences;
import android.os.CancellationSignal;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Iterator;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

// The game in a fullscreen WebView. Its files are served at a fixed https origin, so ES modules and fetch() work and
// localStorage saves stay put. They come from the newest downloaded copy in the app's files, or else from the APK.
// On each launch the app checks GitHub for a newer game-manifest.json, downloads the changed files into www-next,
// checks every hash, and switches to them the next time the game starts.
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String REPO = "lordhaon/mycelium";
    static final String TAG = "Mycelium";
    WebView web;
    // installs newer APKs from GitHub releases in the GitHub build; does nothing in the Play build, where Play updates the app
    final AppUpdater updater = new AppUpdater(this);
    static final int PICK_FILE = 41, WRITE_FILE = 42;
    ValueCallback<Uri[]> fileCb;
    // optional rewarded ads (the unit comes from build.gradle: Google's test unit unless a real one is set) and the one-time supporter pack,
    // which gives every ad bonus without the ad
    static final String AD_UNIT = BuildConfig.ADMOB_REWARDED_UNIT;
    static final String PACK = "supporter_pack";
    volatile RewardedAd rewarded;
    volatile boolean adLoading, supporter;
    volatile String packPrice = "";
    final AtomicBoolean adsStarted = new AtomicBoolean();
    ConsentInformation consent;
    BillingClient billing;
    volatile ProductDetails packDetails;
    String pendingSave;

    File live() { return new File(getFilesDir(), "www"); }
    File next() { return new File(getFilesDir(), "www-next"); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        freshInstall();
        boolean updated = applyPending();
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) w.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(13, 21, 17));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (!HOST.equals(r.getUrl().getHost())) return null;
                String path = r.getUrl().getPath();
                if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
                try {
                    return new WebResourceResponse(mime(path), "utf-8", open(path.substring(1)));
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                }
            }
        });
        // lets the game's "load from file" open Android's file picker
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try { startActivityForResult(params.createIntent(), PICK_FILE); }
                catch (Exception e) { fileCb = null; return false; }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "MyceliumApp");
        setContentView(web);
        hideBars();
        if (b != null) web.restoreState(b); else web.loadUrl("https://" + HOST + "/index.html");
        if (updated) Toast.makeText(this, "Mycelium updated to version " + version(), Toast.LENGTH_SHORT).show();
        checkForUpdate();
        updater.check();
        startAds();
        startBilling();
    }

    void js(String code) { runOnUiThread(() -> web.evaluateJavascript(code, null)); }

    // ---- ads: ask for consent where the law needs it, then keep one rewarded ad loaded ----
    void startAds() {
        consent = UserMessagingPlatform.getConsentInformation(this);
        consent.requestConsentInfoUpdate(this, new ConsentRequestParameters.Builder().build(),
            () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(this, err -> {
                if (err != null) Log.w(TAG, "consent form: " + err.getMessage());
                if (consent.canRequestAds()) initAds();
            }),
            // the consent service can't be reached, or isn't set up for this AdMob app yet (as with Google's test ID):
            // ads still load, and Google limits them where consent is needed
            err -> { Log.w(TAG, "consent: " + err.getMessage()); initAds(); });
        if (consent.canRequestAds()) initAds();
    }
    void initAds() {
        if (!adsStarted.compareAndSet(false, true)) return;
        new Thread(() -> MobileAds.initialize(this, st -> runOnUiThread(this::loadAd))).start();
    }
    void loadAd() {
        if (rewarded != null || adLoading || supporter) return;
        adLoading = true;
        RewardedAd.load(this, AD_UNIT, new AdRequest.Builder().build(), new RewardedAdLoadCallback() {
            @Override public void onAdLoaded(RewardedAd ad) { rewarded = ad; adLoading = false; Log.i(TAG, "ad ready"); }
            @Override public void onAdFailedToLoad(LoadAdError e) { adLoading = false; Log.w(TAG, "ad failed to load: " + e.getMessage()); web.postDelayed(MainActivity.this::loadAd, 60000); }
        });
    }
    // the game hears back once the ad closes: rewarded only if it was watched to the end
    void showAd(String kind) {
        RewardedAd ad = rewarded;
        if (ad == null) { loadAd(); js("window.myceliumAdDone && window.myceliumAdDone('" + kind + "', false)"); return; }
        rewarded = null;
        final boolean[] earned = { false };
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() { hideBars(); js("window.myceliumAdDone && window.myceliumAdDone('" + kind + "', " + earned[0] + ")"); loadAd(); }
            @Override public void onAdFailedToShowFullScreenContent(AdError e) { Log.w(TAG, "ad failed to show: " + e.getMessage()); js("window.myceliumAdDone && window.myceliumAdDone('" + kind + "', false)"); loadAd(); }
        });
        ad.show(this, reward -> earned[0] = true);
    }

    // ---- the supporter pack: a one-time Google Play purchase, remembered by Google ----
    void startBilling() {
        billing = BillingClient.newBuilder(this)
            .setListener((res, purchases) -> {
                if (res.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) for (Purchase pu : purchases) owned(pu);
                else if (res.getResponseCode() != BillingClient.BillingResponseCode.USER_CANCELED) Log.w(TAG, "purchase: " + res.getDebugMessage());
            })
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .build();
        billing.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) { Log.w(TAG, "billing unavailable: " + r.getDebugMessage()); return; }
                billing.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
                    (r2, list) -> { for (Purchase pu : list) owned(pu); });
                QueryProductDetailsParams q = QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(
                    QueryProductDetailsParams.Product.newBuilder().setProductId(PACK).setProductType(BillingClient.ProductType.INAPP).build())).build();
                billing.queryProductDetailsAsync(q, (r3, res) -> {
                    List<ProductDetails> list = res.getProductDetailsList();
                    if (list != null && !list.isEmpty() && list.get(0).getOneTimePurchaseOfferDetails() != null) {
                        packDetails = list.get(0); packPrice = packDetails.getOneTimePurchaseOfferDetails().getFormattedPrice();
                        Log.i(TAG, "supporter pack " + packPrice);
                    } else Log.i(TAG, "supporter pack not set up in Play Console yet");
                });
            }
            @Override public void onBillingServiceDisconnected() { }
        });
    }
    void owned(Purchase pu) {
        if (!pu.getProducts().contains(PACK) || pu.getPurchaseState() != Purchase.PurchaseState.PURCHASED) return;
        if (!pu.isAcknowledged()) billing.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(pu.getPurchaseToken()).build(), r -> { });
        if (!supporter) { supporter = true; Log.i(TAG, "supporter"); js("window.myceliumSupporter && window.myceliumSupporter()"); }
    }
    void buyPack() {
        runOnUiThread(() -> {
            if (billing == null || packDetails == null) { js("window.myceliumAdDone && window.myceliumAdDone('pack', false)"); return; }
            billing.launchBillingFlow(this, BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(
                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(packDetails).build())).build());
        });
    }

    // ---- the Midnight Bitworks account: Google sign-in, then midnightbitworks.com's API with the app token ----
    // The token stays here (app-private storage); the game page only gets back each call's status and body.
    final ExecutorService net = Executors.newSingleThreadExecutor();
    SharedPreferences prefs() { return getSharedPreferences("mb_account", MODE_PRIVATE); }
    void accountEvent(boolean ok, String error) {
        js("window.mbAccountEvent && window.mbAccountEvent({ok:" + ok + ",error:" + JSONObject.quote(error == null ? "" : error) + "})");
    }

    void signIn() {
        GetSignInWithGoogleOption opt = new GetSignInWithGoogleOption.Builder(BuildConfig.MB_CLIENT_ID).build();
        GetCredentialRequest req = new GetCredentialRequest.Builder().addCredentialOption(opt).build();
        CredentialManager.create(this).getCredentialAsync(this, req, new CancellationSignal(), net,
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override public void onResult(GetCredentialResponse r) {
                    Credential c = r.getCredential();
                    if (!(c instanceof CustomCredential) || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) { accountEvent(false, "Google sign-in gave an unexpected answer."); return; }
                    try {
                        String idToken = GoogleIdTokenCredential.createFrom(c.getData()).getIdToken();
                        JSONObject body = new JSONObject().put("credential", idToken).put("client", "app");
                        String[] res = http("POST", "/api/auth/google", body.toString(), null);
                        if (!res[0].equals("200")) { accountEvent(false, "The account server said no (" + res[0] + ")."); return; }
                        JSONObject jo = new JSONObject(res[1]), acc = jo.getJSONObject("account");
                        prefs().edit().putString("token", jo.getString("token")).putString("id", acc.optString("id"))
                            .putString("name", acc.optString("name")).putString("email", acc.optString("email")).apply();
                        accountEvent(true, null);
                    } catch (Exception e) { Log.w(TAG, "sign-in", e); accountEvent(false, "Sign-in failed: " + e.getMessage()); }
                }
                @Override public void onError(GetCredentialException e) {
                    Log.w(TAG, "sign-in: " + e.getType() + " " + e.getMessage());
                    accountEvent(false, e instanceof GetCredentialCancellationException ? "Sign-in cancelled." : "Google sign-in failed: " + e.getMessage());
                }
            });
    }

    // one call to midnightbitworks.com; returns {status, body}; status "0" when the network failed
    String[] http(String method, String path, String body, String token) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(BuildConfig.MB_API + path).openConnection();
            c.setRequestMethod(method);
            c.setConnectTimeout(15000); c.setReadTimeout(30000);
            c.setRequestProperty("Accept", "application/json");
            if (token != null) c.setRequestProperty("Authorization", "Bearer " + token);
            else c.setRequestProperty("X-MB", "1");
            if (body != null && !body.isEmpty()) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
            }
            int st = c.getResponseCode();
            InputStream in = st >= 400 ? c.getErrorStream() : c.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            if (in != null) { byte[] buf = new byte[16384]; int n; while ((n = in.read(buf)) > 0) bo.write(buf, 0, n); in.close(); }
            return new String[] { String.valueOf(st), bo.toString("UTF-8") };
        } catch (Exception e) {
            Log.w(TAG, "account http " + path + ": " + e.getMessage());
            return new String[] { "0", "" };
        } finally { if (c != null) c.disconnect(); }
    }

    // what the game page can ask the app: its version, whether a newer APK is out, and to install it
    class Bridge {
        @JavascriptInterface public String appVersion() { return appVersionName(); }
        @JavascriptInterface public String newApp() { return updater.newApp(); }
        @JavascriptInterface public String appState() { return updater.state(); }
        @JavascriptInterface public void copyText(String t) {
            runOnUiThread(() -> ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Mycelium save", t)));
        }
        @JavascriptInterface public String pasteText() {
            try {
                ClipData c = ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).getPrimaryClip();
                CharSequence t = c != null && c.getItemCount() > 0 ? c.getItemAt(0).coerceToText(MainActivity.this) : null;
                return t == null ? "" : t.toString();
            } catch (Exception e) { return ""; }
        }
        // Android's "save as" screen, then the save code is written where the player chose
        @JavascriptInterface public void saveFile(String name, String text) {
            runOnUiThread(() -> {
                pendingSave = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/plain").putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, WRITE_FILE); } catch (Exception e) { pendingSave = null; saved(false); }
            });
        }
        @JavascriptInterface public boolean adReady() { return rewarded != null; }
        @JavascriptInterface public void showAd(String kind) { if (kind.matches("[a-z]{1,12}")) runOnUiThread(() -> MainActivity.this.showAd(kind)); }
        @JavascriptInterface public boolean supporter() { return supporter; }
        @JavascriptInterface public String packPrice() { return packPrice; }
        @JavascriptInterface public void buyPack() { MainActivity.this.buyPack(); }
        @JavascriptInterface public boolean privacyOptions() { return consent != null && consent.getPrivacyOptionsRequirementStatus() == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED; }
        @JavascriptInterface public void showPrivacy() { runOnUiThread(() -> UserMessagingPlatform.showPrivacyOptionsForm(MainActivity.this, err -> { })); }
        @JavascriptInterface public void updateApp() { updater.install(); }

        // the Midnight Bitworks account
        @JavascriptInterface public String account() {
            SharedPreferences p = prefs();
            if (p.getString("token", null) == null) return "{\"signedIn\":false}";
            try { return new JSONObject().put("signedIn", true).put("id", p.getString("id", "")).put("name", p.getString("name", "")).put("email", p.getString("email", "")).toString(); }
            catch (Exception e) { return "{\"signedIn\":false}"; }
        }
        @JavascriptInterface public void signIn() { runOnUiThread(MainActivity.this::signIn); }
        @JavascriptInterface public void signOut() {
            final String tok = prefs().getString("token", null);
            prefs().edit().clear().apply();
            if (tok != null) net.execute(() -> http("POST", "/api/auth/logout", "", tok));
            accountEvent(false, null);
        }
        // the game's calls to the account API: only /api/ paths on midnightbitworks.com, always with this app's token
        @JavascriptInterface public void accountApi(final int id, final String method, final String path, final String body) {
            net.execute(() -> {
                String[] res;
                String tok = prefs().getString("token", null);
                boolean okMethod = method.equals("GET") || method.equals("PUT") || method.equals("DELETE");
                if (tok == null) res = new String[] { "401", "{\"error\":\"Not signed in\"}" };
                else if (!okMethod || !path.matches("/api/[a-z0-9/-]+")) res = new String[] { "400", "{\"error\":\"Bad call\"}" };
                else {
                    res = http(method, path, body, tok);
                    if (res[0].equals("401")) prefs().edit().clear().apply();   // the token expired or the account was deleted
                }
                js("window.mbApiDone && window.mbApiDone(" + id + ", " + res[0] + ", " + JSONObject.quote(res[1]) + ")");
            });
        }
    }

    String appVersionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
    }

    void saved(boolean ok) { web.evaluateJavascript("window.myceliumSaved && window.myceliumSaved(" + ok + ")", null); }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == PICK_FILE && fileCb != null) { fileCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data)); fileCb = null; }
        if (req == WRITE_FILE && pendingSave != null) {
            String t = pendingSave; pendingSave = null;
            if (res != RESULT_OK || data == null || data.getData() == null) return;
            try (OutputStream o = getContentResolver().openOutputStream(data.getData(), "wt")) { o.write(t.getBytes("UTF-8")); saved(true); }
            catch (Exception e) { Log.w(TAG, "save file failed: " + e); saved(false); }
        }
    }


    // a game file: the downloaded copy if there is one, else the one built into the APK
    InputStream open(String path) throws IOException {
        if (path.contains("..")) throw new IOException("bad path");
        File f = new File(live(), path);
        if (new File(live(), "game-manifest.json").isFile() && f.isFile()) return new FileInputStream(f);
        return getAssets().open("www/" + path);
    }

    String version() {
        try { return new JSONObject(new String(readAll(open("game-manifest.json")), "UTF-8")).getString("version"); }
        catch (Exception e) { return "?"; }
    }

    // a newly installed APK carries its own game files, so drop any copy downloaded for an older APK
    void freshInstall() {
        try {
            // every install (even the same version again) starts from the game files built into it
            long app = getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
            android.content.SharedPreferences p = getSharedPreferences("app", MODE_PRIVATE);
            if (p.getLong("installed", -1) != app) { deleteTree(live()); deleteTree(next()); p.edit().putLong("installed", app).apply(); }
        } catch (Exception e) { Log.w(TAG, "install check failed: " + e); }
    }

    // a finished download becomes the live copy; a half-finished one is thrown away
    boolean applyPending() {
        File n = next(), ready = new File(n, ".ready"), l = live(), old = new File(getFilesDir(), "www-old");
        if (!ready.isFile()) { deleteTree(n); return false; }
        deleteTree(old);
        if (l.exists() && !l.renameTo(old)) return false;
        if (!n.renameTo(l)) { old.renameTo(l); return false; }
        new File(l, ".ready").delete();
        deleteTree(old);
        return true;
    }

    void checkForUpdate() {
        // debug builds run the game files they were built with, so a test build isn't swapped for what's on GitHub
        if (!BuildConfig.GAME_UPDATES) { Log.i(TAG, "game-file updates are off in this build"); return; }
        new Thread(() -> {
            try {
                // pin everything to the newest commit, so the manifest and files always match and nothing is stale
                String raw = "https://raw.githubusercontent.com/" + REPO + "/main/";
                try {
                    String sha = new String(get("https://api.github.com/repos/" + REPO + "/commits/main", "application/vnd.github.sha"), "UTF-8").trim();
                    if (sha.matches("[0-9a-f]{40}")) raw = "https://raw.githubusercontent.com/" + REPO + "/" + sha + "/";
                } catch (IOException e) { Log.w(TAG, "commit lookup failed, using main: " + e); }
                byte[] text = get(raw + "game-manifest.json");
                JSONObject remote = new JSONObject(new String(text, "UTF-8"));
                JSONObject local = new JSONObject(new String(readAll(open("game-manifest.json")), "UTF-8"));
                if (remote.getString("version").equals(local.getString("version"))) { Log.i(TAG, "up to date: " + local.getString("version")); return; }
                int app = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                if (remote.optInt("minApp", 1) > app) { Log.i(TAG, "update needs a newer app"); return; }
                File n = next();
                deleteTree(n);
                JSONObject rf = remote.getJSONObject("files"), lf = local.getJSONObject("files");
                int got = 0;
                for (Iterator<String> it = rf.keys(); it.hasNext(); ) {
                    String p = it.next();
                    if (p.contains("..")) throw new IOException("bad path " + p);
                    String sha = rf.getJSONObject(p).getString("sha");
                    byte[] data = null;
                    if (lf.has(p) && sha.equals(lf.getJSONObject(p).optString("sha"))) {
                        try { data = readAll(open(p)); } catch (IOException e) { data = null; }
                    }
                    if (data == null || !sha.equals(sha256(data))) { data = get(raw + p.replace(" ", "%20")); got++; }
                    if (!sha.equals(sha256(data))) throw new IOException("hash mismatch for " + p);
                    write(new File(n, p), data);
                }
                write(new File(n, "game-manifest.json"), text);
                write(new File(n, ".ready"), new byte[0]);
                final int count = got;
                Log.i(TAG, "downloaded version " + remote.getString("version") + ", " + count + " files changed");
                runOnUiThread(this::applyNow);
            } catch (Exception e) {
                Log.w(TAG, "update check failed: " + e);
                deleteTree(next());
            }
        }).start();
    }

    // switch to a finished download straight away: the game saves first, then the page reloads on the new files.
    // A game too old to save on request keeps playing, and the update starts on the next launch instead.
    void applyNow() {
        web.evaluateJavascript("(window.myceliumSave ? window.myceliumSave() : false)", r -> {
            if ("true".equals(r) && applyPending()) {
                web.reload();
                Toast.makeText(this, "Mycelium updated to version " + version(), Toast.LENGTH_SHORT).show();
            } else {
                Toast.makeText(this, "Mycelium update ready. It starts next time you open the game.", Toast.LENGTH_LONG).show();
            }
        });
    }

    static byte[] get(String url) throws IOException { return get(url, null); }
    static byte[] get(String url, String accept) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        if (accept != null) c.setRequestProperty("Accept", accept);
        c.setRequestProperty("User-Agent", "Mycelium-app");
        c.setConnectTimeout(8000); c.setReadTimeout(15000); c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException(url + " -> " + c.getResponseCode());
            return readAll(c.getInputStream());
        } finally { c.disconnect(); }
    }

    static byte[] readAll(InputStream in) throws IOException {
        try (InputStream i = in) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int k; (k = i.read(buf)) > 0; ) o.write(buf, 0, k);
            return o.toByteArray();
        }
    }

    static void write(File f, byte[] data) throws IOException {
        f.getParentFile().mkdirs();
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(data); }
    }

    static String sha256(byte[] data) {
        try {
            StringBuilder sb = new StringBuilder();
            for (byte x : MessageDigest.getInstance("SHA-256").digest(data)) sb.append(String.format("%02x", x));
            return sb.toString();
        } catch (Exception e) { return ""; }
    }

    static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }

    static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    void hideBars() {
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override public void onWindowFocusChanged(boolean f) { super.onWindowFocusChanged(f); if (f) hideBars(); }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); updater.onNewIntent(i); }

    @Override protected void onDestroy() { if (billing != null) billing.endConnection(); super.onDestroy(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }
}
