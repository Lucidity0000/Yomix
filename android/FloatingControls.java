package app.yomu.reader.debug;

import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowMetrics;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

/** Touch targets are separate, small accessibility windows. No full-screen touch surface. */
final class FloatingControls {
    private int surface, blue, ink, border, muted, highlight;
    private float scale = 1;
    private final ReadingService owner;
    private final WindowManager wm;
    private final List<Marker> markers = new ArrayList<>();
    private View toolbar, card;
    private LocalVoice voice;
    private boolean holding;
    private int checkpoint;

    FloatingControls(ReadingService service) {
        owner = service;
        wm = service.getSystemService(WindowManager.class);
    }

    void appearance(JSONObject settings) {
        String theme = settings.optString("theme", "system");
        int mode = owner.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean dark = "dark".equals(theme) || "system".equals(theme) && mode == Configuration.UI_MODE_NIGHT_YES;
        surface = dark ? 0xff152138 : 0xfff8faff;
        blue = dark ? 0xffafcdff : 0xff1749b1;
        ink = dark ? 0xfff3f6fd : 0xff19243a;
        border = dark ? 0xff5b739b : 0xffbed0f1;
        muted = dark ? 0xffbdd0ea : 0xff50627d;
        highlight = dark ? 0xff192f54 : 0xffe7f0ff;
        scale = Math.max(15, Math.min(31, settings.optInt("size", 19))) / 19f;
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
            label.setContentDescription((original ? row.text.substring(start, end) : data.optString("ja"))
                + (original ? ". Show Japanese and actions" : ". Show original and actions"));
            if (original) {
                GradientDrawable border = new GradientDrawable();
                border.setColor(Color.TRANSPARENT);
                border.setStroke(dp(1), blue);
                label.setBackground(border);
            } else label.setBackgroundColor(highlight);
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
        t.setTextSize(size * scale);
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
        TextView button = text(title, 14, blue);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setGravity(Gravity.CENTER);
        button.setMinHeight(dp(48));
        button.setMinWidth(dp(48));
        button.setFocusable(true);
        button.setClickable(true);
        button.setOnClickListener(v -> command.run());
        button.setOnKeyListener((v, code, event) -> {
            if (code != KeyEvent.KEYCODE_BACK && code != KeyEvent.KEYCODE_ESCAPE) return false;
            if (event.getAction() == KeyEvent.ACTION_UP) close();
            return true;
        });
        button.setOnFocusChangeListener((v, focus) -> v.setBackgroundColor(focus ? highlight : Color.TRANSPARENT));
        parent.addView(button);
        return button;
    }

    private void style(View v) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(surface);
        bg.setStroke(dp(1), border);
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

    private WindowManager.LayoutParams positioned(int width, int height, int x, int y, boolean focus) {
        WindowManager.LayoutParams layout = params(width, height, Gravity.TOP | Gravity.LEFT, x, y, focus);
        layout.flags |= WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN;
        if (Build.VERSION.SDK_INT >= 30) layout.setFitInsetsTypes(0);
        return layout;
    }

    private Rect safeArea() {
        Rect area = owner.display();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowMetrics metrics = wm.getCurrentWindowMetrics();
            area.set(metrics.getBounds());
            Insets inset = metrics.getWindowInsets().getInsetsIgnoringVisibility(
                WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            area.set(area.left + inset.left, area.top + inset.top, area.right - inset.right, area.bottom - inset.bottom);
        } else if (toolbar != null && toolbar.isAttachedToWindow()) {
            toolbar.getWindowVisibleDisplayFrame(area);
        } else {
            area.top += dp(28);
            area.bottom -= dp(48);
        }
        area.inset(dp(6), dp(6));
        return area;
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
        if (voice != null) voice.release();
        voice = null;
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

    boolean interacting() { return holding || hasCard(); }

    private Marker measure(VisibleText.Row row, JSONObject data) {
        int start = data.optInt("start"), end = data.optInt("end");
        Rect box = row.span(start, end);
        if (box == null || box.width() < dp(20) || box.height() < dp(13)) return null;
        for (Marker m : markers) if (Rect.intersects(box, m.rect)) return null;
        String ja = data.optString("ja");
        TextView t = text(ja, 16, blue);
        t.setPadding(0, 0, 0, 0);
        t.setIncludeFontPadding(false);
        t.setTextLocale(java.util.Locale.JAPAN);
        t.setGravity(Gravity.CENTER);
        t.setSingleLine(true);
        t.setPaintFlags(t.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);
        // Prefer the user's SP scale. Host glyph rectangles are immutable, so
        // skip a label when its legibility would suffer instead of overlapping links.
        float preferred = t.getTextSize();
        t.setTextSize(TypedValue.COMPLEX_UNIT_PX, Math.min(preferred, box.height() * .77f));
        float width = t.getPaint().measureText(ja);
        if (width > box.width()) t.setTextSize(TypedValue.COMPLEX_UNIT_PX, t.getTextSize() * (box.width()-1) / width);
        if (t.getTextSize() < Math.max(dp(10), preferred * .66f) || t.getPaint().getFontMetricsInt(null) > box.height()) return null;
        return new Marker(row, data, box, t);
    }

    boolean canPlace(VisibleText.Row row, JSONObject data, List<Rect> occupied) {
        Marker mark = measure(row, data);
        if (mark == null || !safeArea().contains(mark.rect)) return false;
        for (Rect other : occupied) if (Rect.intersects(other, mark.rect)) return false;
        occupied.add(mark.rect);
        return true;
    }

    boolean render(VisibleText.Row row, JSONObject data) {
        Marker m = measure(row, data);
        if (m == null) return false;
        TextView t = m.label;
        Rect box = m.rect;
        t.setOnClickListener(v -> owner.action(m, "toggle"));
        t.setFocusable(true);
        WindowManager.LayoutParams layout = positioned(box.width(), box.height(), box.left, box.top, false);
        // Draw nothing until WindowManager confirms the exact on-screen position.
        t.setAlpha(0);
        t.setEnabled(false);
        t.addOnLayoutChangeListener((v, l, top, r, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            t.post(() -> {
                if (!markers.contains(m)) return;
                int[] location = new int[2];
                t.getLocationOnScreen(location);
                if (location[0]!=box.left || location[1]!=box.top || t.getWidth()!=box.width() ||
                    t.getHeight()!=box.height() || !owner.foreground() || !m.current()) {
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

    private void reveal(boolean down) {
        if (down) close();
        holding = down;
        for (Marker marker : markers) marker.paint();
    }

    private int blocked(Rect bounds) {
        int n = 0;
        for (Marker m : markers) if (Rect.intersects(m.rect, bounds)) n++;
        return n;
    }

    void tools(boolean manual) {
        remove(toolbar);
        LinearLayout tools = row();
        style(tools);
        if (manual) action(tools, "Yomu", owner::readNow);
        else if (markers.isEmpty()) action(tools,
            owner.checking() ? "Checking · Open in Yomu" : "Open in Yomu", owner::openReader);
        else {
            TextView hold = action(tools, "Hold originals", () -> {
                // Accessibility click and keyboard activation have no touch-up event.
                reveal(!holding);
                View active = toolbar;
                active.postDelayed(() -> { if (active == toolbar && holding) reveal(false); }, 3000);
            });
            hold.setOnTouchListener((v,event) -> {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN: reveal(true); break;
                    case MotionEvent.ACTION_CANCEL:
                    case MotionEvent.ACTION_UP: reveal(false); break;
                    default: break;
                }
                return true;
            });
            action(tools, "Reader", owner::openReader);
        }
        action(tools, "Pause", this::pauseMenu);
        Rect area = safeArea();
        HorizontalScrollView bar = new HorizontalScrollView(owner);
        bar.addView(tools);
        bar.measure(View.MeasureSpec.makeMeasureSpec(area.width(), View.MeasureSpec.AT_MOST),
            View.MeasureSpec.makeMeasureSpec(area.height(), View.MeasureSpec.AT_MOST));
        int width = bar.getMeasuredWidth(), height = bar.getMeasuredHeight();
        Rect best = new Rect(area.right - width, area.bottom - height, area.right, area.bottom);
        for (int y : new int[]{area.bottom - height, area.top}) {
            for (int x : new int[]{area.right - width, area.left}) {
                Rect candidate = new Rect(x, y, x + width, y + height);
                if (blocked(candidate) < blocked(best)) best = candidate;
            }
        }
        toolbar = bar;
        wm.addView(bar, positioned(width, height, best.left, best.top, false));
    }

    private void show(LinearLayout body, Rect anchor) {
        close();
        ScrollView scroll = new ScrollView(owner);
        scroll.addView(body);
        style(scroll);
        scroll.setFocusableInTouchMode(true);
        scroll.setOnKeyListener((v, code, event) -> {
            if (code != KeyEvent.KEYCODE_BACK && code != KeyEvent.KEYCODE_ESCAPE) return false;
            if (event.getAction() == KeyEvent.ACTION_UP) close();
            return true;
        });
        scroll.setOnTouchListener((v, event) -> {
            if (event.getActionMasked() == MotionEvent.ACTION_OUTSIDE) close();
            return false;
        });
        Rect area = safeArea();
        int width = Math.min(dp(360), area.width());
        int max = (int)(area.height() * 0.58f);
        scroll.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(max, View.MeasureSpec.AT_MOST));
        int[] bounds = OverlayPolicy.placement(area.left, area.top, area.right, area.bottom, anchor.centerX(),
            anchor.top, anchor.bottom, width, scroll.getMeasuredHeight(), dp(5));
        if (bounds[2] < dp(24)) return;
        WindowManager.LayoutParams layout = positioned(width, bounds[2], bounds[0], bounds[1], true);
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

    private LinearLayout actions(Marker m, Runnable pronounce) {
        LinearLayout panel = column();
        LinearLayout line = row();
        panel.addView(line, -1, -2);
        if (pronounce != null) {
            action(line, "Explain", () -> owner.action(m, "explain"));
            action(line, "Pronounce", pronounce);
            balance(line);
            line = row();
            panel.addView(line, -1, -2);
        }
        action(line, "Too easy", () -> owner.action(m, "master"));
        if (pronounce != null) {
            action(line, "Save", () -> owner.action(m, "save"));
            balance(line);
            line = row();
            panel.addView(line, -1, -2);
        }
        action(line, "Doesn’t fit here", () -> owner.action(m, "reject"));
        action(line, "Close", this::close);
        balance(line);
        return panel;
    }

    private void balance(LinearLayout line) {
        int available = Math.min(dp(360), safeArea().width()) - dp(10);
        for (int i = 0; i < line.getChildCount(); i++) {
            TextView t = (TextView)line.getChildAt(i);
            float needed = t.getPaint().measureText(t.getText().toString()) + t.getPaddingLeft() + t.getPaddingRight();
            if (needed > available / line.getChildCount()) {
                line.setOrientation(LinearLayout.VERTICAL);
                break;
            }
        }
        for (int i = 0; i < line.getChildCount(); i++) {
            line.getChildAt(i).setLayoutParams(line.getOrientation() == LinearLayout.VERTICAL
                ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1));
        }
    }

    void strip(Marker m, float rate) {
        show(actions(m, () -> listen(m, m.data.optString("kana"), rate)), m.rect);
    }

    private void listen(Marker marker, String text, float rate) {
        if (!owner.foreground() || !marker.current()) { close(); return; }
        if (voice == null) voice = new LocalVoice(owner);
        voice.play(text, rate, ok -> {
            if (!ok && card != null) android.widget.Toast.makeText(owner,
                "Install an offline Japanese voice in Android text-to-speech settings.",
                android.widget.Toast.LENGTH_LONG).show();
        });
    }

    void explain(Marker m, JSONObject result) {
        JSONObject entry = m.data;
        LinearLayout body = column();
        TextView term = text(entry.optString("ja") + "   " + entry.optString("kana"), 20, ink);
        term.setTypeface(Typeface.DEFAULT_BOLD);
        body.addView(term);
        float[] speed = {(float)result.optDouble("speed", 1)};
        String[] last = {entry.optString("kana")};
        LinearLayout audio = row();
        action(audio, "Listen", () -> listen(m, last[0] = entry.optString("kana"), speed[0]));
        action(audio, "Replay", () -> listen(m, last[0], speed[0]));
        action(audio, "Stop", () -> { if (voice != null) voice.stop(); });
        balance(audio);
        body.addView(audio, -1, -2);
        LinearLayout rates = row();
        for (float rate : new float[]{0.75f,1,1.25f}) {
            TextView button = action(rates, rate == 1 ? "1×" : rate + "×", () -> {
                speed[0] = rate;
                owner.speed(m, rate);
                for (int i=0; i<rates.getChildCount(); i++) {
                    View option = rates.getChildAt(i);
                    option.setSelected(Float.valueOf(rate).equals(option.getTag()));
                    option.setBackgroundColor(option.isSelected() ? highlight : Color.TRANSPARENT);
                }
            });
            button.setTag(rate);
            button.setSelected(speed[0] == rate);
            if (button.isSelected()) button.setBackgroundColor(highlight);
        }
        balance(rates);
        body.addView(rates, -1, -2);
        body.addView(text(entry.optString("meaning") + "  ·  " + entry.optString("level"), 16, blue));
        body.addView(text(entry.optString("note"), 15, ink));
        String example = entry.optString("example");
        if (!example.isEmpty()) body.addView(text(example, 15, ink));
        if (!example.isEmpty()) action(body, "Play example", () -> listen(m, last[0] = example, speed[0]));
        String credit = entry.optString("credit", "");
        if (!credit.isEmpty()) body.addView(text(credit, 11, muted));
        body.addView(text("Sentences explained  " + result.optInt("count") + " / "
            + (result.isNull("limit") ? "∞" : result.optLong("limit")), 12, muted));
        JSONObject comparison = entry.optJSONObject("comparison");
        if (comparison != null) {
            LinearLayout details = column();
            details.addView(text(comparison.optString("clue"), 15, ink));
            org.json.JSONArray forms = comparison.optJSONArray("forms");
            if (forms != null) for(int i=0; i<forms.length(); i++) {
                JSONObject f = forms.optJSONObject(i);
                if (f == null) continue;
                details.addView(text(f.optString("ja") + "  " + f.optString("kana"), 16, blue));
                details.addView(text(f.optString("meaning") + "\n" + f.optString("example"), 14, ink));
            }
            details.setVisibility(View.GONE);
            action(body, "Why this word?", () -> details.setVisibility(
                details.getVisibility() == View.GONE ? View.VISIBLE : View.GONE));
            body.addView(details);
        }
        action(body, "Save", () -> owner.action(m, "save"));
        body.addView(actions(m, null), -1, -2);
        show(body, m.rect);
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
        TextView summary = text(m.data.optString("base") + " · Too easy", 14, ink);
        summary.setMaxLines(2);
        summary.setEllipsize(TextUtils.TruncateAt.END);
        dialog.addView(summary, new LinearLayout.LayoutParams(0, -2, 1));
        action(dialog, "Undo", owner::undo);
        action(dialog, "Close", this::close);
        balance(dialog);
        show(dialog, m.rect);
        if (card == null) return;
        View shown = card;
        shown.postDelayed(() -> { if (card == shown) close(); }, 7000);
    }

    private void pauseMenu() {
        LinearLayout menu = column();
        action(menu, "Pause this app", () -> owner.pause(false));
        action(menu, "Pause all reading apps", () -> owner.pause(true));
        action(menu, "Pause everywhere", owner::pauseEverywhere);
        action(menu, "Close", this::close);
        int[] position = new int[2];
        toolbar.getLocationOnScreen(position);
        show(menu, new Rect(position[0], position[1], position[0] + toolbar.getWidth(), position[1] + toolbar.getHeight()));
    }
}
