package app.yomu.reader.debug;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import org.json.JSONObject;
import org.json.JSONException;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.IOException;

/** Shared text and picker grants are only used following an explicit user action. */
public final class ReaderActivity extends Activity {
    private int fileRequest;
    private ValueCallback<Uri[]> selectedFile;
    private boolean imageOnly;
    private WebView reader;
    private boolean clearPrevious, resumed;
    private WebMessagePort speech;
    private LocalVoice voice;

    private void deviceTheme(Configuration config) {
        // WebView derives prefers-color-scheme from the Activity theme on newer Android.
        boolean dark = (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        setTheme(dark ? android.R.style.Theme_Material_NoActionBar : android.R.style.Theme_Material_Light_NoActionBar);
    }

    @Override public void onConfigurationChanged(Configuration config) {
        deviceTheme(config);
        super.onConfigurationChanged(config);
    }

    @Override protected void onCreate(Bundle bundle) {
        deviceTheme(getResources().getConfiguration());
        super.onCreate(bundle);
        voice = new LocalVoice(this);
        display(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (!Intent.ACTION_MAIN.equals(intent.getAction())) display(intent);
    }

    private String selection(Intent intent) {
        if (!"text/plain".equals(intent.getType())) return "";
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_PROCESS_TEXT.equals(action)) return "";
        try {
            CharSequence value = intent.getCharSequenceExtra(
                Intent.ACTION_PROCESS_TEXT.equals(action) ? Intent.EXTRA_PROCESS_TEXT : Intent.EXTRA_TEXT);
            if (value == null || value.length() == 0 || value.length() > 60000) {
                toast("Select up to 60,000 characters of plain text.");
                return "";
            }
            return value.toString();
        } catch (RuntimeException invalid) {
            return "";
        }
    }

    private void display(Intent intent) {
        if (reader == null) {
            reader = LocalPage.make(this, new LocalClient());
            reader.setWebChromeClient(new FilePicker());
            setContentView(reader);
        }
        closeSpeech();
        String text = selection(intent);
        setIntent(new Intent(Intent.ACTION_MAIN));
        finishFile(null);
        try {
            String html = LocalPage.html(this, "index.html");
            if (!text.isEmpty()) {
                html = html.replace("<body>", "<body><template id=\"shared\">"
                    + TextUtils.htmlEncode(text) + "</template>");
            }
            clearPrevious = true;
            reader.loadDataWithBaseURL(LocalPage.BASE, html, "text/html", "UTF-8", LocalPage.BASE);
        } catch (IOException error) {
            toast("Could not open the bundled reader.");
            finish();
        }
    }

    private void closeSpeech() {
        voice.stop();
        WebMessagePort previous = speech;
        speech = null;
        if (previous != null) {
            try { previous.close(); }
            catch (IllegalStateException gone) { /* The renderer closed the channel first. */ }
        }
    }

    // The reader is a single bundled document. No general JavaScript interface
    // is installed. This port accepts only play/stop requests at its exact origin.
    private void enableSpeech(WebView view) {
        closeSpeech();
        WebMessagePort[] channel = view.createWebMessageChannel();
        // A WebView provider can create a new Java wrapper for the callback
        // port. Check the registered channel captured here, not wrapper identity.
        final WebMessagePort session = channel[0];
        speech = session;
        session.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (speech != session || !resumed) return;
                try {
                    String data = message.getData();
                    if ("stop".equals(data)) { voice.stop(); return; }
                    JSONObject request = new JSONObject(data);
                    int token = request.getInt("token");
                    voice.play(request.getString("text"), (float)request.getDouble("rate"), ok -> {
                        if (speech != session || !resumed) return;
                        try { session.postMessage(new WebMessage((ok ? "done:" : "error:") + token)); }
                        catch (IllegalStateException closed) { closeSpeech(); }
                    });
                } catch (JSONException | RuntimeException ignored) { voice.stop(); }
            }
        });
        view.postWebMessage(new WebMessage("yomix-local-voice", new WebMessagePort[]{channel[1]}),
            Uri.parse(LocalPage.BASE));
    }

    private final class LocalClient extends LocalPage {
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != reader) return true;
            // Android can reclaim the renderer independently of the Activity.
            // Do not reuse its picker, voice port, share intent or navigation.
            reader = null;
            selectedFile = null;
            clearPrevious = false;
            closeSpeech();
            LinearLayout panel = new LinearLayout(ReaderActivity.this);
            panel.setOrientation(LinearLayout.VERTICAL);
            panel.setGravity(Gravity.CENTER);
            int padding = Math.round(24 * getResources().getDisplayMetrics().density);
            panel.setPadding(padding, padding, padding, padding);
            TextView message = new TextView(ReaderActivity.this);
            message.setText(detail.didCrash()
                ? "The reading session stopped. Reopen the reader to continue."
                : "Android closed this reading session to free memory. Reopen the reader to continue.");
            message.setGravity(Gravity.CENTER);
            message.setTextSize(18);
            panel.addView(message);
            Button retry = new Button(ReaderActivity.this);
            retry.setText("Reopen reader");
            retry.setOnClickListener(v -> {
                if (reader == null && !isFinishing() && !isDestroyed()) display(new Intent(Intent.ACTION_MAIN));
            });
            panel.addView(retry);
            setContentView(panel);
            view.destroy();
            return true;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (request.isForMainFrame() && request.hasGesture() && (BASE + "overlays").equals(request.getUrl().toString())) {
                startActivity(new Intent(ReaderActivity.this, OverlaySettingsActivity.class));
            }
            return true;
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (view == reader && clearPrevious) {
                view.clearHistory();
                clearPrevious = false;
                enableSpeech(view);
            }
        }
    }

    private final class FilePicker extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                    FileChooserParams params) {
            if (view != reader || selectedFile != null || params.getMode() != FileChooserParams.MODE_OPEN) return false;
            String accept = TextUtils.join(",", params.getAcceptTypes()).toLowerCase(java.util.Locale.ROOT);
            imageOnly = accept.contains("image/") || accept.contains(".png") || accept.contains(".jpg");
            boolean media = accept.contains("video/") || accept.contains(".pdf") || accept.contains(".epub")
                || accept.contains(".srt") || accept.contains(".vtt") || accept.contains("application/pdf")
                || accept.contains("application/epub+zip") || accept.contains("text/vtt")
                || accept.contains("application/x-subrip");
            if (!imageOnly && !media && !accept.contains("text/plain") && !accept.contains("text/csv") && !accept.contains(".txt") && !accept.contains(".gguf") && !accept.contains("octet-stream")) return false;
            selectedFile = callback;
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(imageOnly ? "image/*" : "*/*")
                .addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                // A new share can replace the document while its picker is
                // open. Never deliver an earlier grant to a later callback.
                fileRequest = fileRequest % 65535 + 1;
                startActivityForResult(pick, fileRequest);
            } catch (ActivityNotFoundException | SecurityException unavailable) {
                toast("No file picker is available.");
                finishFile(null);
            }
            return true;
        }
    }

    private void finishFile(Uri uri) {
        ValueCallback<Uri[]> callback = selectedFile;
        selectedFile = null;
        if (callback != null) callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != fileRequest || selectedFile == null) return;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        try {
            if (uri != null && "content".equals(uri.getScheme())) {
                String type = getContentResolver().getType(uri);
                if (!imageOnly || type != null && type.startsWith("image/")) {
                    finishFile(uri);
                    return;
                }
            }
        } catch (RuntimeException invalid) { toast("The selected file is unavailable."); }
        finishFile(null);
    }

    private void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (reader != null && reader.canGoBack()) reader.goBack();
        else super.onBackPressed();
    }

    @Override protected void onPause() {
        resumed = false;
        voice.stop();
        if (reader != null) reader.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (reader != null) reader.onResume();
    }

    @Override protected void onDestroy() {
        finishFile(null);
        setContentView(new android.view.View(this));
        closeSpeech();
        voice.release();
        WebView previous = reader;
        reader = null;
        if (previous != null) previous.destroy();
        super.onDestroy();
    }
}
