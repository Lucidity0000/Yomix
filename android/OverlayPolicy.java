package app.yomu.reader.debug;

import java.util.Locale;
import java.util.regex.Pattern;

/** Strict screen filters and line geometry, independent of Android for deterministic tests. */
final class OverlayPolicy {
    private OverlayPolicy() { }

    private static final Pattern PRIVATE_VIEW = Pattern.compile(
        "password|passcode|secret|credit.?card|account.?number|two.?factor|verify|authenticat|otp|"
            + "billing|checkout|payment|log.?in|sign.?in|private|inbox|conversation|message.?body|secure",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern PRIVATE_TEXT = Pattern.compile(
        "(?:[0-9][ -]?){5,}|\\b(?:verification|security|authentication|one.time|login|confirmation) code\\b|"
            + "one.time password|enter your password|credit card number|password reset|網路銀行|驗證碼|"
            + "信用卡號|輸入密碼|私人訊息|@[^ ]+[.][a-z]+", Pattern.CASE_INSENSITIVE);

    static boolean restricted(String cls, String id, boolean protectedField) {
        return protectedField || cls.contains("EditText") || PRIVATE_VIEW.matcher(cls).find()
            || id != null && PRIVATE_VIEW.matcher(id).find();
    }

    static boolean sensitive(String text) {
        return PRIVATE_TEXT.matcher(text).find();
    }

    private static final Pattern RESTRICTED_APP = Pattern.compile(
        "^(?:android|com[.]android|app[.]yomu)(?:[.]|$)|"
        + "messag|chat|mail|whatsapp|telegram|signal|social|video|browser|chrome|firefox|opera|"
        + "bank|financial|pay|wallet|money|credit|trade|crypto|auth|password|vault|secure|private|"
        + "health|medic|patient|keyboard|dialer|contacts|settings|launcher|incognito|vpn|"
        + "camera|gallery|photos|files|drive|document|office|notes|calendar");
    private static final Pattern READING_APP = Pattern.compile(
        "read|books?|news|feed|rss|wiki|learn|journal|magazine|article|novel|library|stories|press|literature");

    static boolean readingPackage(String app) {
        if (app == null || app.length() > 200 || !app.matches("[a-zA-Z][a-zA-Z0-9_]*(?:[.][a-zA-Z][a-zA-Z0-9_]*)+"))
            return false;
        String name = app.toLowerCase(Locale.ROOT);
        return !RESTRICTED_APP.matcher(name).find() && READING_APP.matcher(name).find();
    }

    /** For subrequests of the opt-in reader only. No WebView navigation or remote scripts. */
    static boolean readerRequest(String scheme, String host, String path, String method, boolean mainFrame) {
        if (mainFrame || !"https".equals(scheme) || host == null || path == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        if ("GET".equals(method)) {
            return host.equals("huggingface.co") && path.contains("/resolve/") && path.endsWith(".gguf")
                || host.endsWith(".hf.co") || host.endsWith(".huggingface.co");
        }
        return ("POST".equals(method) || "OPTIONS".equals(method))
            && (path.endsWith("/chat/completions") || path.equals("/yomix/sync"))
            && host.matches("(?:[a-z0-9-]+[.])+[a-z][a-z0-9-]*")
            && !host.endsWith(".localhost") && !host.endsWith(".local") && !host.equals("appassets.androidplatform.net");
    }

    // Android node equality and hashCode are based on the accessibility source, not its coordinates.
    // Prefer app-provided stable identifiers, then collection indices and a relative child path.
    static String rowId(int window, String uniqueId, String item, int source) {
        String identity = uniqueId != null && !uniqueId.isEmpty() ? "u" + uniqueId
            : item != null ? "i" + item : "n" + source;
        return window + "/" + identity;
    }

    /** Clamp a card around the selected span, switching sides if it cannot fit below. */
    static int[] placement(int left, int top, int right, int bottom, int center, int start, int end,
                           int width, int desired, int gap) {
        int above = Math.max(0, start - top - gap);
        int below = Math.max(0, bottom - end - gap);
        int height = Math.min(desired, Math.max(above, below));
        int x = Math.max(left, Math.min(right - width, center - width / 2));
        int y = below >= height ? end + gap : start - gap - height;
        return new int[]{x, y, height};
    }

    /** Keep only finite, ordered, contiguous, single-line character rectangles. */
    static final class Line {
        private boolean started;
        private float left, top, right, bottom, previous;
        boolean add(float x, float y, float x2, float y2) {
            if (!Float.isFinite(x) || !Float.isFinite(y) || !Float.isFinite(x2) || !Float.isFinite(y2)
                    || x2 <= x || y2 <= y) return false;
            if (!started) {
                started = true;
                left = x;
                top = y;
                right = x2;
                bottom = y2;
            } else {
                float height = bottom - top;
                if (Math.abs((top + bottom - y - y2) / 2) > height * 0.2f
                        || x < previous || x - right > height) return false;
                top = Math.min(top, y);
                right = Math.max(right, x2);
                bottom = Math.max(bottom, y2);
            }
            previous = x;
            return true;
        }
        int left() { return (int)Math.floor(left); }
        int top() { return (int)Math.floor(top); }
        int right() { return (int)Math.ceil(right); }
        int bottom() { return (int)Math.ceil(bottom); }
    }
}
