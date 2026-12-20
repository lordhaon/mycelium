package com.mycelium.game;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.content.pm.PackageInstaller;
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
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Iterator;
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
    static final String INSTALLED = "com.mycelium.game.INSTALL_STATUS";
    WebView web;
    // a newer APK on GitHub's latest release: its version and download link; state is "", "downloading" or "failed"
    volatile String newApp = "", newAppUrl = "", newAppSha = "", appState = "";
    volatile int lastSession = -1;
    static final int PICK_FILE = 41, WRITE_FILE = 42;
    ValueCallback<Uri[]> fileCb;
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
        checkForApp();
    }

    // what the game page can ask the app: its version, whether a newer APK is out, and to install it
    class Bridge {
        @JavascriptInterface public String appVersion() { return appVersionName(); }
        @JavascriptInterface public String newApp() { return newApp; }
        @JavascriptInterface public String appState() { return appState; }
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
        @JavascriptInterface public void updateApp() { if (!newApp.isEmpty() && !"downloading".equals(appState)) installApp(); }
    }

    String appVersionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
    }

    // 0.1.10 is newer than 0.1.9: compare the numbers one by one
    static boolean newer(String a, String b) {
        String[] x = a.replaceAll("[^0-9.]", "").split("\\."), y = b.replaceAll("[^0-9.]", "").split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length && !x[i].isEmpty() ? Integer.parseInt(x[i]) : 0, q = i < y.length && !y[i].isEmpty() ? Integer.parseInt(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    // look at the newest GitHub release; if it has an APK newer than this app, tell the game
    void checkForApp() {
        new Thread(() -> {
            try {
                JSONObject rel = new JSONObject(new String(get("https://api.github.com/repos/" + REPO + "/releases/latest", "application/vnd.github+json"), "UTF-8"));
                String tag = rel.getString("tag_name"), mine = appVersionName();
                if (!newer(tag, mine)) { Log.i(TAG, "app up to date: " + mine + ", latest release " + tag); return; }
                JSONArray assets = rel.getJSONArray("assets");
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.getJSONObject(i);
                    String url = a.getString("browser_download_url");
                    if (!a.getString("name").endsWith(".apk") || !url.startsWith("https://github.com/" + REPO + "/releases/download/")) continue;
                    String dg = a.optString("digest", "");
                    newAppSha = dg.startsWith("sha256:") ? dg.substring(7) : "";
                    newAppUrl = url;
                    newApp = tag.replaceFirst("^v", "");
                    Log.i(TAG, "new app " + newApp + " (this is " + mine + ")");
                    return;
                }
            } catch (Exception e) { Log.w(TAG, "release check failed: " + e); }
        }).start();
    }

    // download the APK, check it, and hand it to Android's installer, which asks the player to confirm
    void installApp() {
        appState = "downloading";
        new Thread(() -> {
            try {
                byte[] apk = get(newAppUrl);
                if (!newAppSha.isEmpty() && !newAppSha.equals(sha256(apk))) throw new IOException("APK hash mismatch");
                PackageInstaller pi = getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                sp.setAppPackageName(getPackageName());
                // a session left over from an install the player backed out of is dropped first
                if (lastSession >= 0) { try { pi.abandonSession(lastSession); } catch (Exception e) { } }
                int id = pi.createSession(sp);
                lastSession = id;
                try (PackageInstaller.Session ses = pi.openSession(id)) {
                    try (OutputStream o = ses.openWrite("mycelium.apk", 0, apk.length)) { o.write(apk); ses.fsync(o); }
                    Intent back = new Intent(this, MainActivity.class).setAction(INSTALLED).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    PendingIntent pend = PendingIntent.getActivity(this, id, back, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
                    ses.commit(pend.getIntentSender());
                }
                Log.i(TAG, "app " + newApp + " handed to the installer");
                // Android's screens take it from here; if the player backs out, the button works again
                appState = "";
            } catch (Exception e) {
                Log.w(TAG, "app update failed: " + e);
                appState = "failed";
            }
        }).start();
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

    // the installer reports back here: when it needs the player's OK, show its screen
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (!INSTALLED.equals(i.getAction())) return;
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(confirm); }
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            Log.w(TAG, "install status " + st + ": " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            appState = "failed";
            Toast.makeText(this, "The app update didn't install", Toast.LENGTH_LONG).show();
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
            int app = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            android.content.SharedPreferences p = getSharedPreferences("app", MODE_PRIVATE);
            if (p.getInt("apk", -1) != app) { deleteTree(live()); deleteTree(next()); p.edit().putInt("apk", app).apply(); }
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
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }
}
