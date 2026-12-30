package app.yomu.reader.debug;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.text.InputType;
import android.text.TextUtils;
import android.widget.AdapterView;
import android.widget.CheckBox;
import android.widget.EditText;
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
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** No installed-app enumeration. The service accepts only an explicit subset of reading apps. */
public final class OverlaySettingsActivity extends Activity {
    private static final String[][] SOURCES = {
        {"Wikipedia", "org.wikipedia"},
        {"Feedly", "com.devhd.feedly"},
        {"NewsBlur", "com.newsblur"},
        {"Inoreader", "com.innologica.inoreader"},
        {"ReadEra", "org.readera"},
        {"Moon+ Reader", "com.flyersoft.moonreader"},
        {"FBReader", "org.geometerplus.zlibrary.ui.android"},
        {"Cool Reader", "org.coolreader"},
        {"Google Play Books", "com.google.android.apps.books"},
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
    static final String[] PROFILE_KEYS = {
        "mode", "language", "explain", "register", "density", "kinds", "min", "max", "limit", "finite", "topics"
    };
    private static final String[] TOPICS = {"Travel", "Daily life", "Food", "Nature", "Work", "Conversation", "Culture"};
    private static final String[] LEVELS = {"N5", "N4", "N3", "N2", "N1"};
    private static final String INHERIT = "Use reader setting";
    private boolean dark;
    private int blue, muted;
    private LinearLayout page;
    private SharedPreferences options;
    private TextView status;
    private Switch enabled;

    static SharedPreferences options(Context context) {
        return context.getSharedPreferences("reading-overlay-v1", Context.MODE_PRIVATE);
    }

    private static Set<String> custom(SharedPreferences prefs) {
        Set<String> names = new HashSet<>(prefs.getStringSet("custom", Collections.emptySet()));
        names.removeIf(name -> !OverlayPolicy.readingPackage(name));
        for (String[] source : SOURCES) names.remove(source[1]);
        return names;
    }

    private static boolean active(SharedPreferences prefs, String pkg) {
        return prefs.getBoolean(pkg, false) && !prefs.getBoolean(pkg + ":paused", false);
    }

    static String[] approved(SharedPreferences prefs) {
        ArrayList<String> apps = new ArrayList<>();
        if (prefs.getBoolean("active", false)) {
            for (String[] source : SOURCES) {
                if (active(prefs, source[1])) apps.add(source[1]);
            }
            for (String pkg : custom(prefs)) if (active(prefs, pkg)) apps.add(pkg);
        }
        return apps.toArray(new String[0]);
    }

    static boolean allowed(SharedPreferences prefs, String app) {
        if (!prefs.getBoolean("active", false) || !active(prefs, app)) return false;
        for (String[] source : SOURCES) if (source[1].equals(app)) return true;
        return custom(prefs).contains(app);
    }

    @Override protected void onCreate(Bundle state) {
        dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        if (dark) setTheme(android.R.style.Theme_Material_NoActionBar);
        blue = dark ? 0xffa6c8ff : 0xff2158d6;
        muted = dark ? 0xffc4cede : 0xff465874;
        super.onCreate(state);
        options = options(this);
        ScrollView scroll = new ScrollView(this);
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(22), dp(18), dp(22), dp(28));
        page.setBackgroundColor(dark ? 0xff111927 : 0xffffffff);
        scroll.addView(page);
        setContentView(scroll);
        action("‹   Back to Yomu", v -> finish());
        text("Android overlay", 27, true);
        text("Yomu uses Android Accessibility to read visible article text and its screen positions in "
            + "the apps you choose. It places Japanese words over the original without modifying the app. "
            + "When character positions are unavailable, you can open a separate reader.", 15, false);
        text("Content stays in memory on this device. Only preferences and learning records are saved. "
            + "Yomu cannot reliably identify every sensitive screen. Choose only apps you use for public "
            + "reading. Pause before private activity. The overlay never captures screenshots, types, taps or sends text online.", 15, false);
        if (getPackageName().startsWith("app.yomu.reader.network"))
            text("Yomu online can access the network in its separate reader when you choose to download "
                + "a model or approve a cloud service. The overlay stays offline.", 14, false);
        text("Automatic overlays use the dictionary by default. Under Translation & tutor, choose an installed "
            + "model to check visible words on this device. Unverified words stay in the original language. "
            + "Battery saver or heat switches back to the dictionary.", 14, false);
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
        text("All sources start off. Switch a source off to exclude it. Profiles override defaults even "
            + "after pausing. Yomu never lists installed apps. Support depends on the accessible text "
            + "and layout each source supplies.", 14, false);
        for (String[] source : SOURCES) sourceRow(source);
        ArrayList<String> names = new ArrayList<>(custom(options));
        Collections.sort(names);
        for (String pkg : names) {
            sourceRow(new String[]{pkg, pkg});
            action("Remove " + pkg, v -> {
                Set<String> remaining = custom(options);
                remaining.remove(pkg);
                SharedPreferences.Editor edit = options.edit().putStringSet("custom", remaining)
                    .remove(pkg).remove(pkg + ":paused");
                reset(edit, pkg + ":").apply();
                recreate();
            });
        }
        action("Add a public reading app", v -> addSource());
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

    private void sourceRow(String[] source) {
        String pkg = source[1];
        LinearLayout group = new LinearLayout(this);
        group.setGravity(Gravity.CENTER_VERTICAL);
        Switch row = toggle(source[0], pkg);
        row.setContentDescription(source[0] + " · " + pkg);
        page.removeView(row);
        group.addView(row, new LinearLayout.LayoutParams(0, -2, 1));
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setAllCaps(false);
        button.setTextColor(blue);
        button.setText("Profile");
        button.setContentDescription("Profile for " + source[0]);
        button.setOnClickListener(v -> profile(source));
        group.addView(button);
        page.addView(group);
        if (options.getBoolean(pkg + ":paused", false)) {
            Button resume = action(source[0] + " paused · Resume", v -> {
                options.edit().remove(pkg + ":paused").apply();
                v.setVisibility(View.GONE);
                updateStatus();
            });
            row.setOnCheckedChangeListener((v, checked) -> {
                options.edit().remove(pkg + ":paused").putBoolean(pkg, checked).apply();
                resume.setVisibility(View.GONE);
                updateStatus();
            });
        }
    }

    private void addSource() {
        EditText input = new EditText(this);
        input.setHint("org.example.news");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setSingleLine();
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("Add a public reading app")
            .setMessage("Enter its exact Android package name from the store URL after id=. Only reading, news, "
                + "feed or book packages are eligible. Check the publisher and use only public content. "
                + "The new switch stays off until you enable it.")
            .setView(input).setNegativeButton("Cancel", null).setPositiveButton("Add", null).show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String name = input.getText().toString().trim();
            for (String[] source : SOURCES) if (name.equals(source[1])) {
                input.setError("Already listed as " + source[0]);
                return;
            }
            if (!OverlayPolicy.readingPackage(name)) {
                input.setError("Unsupported package. Share a passage into Yomu instead.");
                return;
            }
            Set<String> names = custom(options);
            if (!names.add(name)) {
                input.setError("Already on your list");
                return;
            }
            options.edit().putStringSet("custom", names).putBoolean(name, false).apply();
            dialog.dismiss();
            recreate();
        });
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
        caption.setTextColor(muted);
        caption.setPadding(0, dp(12), 0, dp(3));
        layout.addView(caption);
        Spinner spinner = new Spinner(this);
        spinner.setContentDescription(label);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, choices);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);
        spinner.setSelection(Math.max(0, adapter.getPosition(current)));
        spinner.setMinimumHeight(dp(48));
        layout.addView(spinner, -1, -2);
        return spinner;
    }

    private void onChoice(Spinner spinner, Runnable change) {
        change.run();
        spinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                change.run();
            }
            @Override public void onNothingSelected(AdapterView<?> parent) { }
        });
    }

    private LinearLayout section(LinearLayout content) {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        content.addView(layout);
        return layout;
    }

    private SharedPreferences.Editor reset(SharedPreferences.Editor edit, String prefix) {
        for (String key : PROFILE_KEYS) edit.remove(prefix + key);
        return edit;
    }

    private void profile(String[] app) {
        String prefix = app[1] + ":";
        ScrollView scroll = new ScrollView(this);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(22), 0, dp(22), dp(8));
        scroll.addView(content);
        Spinner mode = option(content, "When to read", new String[]{"Use overlay setting", "Tap to read", "Automatic"},
            options.getString(prefix+"mode", ""));
        Spinner language = option(content, "Read from", new String[]{INHERIT, "English", "Traditional Chinese"},
            options.getString(prefix+"language", INHERIT));
        Spinner explain = option(content, "Explain in", new String[]{INHERIT, "Source language", "English", "Traditional Chinese"},
            options.getString(prefix+"explain", INHERIT));
        Spinner difficulty = option(content, "Difficulty", new String[]{INHERIT, "Custom range"},
            options.contains(prefix+"min") ? "Custom range" : INHERIT);
        LinearLayout range = section(content);
        Spinner min = option(range, "From", LEVELS, options.getString(prefix+"min", "N5"));
        Spinner max = option(range, "Through", LEVELS, options.getString(prefix+"max", "N1"));
        onChoice(difficulty, () -> range.setVisibility(difficulty.getSelectedItemPosition() == 0 ? View.GONE : View.VISIBLE));
        onChoice(min, () -> {
            if (min.getSelectedItemPosition() > max.getSelectedItemPosition()) max.setSelection(min.getSelectedItemPosition());
        });
        onChoice(max, () -> {
            if (max.getSelectedItemPosition() < min.getSelectedItemPosition()) min.setSelection(max.getSelectedItemPosition());
        });
        Spinner register = option(content, "Register", new String[]{INHERIT, "Casual", "Neutral", "Polite", "Formal"},
            options.getString(prefix+"register", INHERIT));
        String[] values = new String[27];
        values[0] = INHERIT;
        for (int i=1; i<values.length; i++) values[i] = (i+4)+"%";
        Spinner density = option(content, "Replacement density", values, options.getString(prefix+"density", INHERIT));
        Spinner length = option(content, "Allowed lengths", new String[]{INHERIT, "Words", "Expressions", "Clauses",
            "Words and expressions", "Words and clauses", "Expressions and clauses", "All lengths"},
            options.getString(prefix+"kinds", INHERIT));
        String limit = options.getString(prefix+"limit", "");
        Spinner policy = option(content, "Unfamiliar sentences per post", new String[]{INHERIT, "Custom limit", "No limit"},
            limit.isEmpty() ? INHERIT : "No limit".equals(limit) ? limit : "Custom limit");
        EditText finite = new EditText(this);
        finite.setInputType(InputType.TYPE_CLASS_NUMBER);
        finite.setContentDescription("Maximum unfamiliar sentences");
        finite.setText(options.getString(prefix+"finite", "2"));
        content.addView(finite);
        onChoice(policy, () -> finite.setVisibility(policy.getSelectedItemPosition() == 1 ? View.VISIBLE : View.GONE));
        String selected = options.getString(prefix+"topics", "");
        Spinner interest = option(content, "Preferred topics", new String[]{INHERIT, "Choose topics"},
            selected.isEmpty() ? INHERIT : "Choose topics");
        LinearLayout topics = section(content);
        CheckBox[] choices = new CheckBox[TOPICS.length];
        for (int i = 0; i < choices.length; i++) {
            choices[i] = new CheckBox(this);
            choices[i].setText(TOPICS[i]);
            choices[i].setMinHeight(dp(44));
            choices[i].setChecked(("," + selected + ",").contains("," + TOPICS[i] + ","));
            topics.addView(choices[i]);
        }
        onChoice(interest, () -> topics.setVisibility(interest.getSelectedItemPosition() == 0 ? View.GONE : View.VISIBLE));
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle(app[0] + " overlay")
            .setView(scroll)
            .setNegativeButton("Cancel", null)
            .setNeutralButton("Reset", (dlg,w) -> reset(options.edit(), prefix).apply())
            .setPositiveButton("Save", null).show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            SharedPreferences.Editor edit = reset(options.edit(), prefix);
            String[] keys = {"mode", "language", "explain", "register", "density", "kinds"};
            Spinner[] basic = {mode, language, explain, register, density, length};
            for (int i = 0; i < keys.length; i++) {
                if (basic[i].getSelectedItemPosition() > 0) edit.putString(prefix+keys[i], basic[i].getSelectedItem().toString());
            }
            if (difficulty.getSelectedItemPosition() > 0) {
                edit.putString(prefix+"min", min.getSelectedItem().toString());
                edit.putString(prefix+"max", max.getSelectedItem().toString());
            }
            long number = 0;
            try { number = Long.parseLong(finite.getText().toString().trim()); }
            catch (NumberFormatException ignored) { }
            if (number > 0 && number <= 9007199254740991L) edit.putString(prefix+"finite", Long.toString(number));
            else if (policy.getSelectedItemPosition() == 1) {
                finite.setError("Use a whole number from 1 to 9007199254740991");
                finite.requestFocus();
                return;
            } else if (options.contains(prefix+"finite")) edit.putString(prefix+"finite", options.getString(prefix+"finite", "2"));
            if (policy.getSelectedItemPosition() > 0)
                edit.putString(prefix+"limit", policy.getSelectedItemPosition() == 1 ? Long.toString(number) : "No limit");
            if (interest.getSelectedItemPosition() > 0) {
                ArrayList<String> chosen = new ArrayList<>();
                for (int i=0; i<choices.length; i++) if (choices[i].isChecked()) chosen.add(TOPICS[i]);
                edit.putString(prefix+"topics", chosen.isEmpty() ? "None" : TextUtils.join(",", chosen));
            }
            edit.apply();
            dialog.dismiss();
        });
    }

    private int dp(int value) { return Math.round(getResources().getDisplayMetrics().density * value); }

    private TextView text(String label, int size, boolean bold) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextSize(size);
        t.setLineSpacing(dp(2), 1);
        t.setTextColor(bold ? (dark ? 0xfff3f6fd : 0xff19243a) : muted);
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

    private Button action(String label, View.OnClickListener listener) {
        Button b = new Button(this, null, android.R.attr.borderlessButtonStyle);
        b.setAllCaps(false);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        b.setTextColor(blue);
        b.setText(label);
        b.setOnClickListener(listener);
        page.addView(b);
        return b;
    }
}
