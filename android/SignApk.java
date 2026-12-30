import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.FileInputStream;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Arrays;

/** Operator signing is opt-in. Secrets are confined to this process. */
public final class SignApk {
    @SuppressWarnings("deprecation")
    public static void main(String[] args) throws Exception {
        File apk = new File(args[2]);
        KeyStore store = KeyStore.getInstance("PKCS12");
        boolean release = "release".equals(args[3]);
        String alias = release ? System.getenv("YOMU_ANDROID_KEY_ALIAS") : "androiddebugkey";
        char[] pass = (release ? System.getenv("YOMU_ANDROID_STORE_PASSWORD") : "android").toCharArray();
        String separate = release ? System.getenv("YOMU_ANDROID_KEY_PASSWORD") : null;
        char[] keyPass = separate == null ? pass : separate.toCharArray();
        PrivateKey key;
        try (FileInputStream in = new FileInputStream(args[0])) {
            store.load(in, pass);
            if (!store.isKeyEntry(alias)) throw new IllegalArgumentException("Signing alias unavailable");
            key = (PrivateKey)store.getKey(alias, keyPass);
        } finally {
            Arrays.fill(pass, '\0');
            Arrays.fill(keyPass, '\0');
        }
        X509Certificate certificate = (X509Certificate) store.getCertificate(alias);
        certificate.checkValidity();
        if (release && ("androiddebugkey".equalsIgnoreCase(alias)
            || certificate.getSubjectX500Principal().getName().contains("CN=Android Debug")))
            throw new IllegalArgumentException("Use a dedicated release key");
        ApkSigner.SignerConfig signer = new ApkSigner.SignerConfig.Builder(release ? "Yomu" : "Yomu Debug",
            key, Collections.singletonList(certificate)).build();
        new ApkSigner.Builder(Collections.singletonList(signer))
            .setInputApk(new File(args[1])).setOutputApk(apk)
            .setMinSdkVersion(26).setV1SigningEnabled(false).setV2SigningEnabled(true)
            .setV3SigningEnabled(true).setV4SigningEnabled(false).build().sign();
        ApkVerifier.Result result = new ApkVerifier.Builder(apk).build().verify();
        if (!result.isVerified() || !result.isVerifiedUsingV2Scheme() || !result.isVerifiedUsingV3Scheme())
            throw new IllegalStateException(result.getErrors().toString());
        if (!result.getSignerCertificates().equals(Collections.singletonList(certificate)))
            throw new IllegalStateException("APK signing identity mismatch");
        System.out.println((release ? "Release" : "Debug") + " APK verified (v2 and v3): " + apk);
    }
}
