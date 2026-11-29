package com.sameend.keeper;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.ServiceCompat;

/**
 * Runs while this phone keeps a room. Android lets an app carry on with the screen off only while it shows
 * a notification like this one. The room itself lives in the page (see Rooms); this holds the phone awake for it.
 */
public class KeepService extends Service {
    private static final String CHANNEL = "keeping";
    private static final String KEEP = "com.sameend.keeper.KEEP", STOP = "com.sameend.keeper.STOP", USER_STOP = "com.sameend.keeper.USER_STOP";
    private static final int NOTE = 1;
    private static volatile boolean keeping;
    private PowerManager.WakeLock awake;
    private WifiManager.WifiLock wifi;

    static boolean keeping() { return keeping; }

    static void keep(Context app, String title) {
        try {
            app.startForegroundService(new Intent(app, KeepService.class).setAction(KEEP).putExtra("title", title));
        } catch (RuntimeException refused) {
            // Android refuses a start from the background. The room is kept from the next time the app is opened.
        }
    }

    static void stop(Context app) {
        if (keeping) app.startService(new Intent(app, KeepService.class).setAction(STOP));
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? STOP : intent.getAction();
        if (KEEP.equals(action)) {
            Notification note = note(intent.getStringExtra("title"));
            try {
                ServiceCompat.startForeground(this, NOTE, note,
                    Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
            } catch (RuntimeException refused) {
                stopSelf();
                return START_NOT_STICKY;
            }
            keeping = true;
            hold();
        } else {
            if (USER_STOP.equals(action)) Rooms.leaveRoom();
            release();
            keeping = false;
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            stopSelf();
        }
        // If Android ends the app the page is gone with it, so there is nothing to restart for.
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        release();
        keeping = false;
        super.onDestroy();
    }

    private Notification note(String title) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW);
        channel.setDescription(getString(R.string.channel_about));
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
        int fixed = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), fixed);
        PendingIntent end = PendingIntent.getService(this, 1, new Intent(this, KeepService.class).setAction(USER_STOP), fixed);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_keeping)
            .setContentTitle(title == null || title.isEmpty() ? getString(R.string.keeping_title) : getString(R.string.keeping_named, title))
            .setContentText(getString(R.string.keeping_text))
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .addAction(new Notification.Action.Builder(null, getString(R.string.stop_keeping), end).build())
            .build();
    }

    private void hold() {
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sameend:keeping");
            awake.setReferenceCounted(false);
        }
        if (!awake.isHeld()) awake.acquire();
        if (wifi == null) {
            WifiManager manager = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (manager != null) {
                wifi = manager.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "sameend:keeping");
                wifi.setReferenceCounted(false);
            }
        }
        if (wifi != null && !wifi.isHeld()) wifi.acquire();
    }

    private void release() {
        if (awake != null && awake.isHeld()) awake.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
    }
}
