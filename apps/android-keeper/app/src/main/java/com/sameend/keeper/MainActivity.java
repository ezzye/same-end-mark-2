package com.sameend.keeper;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;

/** The screen. It shows the one page and sends links to the right place. The room is kept by Rooms and KeepService. */
public class MainActivity extends Activity {
    private static final int PICK = 7, NOTIFY = 8;
    private WebView page;
    private FrameLayout frame;
    private ValueCallback<Uri[]> picking;
    private boolean resumed, started;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        frame = new FrameLayout(this);
        setContentView(frame);
        keepClearOfBars();
        page = Rooms.on(this);
        if (screenAvailable() || page.getParent() == null) Rooms.showOnScreen(this, frame);
        Rooms.outside = this::outside;
        Rooms.whenKept = () -> {
            if (!started || !screenAvailable()) Rooms.showInBackground(this);
            else if (resumed) prepareToKeep();
        };
        Rooms.whenKeepFailed = this::showKeepFailure;
        page.setWebChromeClient(new Chrome());
        String handed = getIntent() == null ? null : getIntent().getDataString();
        if (page.getUrl() == null) page.loadUrl(Policy.startUrl(handed, Rooms.home()));
        else if (saved == null && handed != null && Policy.sameSite(handed, Rooms.home()) && !handed.trim().equals(page.getUrl())) page.loadUrl(handed.trim());
    }

    /** Recent Android draws an app under the status bar, the navigation bar and the keyboard. Keep the page clear of all three. */
    private void keepClearOfBars() {
        if (Build.VERSION.SDK_INT < 30) { frame.setFitsSystemWindows(true); return; }
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String handed = intent.getDataString();
        if (handed != null && Policy.sameSite(handed, Rooms.home())) page.loadUrl(handed.trim());
    }

    private boolean screenAvailable() {
        return getSystemService(PowerManager.class).isInteractive() &&
            !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    @Override protected void onStart() {
        super.onStart();
        started = true;
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (screenAvailable()) {
            Rooms.showOnScreen(this, frame);
            if (KeepService.keeping()) prepareToKeep();
        }
        showKeepFailure();
    }

    @Override protected void onPause() {
        resumed = false;
        super.onPause();
    }

    private void showKeepFailure() {
        if (!resumed || !Rooms.takeKeepFailure()) return;
        new AlertDialog.Builder(this).setTitle(R.string.keeping_failed_title)
            .setMessage(R.string.keeping_failed_text).setPositiveButton(android.R.string.ok, null).show();
    }

    @Override protected void onStop() {
        started = false;
        Rooms.showInBackground(this);
        super.onStop();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused && resumed && page != null && screenAvailable()) Rooms.showOnScreen(this, frame);
    }

    @Override protected void onDestroy() {
        if (picking != null) { picking.onReceiveValue(null); picking = null; }
        frame.removeView(page);
        page.setWebChromeClient(null);
        Rooms.off(this);
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        if (page.canGoBack()) page.goBack();
        else moveTaskToBack(true);
    }

    /** Asked once a room is being kept: may Same End show its notification, and run without battery limits? */
    private void prepareToKeep() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            && !getPreferences(MODE_PRIVATE).getBoolean("askedNotify", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotify", true).apply();
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFY);
            return;
        }
        PowerManager power = getSystemService(PowerManager.class);
        if (power.isIgnoringBatteryOptimizations(getPackageName()) || getPreferences(MODE_PRIVATE).getBoolean("askedBattery", false)) return;
        getPreferences(MODE_PRIVATE).edit().putBoolean("askedBattery", true).apply();
        new AlertDialog.Builder(this).setTitle(R.string.battery_title).setMessage(R.string.battery_text)
            .setNegativeButton(R.string.battery_skip, null)
            .setPositiveButton(R.string.battery_allow, (dialog, which) -> {
                try {
                    startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                } catch (ActivityNotFoundException missing) {
                    try { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (ActivityNotFoundException none) { /* Nothing to open. */ }
                }
            }).show();
    }

    @Override public void onRequestPermissionsResult(int code, String[] asked, int[] answers) {
        super.onRequestPermissionsResult(code, asked, answers);
        if (code == NOTIFY) prepareToKeep();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK || picking == null) return;
        picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picking = null;
    }

    private void outside(String address) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(address)).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException none) { /* No app for it. */ }
    }

    private final class Chrome extends WebChromeClient {
        /** The phone keeps and reads. Camera, microphone and screen capture stay in the person's own browser. */
        @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> chosen, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = chosen;
            try {
                startActivityForResult(params.createIntent(), PICK);
                return true;
            } catch (ActivityNotFoundException none) {
                picking = null;
                return false;
            }
        }
    }
}
