import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.FileInputStream;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Collections;

/** Only the project-local disposable development key is supported. */
public final class SignDebug {
    @SuppressWarnings("deprecation")
    public static void main(String[] args) throws Exception {
        File apk = new File(args[2]);
        KeyStore store = KeyStore.getInstance("PKCS12");
        char[] debug = "android".toCharArray();
        try (FileInputStream in = new FileInputStream(args[0])) {
            store.load(in, debug);
        }
        String alias = "androiddebugkey";
        ApkSigner.SignerConfig signer = new ApkSigner.SignerConfig.Builder("Yomu Debug",
            (PrivateKey) store.getKey(alias, debug),
            Collections.singletonList((X509Certificate) store.getCertificate(alias))).build();
        new ApkSigner.Builder(Collections.singletonList(signer))
            .setInputApk(new File(args[1])).setOutputApk(apk)
            .setMinSdkVersion(26).setV1SigningEnabled(false).setV2SigningEnabled(true)
            .setV3SigningEnabled(true).setV4SigningEnabled(false).build().sign();
        ApkVerifier.Result result = new ApkVerifier.Builder(apk).build().verify();
        if (!result.isVerified() || !result.isVerifiedUsingV2Scheme() || !result.isVerifiedUsingV3Scheme())
            throw new IllegalStateException(result.getErrors().toString());
        System.out.println("Debug APK verified (v2 and v3): " + apk);
    }
}
