package app.yomu.reader.debug;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** A user-initiated selection reader. No JavaScript interface or network permission. */
public final class ReaderActivity extends Activity {
    private static final String BASE = "https://appassets.androidplatform.net/";
    private static final String PROCESS_TEXT = "android.intent.action.PROCESS_TEXT";
    private static final String EXTRA_PROCESS_TEXT = "android.intent.extra.PROCESS_TEXT";
    private WebView reader;
    private boolean clearPrevious;

    @Override protected void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        reader = new WebView(this);
        reader.setSaveEnabled(false);
        WebSettings settings = reader.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setSaveFormData(false);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        reader.setWebViewClient(new LocalClient());
        setContentView(reader);
        display(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (!Intent.ACTION_MAIN.equals(intent.getAction())) display(intent);
    }

    private String selection(Intent intent) {
        if (!"text/plain".equals(intent.getType())) return "";
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !PROCESS_TEXT.equals(action)) return "";
        try {
            CharSequence value = intent.getCharSequenceExtra(
                PROCESS_TEXT.equals(action) ? EXTRA_PROCESS_TEXT : Intent.EXTRA_TEXT);
            if (value == null || value.length() == 0 || value.length() > 60000) {
                Toast.makeText(this, "Select up to 60,000 characters of plain text.", Toast.LENGTH_LONG).show();
                return "";
            }
            // Never accept HTML, URIs, attachments or ClipData as app content.
            return value.toString();
        } catch (RuntimeException invalid) {
            return "";
        }
    }

    private void display(Intent intent) {
        String text = selection(intent);
        setIntent(new Intent(Intent.ACTION_MAIN));
        try (InputStream input = getAssets().open("index.html")) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            int n;
            while ((n = input.read(chunk)) > 0) buffer.write(chunk, 0, n);
            String html = buffer.toString("UTF-8");
            if (!text.isEmpty()) {
                html = html.replace("<body>", "<body><template id=\"shared\">"
                    + TextUtils.htmlEncode(text) + "</template>");
            }
            // This HTTPS origin scopes local storage. The complete document,
            // including data-URL fonts and images, is already in memory.
            clearPrevious = true;
            reader.loadDataWithBaseURL(BASE, html, "text/html", "UTF-8", BASE);
        } catch (IOException error) {
            Toast.makeText(this, "Could not open the bundled reader.", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    private final class LocalClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return true;
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (clearPrevious) {
                view.clearHistory();
                clearPrevious = false;
            }
        }
    }

    @Override public void onBackPressed() {
        if (reader.canGoBack()) reader.goBack();
        else super.onBackPressed();
    }

    @Override protected void onPause() {
        reader.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        reader.onResume();
    }

    @Override protected void onDestroy() {
        setContentView(new android.view.View(this));
        reader.destroy();
        super.onDestroy();
    }
}
