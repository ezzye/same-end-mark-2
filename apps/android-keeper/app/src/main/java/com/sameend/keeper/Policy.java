package com.sameend.keeper;

import java.net.URI;
import java.util.Locale;

/** What the app lets its one page do. Plain Java, so it is tested without a phone. */
public final class Policy {
    public static final String HOME = "https://www.sameend.com/";

    public enum Route { STAY, OUTSIDE, REFUSE }

    /** What the page asked of the phone: keep a named room, or stop. */
    public static final class Ask {
        public final boolean keep;
        public final String title;
        Ask(boolean keep, String title) { this.keep = keep; this.title = title; }
    }

    private Policy() {}

    static String origin(String address) {
        try {
            URI uri = new URI(address.trim());
            String scheme = uri.getScheme(), host = uri.getHost();
            if (scheme == null || host == null || uri.getUserInfo() != null) return "";
            scheme = scheme.toLowerCase(Locale.ROOT);
            int port = uri.getPort();
            boolean usual = port == -1 || (scheme.equals("https") && port == 443) || (scheme.equals("http") && port == 80);
            return scheme + "://" + host.toLowerCase(Locale.ROOT) + (usual ? "" : ":" + port);
        } catch (Exception error) {
            return "";
        }
    }

    /** True when an address belongs to the page the app shows. */
    public static boolean sameSite(String address, String home) {
        String wanted = origin(address);
        return !wanted.isEmpty() && wanted.equals(origin(home));
    }

    /** Where a link goes: stay in the app, open in the person's own browser or app, or nowhere. */
    public static Route route(String address, String home) {
        if (address == null) return Route.REFUSE;
        if (sameSite(address, home)) return Route.STAY;
        String lower = address.trim().toLowerCase(Locale.ROOT);
        if (lower.startsWith("https://") && !origin(address).isEmpty()) return Route.OUTSIDE;
        return lower.startsWith("mailto:") || lower.startsWith("sms:") ? Route.OUTSIDE : Route.REFUSE;
    }

    /** A link handed to the app opens only when it is a Same End link; anything else opens Home. */
    public static String startUrl(String handed, String home) {
        return handed != null && sameSite(handed, home) ? handed.trim() : home;
    }

    /**
     * The page says "keep:" and the room's name, or "stop". The name is shown in a notification, so it is
     * cut to one short line with nothing but ordinary characters. Anything else is ignored.
     */
    public static Ask ask(String message) {
        if (message == null || message.length() > 400) return null;
        if (message.equals("stop")) return new Ask(false, "");
        if (!message.startsWith("keep:")) return null;
        StringBuilder title = new StringBuilder();
        message.substring(5).codePoints().filter(c -> !Character.isISOControl(c) && c != 0x202E && c != 0x2066 && c != 0x2067 && c != 0x2068)
            .limit(80).forEach(title::appendCodePoint);
        return new Ask(true, title.toString().trim());
    }
}
