package org.yomu.fixture.news;

import android.app.Activity;
import android.graphics.RectF;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.InputType;
import android.text.Layout;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Collections;

/** Standalone debug source for manual inspection of the real Android service. */
public final class TestArticles extends Activity {
    private boolean changed, geometry = true;
    private LinearLayout buttons, articles;

    private final class Paragraph extends TextView {
        final int position;
        Paragraph(int position) {
            super(TestArticles.this);
            this.position = position;
            setTextSize(20);
            setPadding(32, 18, 32, 18);
            setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            update();
        }

        void update() {
            if (position < 2) setText("I made it in time!");
            else if (position == 2) setText("我一路跑到月台。趕上了！上車後才發現，方向反了。");
            else setText(changed ? "The coffee." : "The hospital.");
        }

        @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
            super.onInitializeAccessibilityNodeInfo(info);
            info.setClassName("android.widget.TextView");
            if (Build.VERSION.SDK_INT >= 33) info.setUniqueId("sample-" + position);
            info.setAvailableExtraData(geometry
                ? Collections.singletonList(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY)
                : Collections.emptyList());
        }

        @Override public void addExtraDataToAccessibilityNodeInfo(AccessibilityNodeInfo info, String key, Bundle args) {
            if (!geometry || !AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY.equals(key)) return;
            int start = args.getInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX, -1);
            int count = args.getInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH, 0);
            Layout layout = getLayout();
            if (start < 0 || count <= 0 || count > getText().length() - start || layout == null) return;
            RectF[] boxes = new RectF[count];
            int[] at = new int[2];
            getLocationOnScreen(at);
            for (int i = 0; i < count; i++) {
                int offset = start + i, line = layout.getLineForOffset(offset);
                float left = at[0] + getTotalPaddingLeft() + layout.getPrimaryHorizontal(offset);
                float width = getPaint().measureText(getText().toString(), offset, offset + 1);
                int y = at[1] + getTotalPaddingTop();
                boxes[i] = new RectF(left, y + layout.getLineTop(line), left + width, y + layout.getLineBottom(line));
            }
            info.getExtras().putParcelableArray(key, boxes);
        }
    }

    private void button(String label, View.OnClickListener action) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(label);
        button.setOnClickListener(action);
        buttons.addView(button);
    }

    private void update() {
        for (int i = 0; i < articles.getChildCount(); i++) ((Paragraph)articles.getChildAt(i)).update();
    }

    private ScrollView view;
    private long until;
    private final Runnable exercise = new Runnable() {
        @Override public void run() {
            if (SystemClock.elapsedRealtime() >= until) return;
            int destination = view.getScrollY() + Math.max(1, view.getHeight() / 2);
            if (!view.canScrollVertically(1)) destination = 0;
            view.smoothScrollTo(0, destination);
            view.postDelayed(this, 3000);
        }
    };

    private void schedule() {
        view.removeCallbacks(exercise);
        int seconds = getIntent().getIntExtra("exercise_seconds", 0);
        if (seconds < 5 || seconds > 180) return;
        view.scrollTo(0, 0);
        until = SystemClock.elapsedRealtime() + seconds * 1000L;
        view.postDelayed(exercise, 3000);
    }

    @Override protected void onPause() {
        view.removeCallbacks(exercise);
        super.onPause();
    }

    @Override protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        schedule();
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        HorizontalScrollView controls = new HorizontalScrollView(this);
        buttons = new LinearLayout(this);
        controls.addView(buttons);
        page.addView(controls);
        EditText field = new EditText(this);
        field.setHint("Test field · leave empty");
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        field.setShowSoftInputOnFocus(false);
        field.setVisibility(View.GONE);
        page.addView(field);
        articles = new LinearLayout(this);
        articles.setOrientation(LinearLayout.VERTICAL);
        for (int i = 0; i < 50; i++) articles.addView(new Paragraph(i));
        ScrollView scroll = new ScrollView(this);
        scroll.addView(articles);
        page.addView(scroll, -1, -1);
        button("Change words", v -> { changed = !changed; update(); });
        button("Test field", v -> field.setVisibility(field.isShown() ? View.GONE : View.VISIBLE));
        button("Toggle positions", v -> { geometry = !geometry; update(); });
        button("Top", v -> scroll.smoothScrollTo(0, 0));
        setContentView(page);
        view = scroll;
        schedule();
    }
}
