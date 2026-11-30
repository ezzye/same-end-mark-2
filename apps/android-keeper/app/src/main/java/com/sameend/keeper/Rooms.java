package com.sameend.keeper;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.MutableContextWrapper;
import android.webkit.CookieManager;
import android.text.TextUtils;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.util.Collections;

/**
 * The one page, held for the life of the process and not of the screen. Android can close the screen
 * (the activity) while the room goes on being kept, so the page must not belong to it.
 */
final class Rooms {
    private static WebView page;
    private static RoomWindow background;
    private static MutableContextWrapper holder;
    /** Set by the screen while there is one: how an outside link is opened, and what to ask when a room starts being kept. */
    static Outside outside;
    static Runnable whenKept;
    static Runnable whenKeepFailed;
    private static boolean keepFailure;

    interface Outside { void open(String address); }

    private Rooms() {}

    static String home() { return BuildConfig.HOME; }

    /** The page, shown through this screen. Made once. */
    @SuppressLint("SetJavaScriptEnabled")
    static WebView on(Context screen) {
        if (page != null) {
            holder.setBaseContext(screen);
            return page;
        }
        holder = new MutableContextWrapper(screen);
        page = new WebView(holder);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " SameEndAndroid/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptThirdPartyCookies(page, false);
        Context app = screen.getApplicationContext();
        // Only Same End's own pages can speak to the phone, and only to say "keep" or "stop".
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(page, "sameEndAndroid", Collections.singleton(Policy.origin(home())),
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (!isMainFrame || !Policy.sameSite(String.valueOf(sourceOrigin), home())) return;
                    Policy.Ask ask = Policy.ask(message.getData());
                    if (ask == null) return;
                    if (ask.keep) {
                        KeepService.keep(app, ask.title);

                    }
                    else KeepService.stop(app);
                });
        }
        page.setWebViewClient(new Links(app));
        return page;
    }

    /** The screen has gone. The page stays, belonging to the app alone. */
    static void off(Context screen) {
        if (holder == null || holder.getBaseContext() != screen) return;
        holder.setBaseContext(screen.getApplicationContext());
        outside = null;
        whenKept = null;
        whenKeepFailed = null;
    }

    static void showOnScreen(Context screen, FrameLayout frame) {
        if (page == null || holder.getBaseContext() != screen) return;
        closeBackground();
        RoomWindow.move(page, frame);
    }

    static void showInBackground(Context screen) {
        if (!KeepService.keeping() || page == null || background != null || holder.getBaseContext() != screen) return;
        Context app = screen.getApplicationContext();
        try {
            background = RoomWindow.open(app, page);
        } catch (RuntimeException unavailable) {
            KeepService.stop(app);
            keepFailed();
        }
    }

    static void closeBackground() {
        RoomWindow closed = background;
        background = null;
        if (closed != null) closed.close();
    }

    static void keepStarted() {
        keepFailure = false;
        if (whenKept != null) whenKept.run();
    }

    static void keepFailed() {
        keepFailure = true;
        if (whenKeepFailed != null) whenKeepFailed.run();
    }

    static void clearKeepFailure() { keepFailure = false; }
    static boolean takeKeepFailure() {
        boolean failed = keepFailure;
        keepFailure = false;
        return failed;
    }

    /** Stop keeping was pressed on the notification: ask the page to leave its room. */
    static void leaveRoom(Runnable complete) {
        if (page == null) {
            complete.run();
            return;
        }
        page.evaluateJavascript("window.dispatchEvent(new Event('same-end-shell-stop'))", ignored -> complete.run());
    }

    /**
     * The rule for every link, with or without a screen: Same End's own pages stay, anything else leaves the
     * window or goes nowhere. It belongs to the page so that no navigation is ever left to a default.
     */
    private static final class Links extends WebViewClient {
        private final Context app;
        Links(Context app) { this.app = app; }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String address = request.getUrl().toString();
            Policy.Route route = Policy.route(address, home());
            if (route == Policy.Route.STAY) return false;
            if (route == Policy.Route.OUTSIDE && request.hasGesture() && outside != null) outside.open(address);
            return true;
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            String words = TextUtils.htmlEncode(app.getString(R.string.offline)), again = TextUtils.htmlEncode(app.getString(R.string.retry));
            view.loadDataWithBaseURL(home(), "<!doctype html><meta name=viewport content='width=device-width'>"
                + "<body style='font:17px system-ui;margin:2rem'><p>" + words + "</p><p><a href='" + home() + "'>" + again + "</a></p>",
                "text/html", "utf-8", home());
        }
    }
}
