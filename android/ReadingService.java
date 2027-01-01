package app.yomu.reader.debug;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.KeyguardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Point;
import android.graphics.Rect;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityWindowInfo;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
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
    private boolean ready, engineFailed, economy, pending, planning, low, hot;
    private final List<VisibleText.Row> verifying = new ArrayList<>();
    private int revisionIndex;
    private BatteryManager charge;
    private String battery = "auto";
    private int generation, window = -1;
    private String app;
    private VisibleText page;
    private PowerManager power;
    private KeyguardManager keyguard;
    private final Runnable releaseIdle = () -> {
        if (app == null) destroyEngine();
    };

    @Override protected void onServiceConnected() {
        super.onServiceConnected();
        registered = new WeakReference<>(this);
        connected = true;
        power = getSystemService(PowerManager.class);
        charge = getSystemService(BatteryManager.class);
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
        engineFailed = false;
        if (approved.length == 0) destroyEngine();
    }

    // Merely granting permission should not keep a second WebView and its
    // dictionary resident. The first approved window event starts the engine.
    private void ensureEngine() {
        if (engine == null && !engineFailed) {
            try {
                engine = LocalPage.make(this, new LocalPage() {
                    @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                        if (view != engine) return true;
                        // Invalidate without sending a clear request to a dead
                        // renderer. Only a new approved event may start another.
                        destroyEngine();
                        invalidate();
                        engineFailed = detail.didCrash();
                        if (engineFailed) message("Overlay stopped. Toggle the app in overlay settings to retry.");
                        return true;
                    }

                    @Override public void onPageFinished(WebView view, String url) {
                        if (view == engine && BASE.equals(url) && !ready) {
                            ready = true;
                            if (app != null) main.postDelayed(ReadingService.this::begin, 245);
                        }
                    }
                });
                engine.loadDataWithBaseURL(LocalPage.BASE, LocalPage.html(this, "overlay.html"),
                    "text/html", "UTF-8", LocalPage.BASE);
            } catch (RuntimeException | IOException unavailable) {
                destroyEngine();
                engineFailed = true;
                message("Overlay unavailable. Use Share to read text in Yomu.");
            }
        }
    }

    @Override public void onSharedPreferenceChanged(SharedPreferences p, String key) {
        if (connected) configure();
    }

    private boolean lowPower() {
        int percent = charge == null ? -1 : charge.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        return power.isPowerSaveMode() || (percent >= 0 && percent <= 20 && !charge.isCharging());
    }

    private boolean thermal() {
        return Build.VERSION.SDK_INT >= 29 && power.getCurrentThermalStatus() >= PowerManager.THERMAL_STATUS_MODERATE;
    }

    boolean checking() { return pending; }

    private void refreshPower() {
        hot = thermal();
        low = lowPower();
        economy = hot || "on".equals(battery) || "auto".equals(battery) && low;
    }

    private boolean automatic() {
        String mode = prefs.getString(app + ":mode", "");
        if ("Automatic".equals(mode)) return true;
        if ("Tap to read".equals(mode)) return false;
        return prefs.getBoolean("auto", false);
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
    boolean foreground() {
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

    private void stopChecks(boolean purge) {
        verifying.clear();
        pending = planning = false;
        // Cancellation cannot use call(), which requires a live, approved window.
        // Do not send any host data after lock, pause, app switch or revocation.
        if (ready && engine != null) {
            try {
                engine.evaluateJavascript("window.yomuOverlay({op:'clear',purge:" + purge + "})", null);
            } catch (RuntimeException gone) { destroyEngine(); }
        }
    }

    private void invalidate() { invalidate(true); }

    private void invalidate(boolean purge) {
        generation++;
        stopChecks(purge);
        main.removeCallbacksAndMessages(null);
        if (ui != null) ui.clear();
        if (page != null) page.close();
        page = null;
        app = null;
        window = -1;
        if (connected && engine != null && purge) main.postDelayed(releaseIdle, 120_000);
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        if (!connected || event == null) return;
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOWS_CHANGED) {
            if (ready && app != null && !foreground()) invalidate();
            return;
        }
        // Do not access event text, source nodes, input edits or code fields here.
        CharSequence pkg = event.getPackageName();
        if (pkg == null || !OverlaySettingsActivity.allowed(prefs, pkg.toString())) return;
        if (!power.isInteractive() || keyguard.isKeyguardLocked()) { invalidate(); return; }
        ensureEngine();
        if (engine == null) return;
        boolean sameWindow = pkg.toString().equals(app) && window == event.getWindowId();
        invalidate(!sameWindow);
        main.removeCallbacks(releaseIdle);
        app = pkg.toString();
        window = event.getWindowId();
        // Each reflow, scroll or window switch cancels all previous work.
        if (ready) main.postDelayed(this::begin, economy ? 580 : 245);
    }

    private final Runnable watch = new Runnable() {
        private int tick;
        @Override public void run() {
            if (!foreground()) { invalidate(); return; }
            // Validate one more node per tick while model work is pending. An unseen
            // source revision must invalidate pending work even with no label drawn.
            try {
                if (++tick % 3 == 0 && !ui.validMarker()) { invalidate(); return; }
                if (pending && !verifying.isEmpty()) {
                    revisionIndex = (revisionIndex + 1) % verifying.size();
                    if (!verifying.get(revisionIndex).same()) { invalidate(); return; }
                }
                if (!planning && tick % (pending ? 3 : 8) == 0) {
                    boolean before = economy;
                    refreshPower();
                    if (before != economy && automatic() && page != null) {
                        stopChecks(true);
                        scan();
                    } else call(request("sync"), result -> {
                        if (result.optBoolean("dirty")) {
                            generation++;
                            ui.clear();
                            if (page != null) page.close();
                            page = null;
                            stopChecks(true);
                            status(automatic());
                        } else if (result.optBoolean("modelReady") && !ui.interacting()) {
                            // Start with a fresh tree and repeat the character geometry check.
                            // A model completion alone never authorizes drawing or a lookup.
                            if (automatic() && page != null) scan();
                            else stopChecks(true);
                        }
                    });
                }
            } catch (RuntimeException stale) { invalidate(); return; }
            main.postDelayed(this, economy ? 250 : 125);
        }
    };

    private void begin() {
        if (!foreground()) { invalidate(); return; }
        main.post(watch);
        status(automatic());
    }

    private void status(boolean read) {
        call(request("status"), result -> {
            ui.appearance(result);
            battery = result.optString("battery", "auto");
            refreshPower();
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
        for (String name : OverlaySettingsActivity.PROFILE_KEYS) {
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
                if (!automatic()) message("No eligible article text. Select and share a passage.");
                invalidate();
                return;
            }
            planning = true;
            pending = false;
            verifying.clear();
            refreshPower();
            JSONObject command = request("plan").put("rows", page.payload()).put("profile", overrides())
                .put("auto", automatic()).put("low", low).put("hot", hot);
            call(command, result -> {
                JSONArray probes = result.optJSONArray("probes");
                if (probes == null) { render(result); return; }
                ui.appearance(result);
                List<Rect> occupied = new ArrayList<>();
                JSONArray placed = new JSONArray();
                VisibleText.Row previous = null;
                for (int i = 0; i < probes.length() && placed.length() < 8; i++) {
                    JSONObject probe = probes.getJSONObject(i);
                    VisibleText.Row row = page.rows.get(probe.getInt("index"));
                    if (row != previous && !row.same()) { invalidate(); return; }
                    previous = row;
                    if (ui.canPlace(row, probe, occupied)) {
                        placed.put(probe.getString("scope"));
                        if (!verifying.contains(row)) verifying.add(row);
                    }
                }
                refreshPower();
                call(command.put("confirmed", placed).put("hot", hot).put("low", low), this::render);
            });
        } catch (RuntimeException | JSONException stale) { invalidate(); }
    }

    private void render(JSONObject result) throws JSONException {
        planning = false;
        pending = result.optInt("pending") > 0;
        if (!pending) verifying.clear();
        economy = result.optBoolean("battery");
        ui.appearance(result);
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

    void speed(FloatingControls.Marker marker, float rate) {
        if (!foreground() || !marker.current()) { invalidate(); return; }
        try {
            call(request("speed").put("token", marker.data.getInt("token")).put("speed", rate), result -> {});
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
                    ui.strip(marker, (float)result.optDouble("speed", 1));
                } else if ("explain".equals(op)) ui.explain(marker, result);
                else if ("save".equals(op)) message("Saved to vocabulary");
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
        if (all) prefs.edit().putBoolean("active", false).apply();
        else prefs.edit().putBoolean(app + ":paused", true).apply();
        message("Paused. Resume in Yomu → Settings → Apps & sites.");
    }

    void pauseEverywhere() {
        call(request("pause"), result -> {
            invalidate();
            message("Paused everywhere. Resume in Yomu → Settings → Apps & sites.");
        });
    }

    private JSONObject request(String op) {
        try { return new JSONObject().put("op", op).put("app", app); }
        catch (JSONException impossible) { throw new IllegalArgumentException(impossible); }
    }

    private interface Reply { void accept(JSONObject value) throws JSONException; }

    private void call(JSONObject command, Reply reply) {
        if (!ready || engine == null || !foreground()) { invalidate(); return; }
        int ticket = generation;
        // The only dynamic input is JSON from JSONObject, parsed as data. No host scripting.
        String script = "window.yomuOverlay(JSON.parse(" + JSONObject.quote(command.toString()) + "))";
        engine.evaluateJavascript(script, json -> {
            if (ticket != generation) return;
            if (!foreground()) { invalidate(); return; }
            try {
                JSONObject result = new JSONObject(json);
                if (result.optBoolean("storageError")) {
                    if (planning) invalidate();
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

    @Override public boolean onUnbind(Intent intent) {
        connected = false;
        invalidate();
        destroyEngine();
        if (prefs != null) prefs.unregisterOnSharedPreferenceChangeListener(this);
        return super.onUnbind(intent);
    }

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
        main.removeCallbacks(releaseIdle);
        ready = false;
        WebView previous = engine;
        engine = null;
        if (previous != null) previous.destroy();
    }

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (app == null && level >= TRIM_MEMORY_RUNNING_LOW) destroyEngine();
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
