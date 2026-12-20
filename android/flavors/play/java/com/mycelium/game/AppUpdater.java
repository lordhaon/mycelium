package com.mycelium.game;

import android.content.Intent;

// Google Play build: Play updates the app, so there is no APK self-update here at all (and no install permission).
// The game hides its "app update" notice because newApp() is always empty.
class AppUpdater {
    AppUpdater(MainActivity a) { }
    String newApp() { return ""; }
    String state() { return ""; }
    void check() { }
    void install() { }
    void onNewIntent(Intent i) { }
}
