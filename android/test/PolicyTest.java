package app.yomu.reader.debug;

public final class PolicyTest {
    public static void main(String[] args) {
        assert !OverlayPolicy.restricted("android.widget.TextView", null, false);
        assert OverlayPolicy.restricted("android.widget.TextView", null, true);
        assert OverlayPolicy.restricted("android.widget.EditText", "story", false);
        assert OverlayPolicy.restricted("android.view.View", "privateConversation", false);
        assert OverlayPolicy.restricted("android.widget.TextView", "account_number", false);
        for (String text : new String[]{"Your verification code is 1234", "輸入密碼",
                "4256 1245 6789 6954", "one-time password", "My name is me@example.org"})
            assert OverlayPolicy.sensitive(text) : text;
        assert !OverlayPolicy.sensitive("We took the train to the coast.");
        assert OverlayPolicy.readingPackage("org.sample.reader");
        assert OverlayPolicy.readingPackage("com.example.RSS");
        for (String name : new String[]{"org.example", "org.example.news:paused", "org.mail.reader",
            "org.chat.feeds", "com.example.news.bank", "app.yomu.reader.debug", "org.news browser",
            "com.android.news", "org.health.journal", "org.reader.auth", "org.reader.private"})
            assert !OverlayPolicy.readingPackage(name) : name;
        assert OverlayPolicy.readerRequest("https", "huggingface.co", "/m/resolve/123/model.gguf", "GET", false);
        assert OverlayPolicy.readerRequest("https", "cdn.hf.co", "/blob", "GET", false);
        for (String method : new String[]{"POST", "OPTIONS"}) {
            String path = "/v1/chat/completions";
            assert OverlayPolicy.readerRequest("https", "sync.example.net", "/yomix/sync", method, false);
            assert !OverlayPolicy.readerRequest("http", "sync.example.net", "/yomix/sync", method, false);
            assert !OverlayPolicy.readerRequest("https", "sync.example.net", "/yomix/sync", method, true);
            assert !OverlayPolicy.readerRequest("https", "sync.example.net", "/yomix/sync", "GET", false);
            assert !OverlayPolicy.readerRequest("https", "sync.example.net", "/yomix/sync/extra", method, false);
            assert OverlayPolicy.readerRequest("https", "api.example.net", path, method, false);
            assert !OverlayPolicy.readerRequest("http", "api.example.net", path, method, false);
            assert !OverlayPolicy.readerRequest("https", "api.example.net", path, method, true);
            for (String host : new String[]{"127.0.0.1", "[::1]", "localhost", "device.local", "appassets.androidplatform.net"})
                assert !OverlayPolicy.readerRequest("https", host, path, method, false);
        }
        assert !OverlayPolicy.readerRequest("https", "huggingface.co.example.net", "/model.gguf", "GET", false);
        assert !OverlayPolicy.readerRequest("https", "api.example.net", "/unrelated", "POST", false);
        assert !OverlayPolicy.readerRequest("https", "cdn.hf.co", "/model.gguf", "GET", true);
        String stable = OverlayPolicy.rowId(1, "post-1", null, 90);
        assert stable.equals(OverlayPolicy.rowId(1, "post-1", null, 900));
        assert !stable.equals(OverlayPolicy.rowId(1, "post-2", null, 90));
        assert !stable.equals(OverlayPolicy.rowId(2, "post-1", null, 90));
        assert !OverlayPolicy.rowId(1, null, null, 1).equals(OverlayPolicy.rowId(1, null, null, 2));
        assert !OverlayPolicy.rowId(1, null, "1/1", 1).equals(OverlayPolicy.rowId(1, null, "1/2", 1));
        assert OverlayPolicy.rowId(1, null, "1/1", 1).equals(OverlayPolicy.rowId(1, null, "1/1", 6));
        // The strip touches neither the expression nor system bars, even when space is tight.
        int[] below = OverlayPolicy.placement(10, 30, 380, 840, 310, 340, 360, 240, 100, 6);
        assert below[0] == 140 && below[1] == 366 && below[2] == 100;
        int[] above = OverlayPolicy.placement(10, 30, 380, 840, 30, 780, 800, 240, 100, 6);
        assert above[0] == 10 && above[1] == 674 && above[2] == 100;
        int[] shortScreen = OverlayPolicy.placement(10, 30, 830, 320, 400, 180, 200, 240, 200, 6);
        assert shortScreen[0] == 280 && shortScreen[1] == 30 && shortScreen[2] == 144;
        OverlayPolicy.Line line = new OverlayPolicy.Line();
        assert line.add(20.5f, 18f, 31f, 35f);
        assert line.add(31f, 18f, 45.5f, 35f);
        assert line.left() == 20 && line.right() == 46 && line.top() == 18 && line.bottom() == 35;
        assert !line.add(45.5f, 39f, 55f, 57f);
        assert !line.add(200f, 18f, 208f, 35f);
        assert !line.add(21f, 18f, 31f, 35f);
        assert !line.add(Float.NaN, 18f, 69f, 35f);
        assert !line.add(45.5f, 18f, 45.5f, 35f);
        System.out.println("PASS — native protected metadata, sensitive text, app and HTTPS policy, row identities, strip and character geometry");
    }
}
