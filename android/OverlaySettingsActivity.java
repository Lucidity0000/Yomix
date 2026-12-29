package app.yomu.reader.debug;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.Spinner;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;

/** No installed-app enumeration. The service accepts only an explicit subset of reading apps. */
public final class OverlaySettingsActivity extends Activity {
    private static final String[][] SOURCES = {
        {"Wikipedia", "org.wikipedia"},
        {"Feeder", "com.nononsenseapps.feeder"},
        {"Flym", "net.frju.flym"},
        {"Google News", "com.google.android.apps.magazines"},
        {"The Guardian", "com.guardian"},
        {"BBC News", "bbc.mobile.news.ww"},
        {"Associated Press", "mnn.Android"},
        {"NHK WORLD-JAPAN", "jp.or.nhk.nhkworld.tv"},
        {"Central News Agency · 中央社", "com.cna.android"},
        {"The New York Times", "com.nytimes.android"},
        {"Hacker News · Materialistic", "io.github.hidroh.materialistic"}
    };
    private LinearLayout page;
    private SharedPreferences options;
    private TextView status;
    private Switch enabled;

    static SharedPreferences options(Context context) {
        return context.getSharedPreferences("reading-overlay-v1", Context.MODE_PRIVATE);
    }

    static String[] approved(SharedPreferences prefs) {
        ArrayList<String> apps = new ArrayList<>();
        if (prefs.getBoolean("active", false)) {
            for (String[] source : SOURCES) {
                if (prefs.getBoolean(source[1], false)) apps.add(source[1]);
            }
        }
        return apps.toArray(new String[0]);
    }

    static boolean allowed(SharedPreferences prefs, String app) {
        for (String name : approved(prefs)) if (name.equals(app)) return true;
        return false;
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        options = options(this);
        ScrollView scroll = new ScrollView(this);
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(22), dp(18), dp(22), dp(28));
        page.setBackgroundColor(Color.WHITE);
        scroll.addView(page);
        setContentView(scroll);
        action("‹   Back to Yomu", v -> finish());
        text("Android overlay", 27, true);
        text("Yomu uses Android Accessibility to read visible article text and its screen positions in "
            + "the apps you choose. It places Japanese words over the original without modifying the app. "
            + "When character positions are unavailable, you can open a separate reader.", 15, false);
        text("Content stays in memory on this device. Only preferences and learning records are saved. "
            + "Yomu cannot reliably identify every sensitive screen. Choose only apps you use for public "
            + "reading. Pause before private activity. No screenshots, typing, taps or network access.", 15, false);
        enabled = toggle("Enable reading overlay", "active");
        enabled.setOnCheckedChangeListener((button, checked) -> {
            if (checked && !options.getBoolean("active", false)) {
                new AlertDialog.Builder(this)
                    .setTitle("Allow on-device reading?")
                    .setMessage("Allow Yomu to read visible text in each app you approve below and draw "
                        + "interactive Japanese translations. Android will also ask you to authorize the "
                        + "accessibility service. You can revoke access at any time.")
                    .setPositiveButton("I agree", (dialog, which) -> save("active", true))
                    .setNegativeButton("Cancel", (dialog, which) -> enabled.setChecked(false))
                    .setOnCancelListener(dialog -> enabled.setChecked(false)).show();
            } else save("active", checked);
        });
        status = text("", 14, true);
        action("Android accessibility settings", v -> {
            try { startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)); }
            catch (ActivityNotFoundException unavailable) {
                Toast.makeText(this, "Open Accessibility in Android Settings.", Toast.LENGTH_LONG).show();
            }
        });
        text("Enable Yomu reading overlay in Android Accessibility. Some devices or managed profiles "
            + "may disallow this service. You can always select and share text instead.", 14, false);
        toggle("Automatic replacements", "auto");
        text("Off by default. Tap the floating Yomu button to read the current view. When on, scrolling "
            + "automatically samples eligible visible paragraphs. The reader's language, difficulty, density, "
            + "limit and Too easy list apply. Turn off the overlay to pause every source.", 14, false);
        text("Approved reading apps", 21, true);
        text("All sources start off. This list is fixed for privacy and does not check which apps are installed. "
            + "Support depends on the accessible text and layout each app supplies.", 14, false);
        for (String[] source : SOURCES) {
            LinearLayout group = new LinearLayout(this);
            group.setGravity(Gravity.CENTER_VERTICAL);
            Switch row = toggle(source[0], source[1]);
            row.setContentDescription(source[0] + " · " + source[1]);
            page.removeView(row);
            group.addView(row, new LinearLayout.LayoutParams(0, -2, 1));
            Button profile = new Button(this, null, android.R.attr.borderlessButtonStyle);
            profile.setAllCaps(false);
            profile.setTextColor(0xff2158d6);
            profile.setText("Profile");
            profile.setContentDescription("Profile for " + source[0]);
            profile.setOnClickListener(v -> profile(source));
            group.addView(profile);
            page.addView(group);

        }
        action("Disconnect and clear app choices", v -> new AlertDialog.Builder(this)
            .setTitle("Disconnect the overlay?")
            .setMessage("Remove all app choices and profiles, and turn off the connected accessibility service. "
                + "Your vocabulary and learning history stay intact.")
            .setPositiveButton("Disconnect", (dialog, which) -> {
                options.edit().clear().apply();
                ReadingService.disconnect();
                recreate();
            })
            .setNegativeButton("Cancel", null).show());
        text("You can also turn off the Yomu service directly in Android settings.", 14, false);
    }

    @Override protected void onResume() {
        super.onResume();
        updateStatus();
    }

    private void save(String key, boolean value) {
        options.edit().putBoolean(key, value).apply();
        updateStatus();
    }

    private void updateStatus() {
        if (status == null) return;
        int n = approved(options).length;
        String summary = !options.getBoolean("active", false) ? "Overlay off"
            : n == 0 ? "Select a reading app below"
            : (ReadingService.connected ? "Service connected" : "Service disconnected") + " · " + n + " selected";
        status.setText(summary);
    }

    private Spinner option(LinearLayout layout, String label, String[] choices, String current) {
        TextView caption = new TextView(this);
        caption.setText(label);
        caption.setTextColor(0xff536278);
        caption.setPadding(0, dp(12), 0, dp(3));
        layout.addView(caption);
        Spinner spinner = new Spinner(this);
        spinner.setContentDescription(label);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, choices);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);
        spinner.setSelection(Math.max(0, adapter.getPosition(current)));
        layout.addView(spinner, -1, dp(48));
        return spinner;
    }

    private void profile(String[] app) {
        String prefix = app[1] + ":";
        ScrollView scroll = new ScrollView(this);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(22), 0, dp(22), dp(8));
        scroll.addView(content);
        String inherit = "Use reader setting";
        Spinner language = option(content, "Read from", new String[]{inherit, "English", "Traditional Chinese"},
            options.getString(prefix+"language", inherit));
        Spinner register = option(content, "Register", new String[]{inherit, "Casual", "Neutral", "Polite", "Formal"},
            options.getString(prefix+"register", inherit));
        String[] values = new String[27];
        values[0] = inherit;
        for (int i=1; i<values.length; i++) values[i] = (i+4)+"%";
        Spinner density = option(content, "Replacement density", values, options.getString(prefix+"density", inherit));
        Spinner length = option(content, "Allowed lengths", new String[]{inherit, "Words", "Expressions",
            "Words and expressions", "All lengths"}, options.getString(prefix+"kinds", inherit));
        new AlertDialog.Builder(this)
            .setTitle(app[0] + " overlay")
            .setView(scroll)
            .setNegativeButton("Cancel", null)
            .setNeutralButton("Use reader", (dlg,w) -> options.edit().remove(prefix+"language")
                .remove(prefix+"register").remove(prefix+"density").remove(prefix+"kinds").apply())
            .setPositiveButton("Save", (dlg,w) -> options.edit()
                .putString(prefix+"language", language.getSelectedItem().toString())
                .putString(prefix+"register", register.getSelectedItem().toString())
                .putString(prefix+"density", density.getSelectedItem().toString())
                .putString(prefix+"kinds", length.getSelectedItem().toString()).apply()).show();
    }

    private int dp(int value) { return Math.round(getResources().getDisplayMetrics().density * value); }

    private TextView text(String label, int size, boolean bold) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextSize(size);
        t.setLineSpacing(dp(2), 1);
        t.setTextColor(bold ? 0xff19243a : 0xff465874);
        if (bold) t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(bold ? 15 : 8), 0, dp(5));
        page.addView(t);
        return t;
    }

    private Switch toggle(String label, String key) {
        Switch s = new Switch(this);
        s.setText(label);
        s.setTextSize(16);
        s.setMinHeight(dp(52));
        s.setChecked(options.getBoolean(key, false));
        s.setOnCheckedChangeListener((button, value) -> save(key, value));
        page.addView(s);
        return s;
    }

    private void action(String label, View.OnClickListener listener) {
        Button b = new Button(this, null, android.R.attr.borderlessButtonStyle);
        b.setAllCaps(false);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        b.setTextColor(0xff2158d6);
        b.setText(label);
        b.setOnClickListener(listener);
        page.addView(b);
    }
}
