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
        OverlayPolicy.Line line = new OverlayPolicy.Line();
        assert line.add(20.5f, 18f, 31f, 35f);
        assert line.add(31f, 18f, 45.5f, 35f);
        assert line.left() == 20 && line.right() == 46 && line.top() == 18 && line.bottom() == 35;
        assert !line.add(45.5f, 39f, 55f, 57f);
        assert !line.add(200f, 18f, 208f, 35f);
        assert !line.add(21f, 18f, 31f, 35f);
        assert !line.add(Float.NaN, 18f, 69f, 35f);
        assert !line.add(45.5f, 18f, 45.5f, 35f);
        System.out.println("PASS — native protected metadata, sensitive text and character geometry");
    }
}
