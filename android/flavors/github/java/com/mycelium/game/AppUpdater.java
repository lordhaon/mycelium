package com.mycelium.game;

import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.util.Log;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

// GitHub (sideload) build only: looks at the newest GitHub release and, when the player taps Update in the game,
// downloads the APK, checks its hash and hands it to Android's installer. The Play build has a do-nothing copy of this
// class instead, and no REQUEST_INSTALL_PACKAGES permission, because Play updates its own apps.
class AppUpdater {
    static final String INSTALLED = "com.mycelium.game.INSTALL_STATUS";
    static final String TAG = MainActivity.TAG, REPO = MainActivity.REPO;
    final MainActivity a;
    // a newer APK on GitHub's latest release: its version and download link; state is "", "downloading" or "failed"
    volatile String newApp = "", newAppUrl = "", newAppSha = "", appState = "";
    volatile int lastSession = -1;

    AppUpdater(MainActivity a) { this.a = a; }

    String newApp() { return newApp; }
    String state() { return appState; }

    // 0.1.10 is newer than 0.1.9: compare the numbers one by one
    static boolean newer(String x0, String y0) {
        String[] x = x0.replaceAll("[^0-9.]", "").split("[.]"), y = y0.replaceAll("[^0-9.]", "").split("[.]");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length && !x[i].isEmpty() ? Integer.parseInt(x[i]) : 0, q = i < y.length && !y[i].isEmpty() ? Integer.parseInt(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    // look at the newest GitHub release; if it has an APK newer than this app, tell the game
    void check() {
        new Thread(() -> {
            try {
                JSONObject rel = new JSONObject(new String(MainActivity.get("https://api.github.com/repos/" + REPO + "/releases/latest", "application/vnd.github+json"), "UTF-8"));
                String tag = rel.getString("tag_name"), mine = a.appVersionName();
                if (!newer(tag, mine)) { Log.i(TAG, "app up to date: " + mine + ", latest release " + tag); return; }
                JSONArray assets = rel.getJSONArray("assets");
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject as = assets.getJSONObject(i);
                    String url = as.getString("browser_download_url");
                    if (!as.getString("name").endsWith(".apk") || !url.startsWith("https://github.com/" + REPO + "/releases/download/")) continue;
                    String dg = as.optString("digest", "");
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
    void install() {
        if (newApp.isEmpty() || "downloading".equals(appState)) return;
        appState = "downloading";
        new Thread(() -> {
            try {
                byte[] apk = MainActivity.get(newAppUrl);
                if (!newAppSha.isEmpty() && !newAppSha.equals(MainActivity.sha256(apk))) throw new IOException("APK hash mismatch");
                PackageInstaller pi = a.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                sp.setAppPackageName(a.getPackageName());
                // a session left over from an install the player backed out of is dropped first
                if (lastSession >= 0) { try { pi.abandonSession(lastSession); } catch (Exception e) { } }
                int id = pi.createSession(sp);
                lastSession = id;
                try (PackageInstaller.Session ses = pi.openSession(id)) {
                    try (OutputStream o = ses.openWrite("mycelium.apk", 0, apk.length)) { o.write(apk); ses.fsync(o); }
                    Intent back = new Intent(a, MainActivity.class).setAction(INSTALLED).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    PendingIntent pend = PendingIntent.getActivity(a, id, back, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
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

    // the installer reports back here: when it needs the player's OK, show its screen
    void onNewIntent(Intent i) {
        if (!INSTALLED.equals(i.getAction())) return;
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); a.startActivity(confirm); }
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            Log.w(TAG, "install status " + st + ": " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            appState = "failed";
            Toast.makeText(a, "The app update didn't install", Toast.LENGTH_LONG).show();
        }
    }
}
