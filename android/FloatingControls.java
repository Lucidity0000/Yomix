package app.yomu.reader.debug;

import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

/** Touch targets are separate, small accessibility windows. No full-screen touch surface. */
final class FloatingControls {
    private static final int SURFACE = 0xfff8faff;
    private static final int BLUE = 0xff1749b1;
    private static final int INK = 0xff19243a;
    private final ReadingService owner;
    private final WindowManager wm;
    private final List<Marker> markers = new ArrayList<>();
    private View toolbar, card;
    private boolean holding;
    private int checkpoint;

    FloatingControls(ReadingService service) {
        owner = service;
        wm = service.getSystemService(WindowManager.class);
    }

    final class Marker {
        final VisibleText.Row row;
        final JSONObject data;
        final Rect rect;
        final TextView label;
        final int start, end;
        boolean flipped;

        Marker(VisibleText.Row source, JSONObject item, Rect bounds, TextView view) {
            row = source;
            data = item;
            start = item.optInt("start");
            end = item.optInt("end");
            flipped = item.optBoolean("original");
            rect = bounds;
            label = view;
            paint();
        }
        void paint() {
            boolean original = flipped || holding;
            label.setVisibility(holding ? View.INVISIBLE : View.VISIBLE);
            label.setText(original ? "" : data.optString("ja"));
            label.setContentDescription(original ? row.text.substring(start, end) : data.optString("ja"));
            if (original) {
                GradientDrawable border = new GradientDrawable();
                border.setColor(Color.TRANSPARENT);
                border.setStroke(dp(1), 0xff4074ed);
                label.setBackground(border);
            } else label.setBackgroundColor(0xffe7f0ff);
        }
        boolean current() {
            try { return markers.contains(this) && label.isAttachedToWindow() && row.same(); }
            catch (RuntimeException unavailable) { return false; }
        }
    }

    private int dp(int value) { return Math.round(owner.getResources().getDisplayMetrics().density * value); }

    private TextView text(String value, int size, int color) {
        TextView t = new TextView(owner);
        t.setTextColor(color);
        t.setTextSize(size);
        t.setText(value);
        t.setPadding(dp(10), dp(4), dp(10), dp(4));
        t.setGravity(Gravity.CENTER_VERTICAL);
        return t;
    }

    private LinearLayout row() {
        LinearLayout r = new LinearLayout(owner);
        r.setGravity(Gravity.CENTER);
        return r;
    }

    private TextView action(LinearLayout parent, String title, Runnable command) {
        TextView button = text(title, 14, BLUE);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setGravity(Gravity.CENTER);
        button.setMinHeight(dp(44));
        button.setFocusable(true);
        button.setClickable(true);
        button.setOnClickListener(v -> command.run());
        parent.addView(button);
        return button;
    }

    private void style(View v) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(SURFACE);
        bg.setStroke(dp(1), 0xffbed0f1);
        bg.setCornerRadius(dp(12));
        v.setBackground(bg);
        v.setPadding(dp(5), dp(4), dp(5), dp(4));
        v.setElevation(dp(4));
    }

    private WindowManager.LayoutParams params(int w, int h, int gravity, int x, int y, boolean focus) {
        int flags = WindowManager.LayoutParams.FLAG_SECURE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
            | (focus ? WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH : WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        WindowManager.LayoutParams spec = new WindowManager.LayoutParams(w, h,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, flags, PixelFormat.TRANSLUCENT);
        spec.setTitle("Yomu");
        spec.gravity = gravity;
        spec.x = x;
        spec.y = y;
        return spec;
    }

    private void remove(View v) {
        if (v != null && v.getParent() != null) {
            try { wm.removeViewImmediate(v); }
            catch (IllegalArgumentException detached) { }
        }
    }

    void clear() {
        holding = false;
        close();
        remove(toolbar);
        toolbar = null;
        for (Marker m : markers) remove(m.label);
        markers.clear();
    }

    void close() {
        remove(card);
        card = null;
    }

    boolean validMarker() {
        if (markers.isEmpty()) return true;
        checkpoint = (checkpoint + 1) % markers.size();
        return markers.get(checkpoint).current();
    }

    int count() { return markers.size(); }
    boolean hasCard() { return card != null; }

    boolean render(VisibleText.Row row, JSONObject data) {
        int start = data.optInt("start"), end = data.optInt("end");
        Rect box = row.span(start, end);
        if (box == null || box.width() < dp(20) || box.height() < dp(13)) return false;
        for (Marker m : markers) if (Rect.intersects(box, m.rect)) return false;
        String ja = data.optString("ja");
        TextView t = text(ja, 16, BLUE);
        t.setPadding(0, 0, 0, 0);
        t.setIncludeFontPadding(false);
        t.setTextLocale(java.util.Locale.JAPAN);
        t.setGravity(Gravity.CENTER);
        t.setSingleLine(true);
        t.setPaintFlags(t.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);
        t.setTextSize(TypedValue.COMPLEX_UNIT_PX, Math.min(dp(24), box.height() * .77f));
        float width = t.getPaint().measureText(ja);
        if (width > box.width()) t.setTextSize(TypedValue.COMPLEX_UNIT_PX, t.getTextSize() * (box.width()-1) / width);
        if (t.getTextSize() < dp(11) || t.getPaint().getFontMetricsInt(null) > box.height()) return false;
        Marker m = new Marker(row, data, box, t);
        t.setOnClickListener(v -> owner.action(m, "toggle"));
        t.setFocusable(true);
        WindowManager.LayoutParams layout = params(box.width(), box.height(),
            Gravity.TOP | Gravity.LEFT, box.left, box.top, false);
        layout.flags |= WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN;
        if (android.os.Build.VERSION.SDK_INT >= 30) layout.setFitInsetsTypes(0);
        // Draw nothing until WindowManager confirms the exact on-screen position.
        t.setAlpha(0);
        t.setEnabled(false);
        t.addOnLayoutChangeListener((v, l, top, r, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            t.post(() -> {
                if (!markers.contains(m)) return;
                int[] location = new int[2];
                t.getLocationOnScreen(location);
                if (location[0]!=box.left || location[1]!=box.top || t.getWidth()!=box.width() ||
                    t.getHeight()!=box.height() || !m.current()) {
                    markers.remove(m);
                    remove(t);
                    if (markers.isEmpty()) tools(false);
                    return;
                }
                if (!t.isEnabled()) {
                    t.setEnabled(true);
                    t.setAlpha(1);
                    owner.displayed(m);
                }
            });
        });
        wm.addView(t, layout);
        markers.add(m);
        return true;
    }

    void tools(boolean manual) {
        remove(toolbar);
        LinearLayout tools = row();
        style(tools);
        if (manual) action(tools, "Yomu", owner::readNow);
        else if (markers.isEmpty()) action(tools, "Open in Yomu", owner::openReader);
        else {
            TextView hold = action(tools, "Hold originals", () -> { });
            hold.setOnTouchListener((v,event) -> {
                if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    close();
                    holding = true;
                } else if (event.getActionMasked()==MotionEvent.ACTION_CANCEL || event.getActionMasked()==MotionEvent.ACTION_UP) {
                    holding = false;
                }
                for (Marker marker : markers) marker.paint();
                return true;
            });
            action(tools, "Reader", owner::openReader);
        }
        action(tools, "Pause", this::pauseMenu);
        WindowManager.LayoutParams layout = params(-2, -2, Gravity.END | Gravity.BOTTOM, dp(8), dp(16), false);
        toolbar = tools;
        wm.addView(tools, layout);
    }

    private void show(LinearLayout body, boolean above) {
        close();
        ScrollView scroll = new ScrollView(owner);
        scroll.addView(body);
        style(scroll);
        scroll.setFocusableInTouchMode(true);
        scroll.setOnKeyListener((v, code, event) -> {
            if (code != KeyEvent.KEYCODE_BACK) return false;
            if (event.getAction() == KeyEvent.ACTION_UP) close();
            return true;
        });
        scroll.setOnTouchListener((v, event) -> {
            if (event.getActionMasked() == MotionEvent.ACTION_OUTSIDE) close();
            return false;
        });
        int width = Math.min(dp(360), owner.display().width() - dp(20));
        int max = (int)(owner.display().height() * 0.48f);
        scroll.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(max, View.MeasureSpec.AT_MOST));
        WindowManager.LayoutParams layout = params(width, scroll.getMeasuredHeight(),
            (above ? Gravity.TOP : Gravity.BOTTOM) | Gravity.CENTER_HORIZONTAL,
            0, above ? dp(14) : dp(84), true);
        card = scroll;
        wm.addView(scroll, layout);
        scroll.requestFocus();
    }

    private LinearLayout column() {
        LinearLayout c = row();
        c.setOrientation(LinearLayout.VERTICAL);
        c.setGravity(Gravity.START);
        return c;
    }

    void strip(Marker m) {
        LinearLayout panel = row();
        action(panel, "Explain", () -> owner.action(m, "explain"));
        action(panel, "Too easy", () -> owner.action(m, "master"));
        action(panel, "Close", this::close);
        show(panel, m.rect.centerY() > owner.display().centerY());
    }

    void explain(Marker m, JSONObject result) {
        JSONObject entry = m.data;
        LinearLayout body = column();
        TextView term = text(entry.optString("ja") + "   " + entry.optString("kana"), 20, INK);
        term.setTypeface(Typeface.DEFAULT_BOLD);
        body.addView(term);
        body.addView(text(entry.optString("meaning") + "  ·  " + entry.optString("level"), 16, BLUE));
        body.addView(text(entry.optString("note"), 15, INK));
        String example = entry.optString("example");
        if (!example.isEmpty()) body.addView(text(example, 15, INK));
        String credit = entry.optString("credit", "");
        if (!credit.isEmpty()) body.addView(text(credit, 11, 0xff50627d));
        body.addView(text("Sentences explained  " + result.optInt("count") + " / "
            + (result.isNull("limit") ? "∞" : result.optInt("limit")), 12, 0xff50627d));
        LinearLayout actions = row();
        action(actions, "Too easy", () -> owner.action(m, "master"));
        action(actions, "Doesn’t fit", () -> owner.action(m, "reject"));
        action(actions, "Close", this::close);
        body.addView(actions);
        show(body, m.rect.centerY() > owner.display().centerY());
    }

    void removeMatch(Marker m, boolean mastered) {
        close();
        for (Marker other : new ArrayList<>(markers)) {
            if (other == m || mastered && other.data.optString("id").equals(m.data.optString("id"))) {
                markers.remove(other);
                remove(other.label);
            }
        }
        tools(false);
        if (!mastered) return;
        LinearLayout dialog = row();
        TextView summary = text(m.data.optString("base") + " · Too easy", 14, INK);
        summary.setMaxLines(2);
        summary.setEllipsize(TextUtils.TruncateAt.END);
        dialog.addView(summary, new LinearLayout.LayoutParams(0, -2, 1));
        action(dialog, "Undo", owner::undo);
        action(dialog, "Close", this::close);
        show(dialog, false);
        View shown = card;
        shown.postDelayed(() -> { if (card == shown) close(); }, 7000);
    }

    private void pauseMenu() {
        LinearLayout menu = column();
        action(menu, "Pause this app", () -> owner.pause(false));
        action(menu, "Pause all reading apps", () -> owner.pause(true));
        action(menu, "Close", this::close);
        show(menu, false);
    }
}
