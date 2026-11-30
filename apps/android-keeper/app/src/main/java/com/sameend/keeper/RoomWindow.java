package com.sameend.keeper;

import android.app.Presentation;
import android.content.Context;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.FrameLayout;

/** A private window for the keeper's WebView when the phone's display is off. */
final class RoomWindow implements AutoCloseable {
    private static final int SIZE = 32;
    private ImageReader frames;
    private VirtualDisplay display;
    private Presentation presentation;
    private FrameLayout frame;

    static RoomWindow open(Context app, WebView page) {
        RoomWindow room = new RoomWindow();
        try {
            room.show(app, page);
            return room;
        } catch (RuntimeException error) {
            room.close();
            throw error;
        }
    }

    private void show(Context app, WebView page) {
        frames = ImageReader.newInstance(SIZE, SIZE, PixelFormat.RGBA_8888, 2);
        frames.setOnImageAvailableListener(reader -> {
            // Drain our own view's frames. The window never mirrors another display or saves pixels.
            Image image = reader.acquireLatestImage();
            if (image != null) image.close();
        }, new Handler(Looper.getMainLooper()));
        display = app.getSystemService(DisplayManager.class).createVirtualDisplay(
            "Same End keeper", SIZE, SIZE, 160, frames.getSurface(),
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY |
                DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION);
        if (display == null) throw new IllegalStateException("No private display");
        presentation = new Presentation(app, display.getDisplay());
        frame = new FrameLayout(presentation.getContext());
        presentation.setContentView(frame);
        presentation.getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE |
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
        // Keep the current parent intact if Android declines to show the private window.
        presentation.show();
        move(page, frame);
    }

    static void move(WebView page, FrameLayout target) {
        if (page.getParent() == target) return;
        if (page.getParent() instanceof ViewGroup) ((ViewGroup) page.getParent()).removeView(page);
        target.addView(page, new FrameLayout.LayoutParams(-1, -1));
    }

    @Override public void close() {
        if (frame != null) frame.removeAllViews();
        if (frames != null) frames.setOnImageAvailableListener(null, null);
        try {
            if (presentation != null) presentation.dismiss();
        } finally {
            try {
                if (display != null) display.release();
            } finally {
                if (frames != null) frames.close();
            }
        }
    }
}
