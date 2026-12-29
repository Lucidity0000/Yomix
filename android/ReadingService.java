package app.yomu.reader.debug;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.KeyguardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Point;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityWindowInfo;
import android.webkit.WebView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.lang.ref.WeakReference;
import java.util.List;

/**
 * Disabled until both Android and the reader grant access. No simulated input,
 * screenshots, explicit host actions or write access to other applications.
 */
public final class ReadingService extends AccessibilityService implements SharedPreferences.OnSharedPreferenceChangeListener {
    private static WeakReference<ReadingService> registered = new WeakReference<>(null);
    static boolean connected;
    static void disconnect() {
        ReadingService service = registered.get();
        if (service != null && connected) {
            service.invalidate();
            service.disableSelf();
        }
    }

    private static final int CHANGES = AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED
        | AccessibilityEvent.TYPE_VIEW_SCROLLED | AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
        | AccessibilityEvent.TYPE_WINDOWS_CHANGED;
    private final Handler main = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private FloatingControls ui;
    private WebView engine;
    private boolean ready, economy;
    private int generation, window = -1;
    private String app;
    private VisibleText page;
    private PowerManager power;
    private KeyguardManager keyguard;

    @Override protected void onServiceConnected() {
        super.onServiceConnected();
        registered = new WeakReference<>(this);
        connected = true;
        power = getSystemService(PowerManager.class);
        keyguard = getSystemService(KeyguardManager.class);
        prefs = OverlaySettingsActivity.options(this);
        ui = new FloatingControls(this);
        prefs.registerOnSharedPreferenceChangeListener(this);
        configure();
    }

    private void configure() {
        invalidate();
        String[] approved = OverlaySettingsActivity.approved(prefs);
        AccessibilityServiceInfo info = getServiceInfo();
        if (info == null) return;
        // Subscribe to approved packages only. Never subscribe to all when empty.
        info.packageNames = approved.length == 0 ? new String[]{"app.yomu.reader.debug.no_sources"} : approved;
        info.eventTypes = approved.length == 0 ? 0 : CHANGES;
        setServiceInfo(info);
        if (approved.length == 0) { destroyEngine(); return; }
        if (engine == null) {
            try {
                engine = LocalPage.make(this, new LocalPage() {
                    @Override public void onPageFinished(WebView view, String url) {
                        if (view == engine && BASE.equals(url)) ready = true;
                    }
                });
                engine.loadDataWithBaseURL(LocalPage.BASE, LocalPage.html(this, "overlay.html"),
                    "text/html", "UTF-8", LocalPage.BASE);
            } catch (RuntimeException | IOException unavailable) {
                destroyEngine();
                message("Overlay unavailable. Use Share to read text in Yomu.");
            }
        }
    }

    @Override public void onSharedPreferenceChanged(SharedPreferences p, String key) {
        if (connected) configure();
    }

    private boolean lowPower() {
        return power.isPowerSaveMode() || Build.VERSION.SDK_INT >= 29
            && power.getCurrentThermalStatus() >= PowerManager.THERMAL_STATUS_MODERATE;
    }

    @SuppressWarnings("deprecation")
    Rect display() {
        Point size = new Point();
        getSystemService(WindowManager.class).getDefaultDisplay().getRealSize(size);
        return new Rect(0, 0, size.x, size.y);
    }

    /**
     * Verify the active window using only window metadata, including between accessibility
     * events. A switch to an unapproved app produces no content events for this service.
     */
    private boolean foreground() {
        if (app == null || window < 0 || !ready || !OverlaySettingsActivity.allowed(prefs, app)
            || !power.isInteractive() || keyguard.isKeyguardLocked()) return false;
        try {
            List<AccessibilityWindowInfo> screens = getWindows();
            if (screens == null) return false;
            try {
                boolean present = false;
                for (AccessibilityWindowInfo screen : screens) {
                    int type = screen.getType();
                    if (type == AccessibilityWindowInfo.TYPE_APPLICATION) {
                        if (screen.getId() != window) return false; // dialogs, split screen or a different app
                        present = screen.isActive() || screen.isFocused() || ui.hasCard();
                    } else if (type == AccessibilityWindowInfo.TYPE_INPUT_METHOD) return false;
                    else if (type != AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY
                            && (screen.isActive() || screen.isFocused())) return false;
                }
                return present;
            } finally {
                release(screens);
            }
        } catch (RuntimeException gone) { return false; }
    }

    private void release(List<AccessibilityWindowInfo> windows) {
        if (Build.VERSION.SDK_INT < 33) {
            for (AccessibilityWindowInfo window : windows) window.recycle();
        }
    }

    private void invalidate() {
        generation++;
        main.removeCallbacksAndMessages(null);
        if (ui != null) ui.clear();
        if (page != null) page.close();
        page = null;
        app = null;
        window = -1;
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        if (!connected || !ready || event == null) return;
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOWS_CHANGED) {
            if (app != null && !foreground()) invalidate();
            return;
        }
        // Do not access event text, source nodes, input edits or code fields here.
        CharSequence pkg = event.getPackageName();
        if (pkg == null || !OverlaySettingsActivity.allowed(prefs, pkg.toString())) return;
        invalidate();
        app = pkg.toString();
        window = event.getWindowId();
        economy = lowPower();
        // Each reflow, scroll or window switch cancels all previous work.
        main.postDelayed(this::begin, economy ? 580 : 245);
    }

    private final Runnable watch = new Runnable() {
        private int tick;
        @Override public void run() {
            if (!foreground()) { invalidate(); return; }
            // A missed host change should also retire a stale marker. Rotate a single
            // geometry check, avoiding any rescans or translations during this poll.
            if ((++tick % 3) == 0 && !ui.validMarker()) { invalidate(); return; }
            main.postDelayed(this, economy ? 250 : 125);
        }
    };

    private void begin() {
        if (!foreground()) { invalidate(); return; }
        main.post(watch);
        status(prefs.getBoolean("auto", false));
    }

    private void status(boolean read) {
        call(request("status"), result -> {
            if (read) scan();
            else ui.tools(true); // no text retrieval until the reader explicitly taps
        });
    }

    void readNow() {
        if (!foreground()) { invalidate(); return; }
        status(true);
    }

    private JSONObject overrides() throws JSONException {
        JSONObject values = new JSONObject();
        for (String name : new String[]{"language", "density", "kinds", "register"}) {
            values.put(name, prefs.getString(app + ":" + name, ""));
        }
        return values;
    }

    private void scan() {
        if (!foreground()) { invalidate(); return; }
        try {
            generation++;
            ui.clear();
            if (page != null) page.close();
            page = VisibleText.scan(getRootInActiveWindow(), window, app, display());
            if (page == null) {
                if (!prefs.getBoolean("auto", false)) message("No eligible article text. Select and share a passage.");
                invalidate();
                return;
            }
            JSONObject command = request("plan").put("rows", page.payload()).put("profile", overrides())
                .put("auto", prefs.getBoolean("auto", false)).put("low", lowPower());
            call(command, this::render);
        } catch (RuntimeException | JSONException stale) { invalidate(); }
    }

    private void render(JSONObject result) throws JSONException {
        economy = result.optBoolean("battery");
        JSONArray matches = result.getJSONArray("matches");
        for (int i = 0; i < matches.length() && ui.count() < 8; i++) {
            JSONObject token = matches.getJSONObject(i);
            VisibleText.Row row = page.rows.get(token.getInt("index"));
            if (!row.same()) { invalidate(); return; }
            ui.render(row, token);
        }
        ui.tools(false);
    }

    void displayed(FloatingControls.Marker m) {
        if (!foreground()) { invalidate(); return; }
        try {
            call(request("displayed").put("visible", new JSONArray().put(m.data.getInt("token"))), result -> {});
        } catch (JSONException invalid) { invalidate(); }
    }

    void action(FloatingControls.Marker marker, String op) {
        try {
            if (!foreground() || !marker.current()) { invalidate(); return; }
            JSONObject input = request(op).put("token", marker.data.getInt("token"));
            if ("reject".equals(op)) input.put("text", marker.row.text);
            call(input, result -> {
                if (!marker.current()) { invalidate(); return; }
                if ("toggle".equals(op)) {
                    marker.flipped = result.optBoolean("original");
                    marker.paint();
                    ui.strip(marker);
                } else if ("explain".equals(op)) ui.explain(marker, result);
                else if ("master".equals(op) || "reject".equals(op)) ui.removeMatch(marker, "master".equals(op));
            });
        } catch (RuntimeException | JSONException gone) { invalidate(); }
    }

    void undo() {
        ui.close();
        call(request("undo"), result -> scan());
    }

    void openReader() {
        if (!foreground() || page == null) { invalidate(); return; }
        try {
            String text = page.article();
            invalidate();
            if (text.isEmpty()) return;
            Intent intent = new Intent(this, ReaderActivity.class).setAction(Intent.ACTION_SEND)
                .setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS);
            startActivity(intent);
        } catch (RuntimeException unavailable) {
            invalidate();
            message("Select and share the passage directly to Yomu.");
        }
    }

    void pause(boolean all) {
        if (app == null) return;
        prefs.edit().putBoolean(all ? "active" : app, false).apply();
        message("Paused. Resume in Yomu → Settings → Apps & sites.");
    }

    private JSONObject request(String op) {
        try { return new JSONObject().put("op", op).put("app", app); }
        catch (JSONException impossible) { throw new IllegalArgumentException(impossible); }
    }

    private interface Reply { void accept(JSONObject value) throws JSONException; }

    private void call(JSONObject command, Reply reply) {
        if (!foreground()) { invalidate(); return; }
        int ticket = generation;
        // The only dynamic input is JSON from JSONObject, parsed as data. No host scripting.
        String script = "window.yomuOverlay(JSON.parse(" + JSONObject.quote(command.toString()) + "))";
        engine.evaluateJavascript(script, json -> {
            if (ticket != generation) return;
            if (!foreground()) { invalidate(); return; }
            try {
                JSONObject result = new JSONObject(json);
                if (result.optBoolean("storageError")) {
                    message("Could not save. Previous data kept. Tap the word to try again.");
                    ui.close();
                } else if (!result.optBoolean("ok")) invalidate();
                else reply.accept(result);
            } catch (JSONException | RuntimeException stale) { invalidate(); }
        });
    }

    private void message(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    @Override public void onInterrupt() { invalidate(); }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        String previous = app;
        int source = window;
        invalidate();
        if (previous != null) {
            app = previous;
            window = source;
            main.postDelayed(this::begin, 480);
        }
    }

    private void destroyEngine() {
        ready = false;
        if (engine != null) engine.destroy();
        engine = null;
    }

    @Override public void onDestroy() {
        connected = false;
        registered.clear();
        if (prefs != null) prefs.unregisterOnSharedPreferenceChangeListener(this);
        invalidate();
        destroyEngine();
        super.onDestroy();
    }
}
