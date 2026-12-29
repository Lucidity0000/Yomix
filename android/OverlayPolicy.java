package app.yomu.reader.debug;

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
