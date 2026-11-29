package com.sameend.keeper;

import static org.junit.Assert.*;

import org.junit.Test;

public class PolicyTest {
    static final String HOME = Policy.HOME;

    @Test public void sameEndLinksStayInTheApp() {
        assertEquals(Policy.Route.STAY, Policy.route("https://www.sameend.com/#r=abc", HOME));
        assertEquals(Policy.Route.STAY, Policy.route("HTTPS://WWW.SAMEEND.COM:443/x", HOME));
    }

    @Test public void otherSitesOpenOutsideAndOddSchemesAreRefused() {
        assertEquals(Policy.Route.OUTSIDE, Policy.route("https://example.org/a", HOME));
        assertEquals(Policy.Route.OUTSIDE, Policy.route("mailto:someone@example.org", HOME));
        assertEquals(Policy.Route.REFUSE, Policy.route("http://www.sameend.com/", HOME));
        assertEquals(Policy.Route.REFUSE, Policy.route("javascript:alert(1)", HOME));
        assertEquals(Policy.Route.REFUSE, Policy.route("intent://x#Intent;end", HOME));
        assertEquals(Policy.Route.REFUSE, Policy.route("file:///sdcard/a.html", HOME));
        assertEquals(Policy.Route.REFUSE, Policy.route(null, HOME));
    }

    @Test public void lookAlikeAddressesAreNotSameEnd() {
        assertFalse(Policy.sameSite("https://www.sameend.com.evil.example/", HOME));
        assertFalse(Policy.sameSite("https://www.sameend.com@evil.example/", HOME));
        assertFalse(Policy.sameSite("https://sameend.com/", HOME));
        assertFalse(Policy.sameSite("https://www.sameend.com:8443/", HOME));
        assertFalse(Policy.sameSite("not an address", HOME));
    }

    @Test public void aHandedLinkOpensOnlyWhenItIsSameEnd() {
        assertEquals("https://www.sameend.com/#p=1", Policy.startUrl("https://www.sameend.com/#p=1", HOME));
        assertEquals(HOME, Policy.startUrl("https://example.org/", HOME));
        assertEquals(HOME, Policy.startUrl(null, HOME));
    }

    @Test public void thePageAsksToKeepOrStopAndNothingElse() {
        Policy.Ask keep = Policy.ask("keep:Friday film night");
        assertTrue(keep.keep);
        assertEquals("Friday film night", keep.title);
        assertFalse(Policy.ask("stop").keep);
        assertNull(Policy.ask("open:https://example.org"));
        assertNull(Policy.ask(null));
        assertNull(Policy.ask("keep:" + "x".repeat(500)));
    }

    @Test public void aRoomNameIsCutToOnePlainLine() {
        Policy.Ask ask = Policy.ask("keep:Line one\nLine two‮" + "y".repeat(200));
        assertFalse(ask.title.contains("\n"));
        assertFalse(ask.title.contains("‮"));
        assertTrue(ask.title.codePointCount(0, ask.title.length()) <= 80);
        assertEquals("", Policy.ask("keep:").title);
    }
}
