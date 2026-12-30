package app.yomu.reader.debug;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;

/** Both local documents share one storage origin. Neither WebView exposes a JavaScript bridge. */
class LocalPage extends WebViewClient {
    static final String BASE = "https://appassets.androidplatform.net/";

    private boolean readerNetwork;

    static WebView make(Context context, LocalPage client) {
        WebView view = new WebView(context);
        view.setSaveEnabled(false);
        WebSettings settings = view.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        client.readerNetwork = context instanceof ReaderActivity
            && ("app.yomu.reader.network.debug".equals(context.getPackageName())
                || "app.yomu.reader.network".equals(context.getPackageName()));
        settings.setBlockNetworkLoads(!client.readerNetwork);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        view.setWebViewClient(client);
        return view;
    }

    static String html(Context context, String asset) throws IOException {
        try (InputStream input = context.getAssets().open(asset)) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = input.read(chunk)) > 0) buffer.write(chunk, 0, n);
            return buffer.toString("UTF-8");
        }
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return true;
    }

    private static String mime(String path) {
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (request.getMethod().equals("GET") && url.toString().startsWith(BASE)
                && path != null && !path.contains("..") && path.matches(
                    "/(?:(?:assets|ocr|wasm)/[a-zA-Z0-9_./+-]+|icon(?:-192|-512)?[.](?:png|svg)|kamakura[.]webp)")) {
            try {
                String type = mime(path);
                InputStream stream = view.getContext().getAssets().open(path.substring(1));
                return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                    200, "OK", Collections.singletonMap("Cache-Control", "no-store"), stream);
            } catch (IOException ignored) { }
        }
        if (readerNetwork && url.getUserInfo() == null && OverlayPolicy.readerRequest(
                url.getScheme(), url.getHost(), path, request.getMethod(), request.isForMainFrame()))
            return null; // The reader controls consent. WebView enforces TLS, CSP and CORS.
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", null,
            new ByteArrayInputStream(new byte[0]));
    }
}
