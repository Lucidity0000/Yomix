package app.yomu.reader.debug;

import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.text.Spanned;
import android.text.style.ClickableSpan;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Short-lived revision of fully visible article text and its original accessibility nodes. */
final class VisibleText {
    private static final int NODE_CAP = 360;
    private static final int TEXT_CAP = 12000;

    static final class Row {
        final AccessibilityNodeInfo node;
        final String text, id, unit;
        final Rect bounds;
        private final String packageName;
        final int window;

        Row(AccessibilityNodeInfo node, String text, String pkg, Anchor anchor, String section) {
            this.node = node;
            this.text = text;
            this.id = anchor.id;
            this.unit = anchor.item != null ? anchor.item : section;
            this.packageName = pkg;
            window = node.getWindowId();
            bounds = new Rect();
            node.getBoundsInScreen(bounds);
        }

        boolean same() {
            if (!node.refresh() || !eligible(node, packageName, window)) return false;
            Rect current = new Rect();
            node.getBoundsInScreen(current);
            CharSequence latest = node.getText();
            return current.equals(bounds) && latest != null && text.contentEquals(latest);
        }

        /** Never estimate glyph locations from a paragraph's bounds. */
        @SuppressWarnings("deprecation")
        Rect span(int start, int end) {
            if (start < 0 || start >= end || end > text.length() || end - start > 100
                || !node.getAvailableExtraData().contains(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY))
                return null;
            Bundle args = new Bundle();
            args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX, start);
            args.putInt(AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH, end - start);
            String key = AccessibilityNodeInfo.EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY;
            if (!node.refreshWithExtraData(key, args)) return null;
            Parcelable[] boxes = node.getExtras().getParcelableArray(key);
            if (boxes == null || boxes.length != end - start) return null;
            OverlayPolicy.Line line = new OverlayPolicy.Line();
            for (Parcelable item : boxes) {
                if (!(item instanceof RectF)) return null;
                RectF b = (RectF)item;
                if (!line.add(b.left, b.top, b.right, b.bottom)) return null;
            }
            Rect result = new Rect(line.left(), line.top(), line.right(), line.bottom());
            return bounds.contains(result) && same() ? result : null;
        }
    }

    /** App-supplied identities survive scrolling even when a RecyclerView reuses its physical views. */
    private static final class Anchor {
        final String id, item, path;
        Anchor(AccessibilityNodeInfo n, Anchor parent, int child) {
            String unique = Build.VERSION.SDK_INT >= 33 ? n.getUniqueId() : null;
            AccessibilityNodeInfo.CollectionItemInfo info = n.getCollectionItemInfo();
            int window = n.getWindowId();
            if (info != null && parent != null && info.getRowIndex() >= 0) {
                String index = parent.id + "/" + info.getRowIndex() + "/" + info.getColumnIndex();
                item = OverlayPolicy.rowId(window, unique, index, n.hashCode());
                path = item;
            } else {
                item = parent == null ? null : parent.item;
                path = item == null ? null : parent.path + "/" + child;
            }
            id = OverlayPolicy.rowId(window, unique, path, n.hashCode());
        }
    }

    private final List<AccessibilityNodeInfo> nodes = new ArrayList<>();
    final List<Row> rows = new ArrayList<>();

    /** Reject the entire screen on protected metadata, before any source string access. */
    static VisibleText scan(AccessibilityNodeInfo root, int window, String app, Rect display) {
        VisibleText page = new VisibleText();
        if (root == null) return null;
        page.nodes.add(root);
        List<Anchor> anchors = new ArrayList<>();
        boolean retain = false;
        try {
            anchors.add(new Anchor(root, null, 0));
            for (int i = 0; i < page.nodes.size(); i++) {
                AccessibilityNodeInfo n = page.nodes.get(i);
                if (n.getWindowId() != window || !app.contentEquals(n.getPackageName() == null ? "" : n.getPackageName())
                    || sensitive(n) || n.getChildCount() > NODE_CAP - page.nodes.size()) return null;
                for (int j = 0; j < n.getChildCount(); j++) {
                    AccessibilityNodeInfo child = n.getChild(j);
                    if (child == null) return null;
                    // Depth-first traversal keeps each feed item and heading with its descendants.
                    page.nodes.add(i + 1 + j, child);
                    anchors.add(i + 1 + j, new Anchor(child, anchors.get(i), j));
                }
            }
            int length = 0;
            String section = null;
            for (int i = 0; i < page.nodes.size(); i++) {
                AccessibilityNodeInfo n = page.nodes.get(i);
                Anchor anchor = anchors.get(i);
                if (Build.VERSION.SDK_INT >= 28 && n.isHeading() && anchor.item == null)
                    section = "heading/" + anchor.id;
                if (!eligible(n, app, window)) continue;
                Rect bounds = new Rect();
                n.getBoundsInScreen(bounds);
                if (bounds.isEmpty() || !display.contains(bounds)) continue;
                CharSequence value = n.getText();
                if (value == null || value.length() > 4000 || value.length() < 10) continue;
                if (value instanceof Spanned && ((Spanned)value).getSpans(0, value.length(), ClickableSpan.class).length > 0)
                    continue;
                String text = value.toString();
                if (OverlayPolicy.sensitive(text)) return null;
                if (text.trim().length() < 10 || text.contains("https://") || text.contains("http://")) continue;
                if (length + text.length() > TEXT_CAP || page.rows.size() >= 24) continue;
                page.rows.add(new Row(n, text, app, anchor, section));
                length += text.length();
            }
            if (page.rows.isEmpty()) return null;
            retain = true;
            return page;
        } finally {
            if (!retain) page.close();
        }
    }

    private static boolean sensitive(AccessibilityNodeInfo n) {
        boolean blocked = n.isPassword() || n.isEditable() || n.getInputType() != 0
            || Build.VERSION.SDK_INT >= 34 && n.isAccessibilityDataSensitive();
        return OverlayPolicy.restricted(String.valueOf(n.getClassName()), n.getViewIdResourceName(), blocked);
    }

    private static boolean eligible(AccessibilityNodeInfo n, String pkg, int id) {
        String kind = String.valueOf(n.getClassName());
        return n.getWindowId() == id && n.getPackageName() != null && pkg.contentEquals(n.getPackageName())
            && !sensitive(n) && n.isVisibleToUser() && n.isEnabled() && n.getChildCount() == 0
            && !n.isClickable() && !n.isLongClickable() && !n.isFocusable() && !n.isCheckable()
            && !n.isSelected() && !n.isScrollable() && n.getTextSelectionStart() < 0
            && (kind.endsWith("TextView") || kind.equals("android.view.View"));
    }

    JSONArray payload() throws JSONException {
        JSONArray list = new JSONArray();
        for (Row row : rows) {
            list.put(new JSONObject().put("id", row.id).put("unit", row.unit).put("text", row.text));
        }
        return list;
    }

    String article() {
        StringBuilder value = new StringBuilder();
        for (Row row : rows) {
            if (!row.same()) return "";
            if (value.length() > 0) value.append("\n\n");
            value.append(row.text);
        }
        return value.toString();
    }

    @SuppressWarnings("deprecation")
    void close() {
        if (Build.VERSION.SDK_INT < 33) for (AccessibilityNodeInfo n : nodes) n.recycle();
        nodes.clear();
        rows.clear();
    }
}
