"""Assemble local release-candidate archives from the tested builds and committed source."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import shutil
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
out = root / "artifacts"
dist = root / "dist"


def check(passed, detail):
    if not passed:
        raise ValueError(detail)


def digest(path):
    h = sha256()
    with path.open("rb") as source:
        for data in iter(lambda: source.read(1024 * 1024), b""):
            h.update(data)
    return h.hexdigest()


def verify(archive):
    names = archive.namelist()
    check(len(names) == len(set(names)), "Duplicate file in archive")
    for name in names:
        item = PurePosixPath(name.lower())
        check(not item.is_absolute() and ".." not in item.parts and "\\" not in name and
              ":" not in name and not item.name.startswith(".env") and
              item.suffix not in {".key", ".keystore", ".gguf", ".p12", ".pem", ".pfx", ".jks"},
              "Unexpected archive entry " + name)
        if item.suffix in {".zip", ".apk"}:
            with ZipFile(BytesIO(archive.read(name))) as child:
                verify(child)
    check(archive.testzip() is None, "CRC verification failed")


def main():
    check(not subprocess.check_output(["git", "status", "--porcelain"], cwd=root),
          "Prepare a clean commit for the source archive first")
    version = json.loads((root / "package.json").read_text())["version"]
    extension = out / "Yomu-extension.zip"
    desktop = out / "Yomu-Desktop-x64.zip"
    portable = out / "Yomu-Windows.zip"
    source = out / "Yomu-source.zip"
    web = out / "Yomu-web.zip"
    report = out / ("Yomu-" + version + "-verification.md")
    offline, online = out / "Yomu-debug.apk", out / "Yomu-network-debug.apk"
    subprocess.run(["git", "archive", "--format=zip", "--prefix=yomu/",
                    "--output=" + str(source), "HEAD"], cwd=root, check=True)
    with ZipFile(web, "w", ZIP_DEFLATED) as z:
        for path in sorted(dist.rglob("*")):
            if path.is_file():
                z.write(path, path.relative_to(dist))
    shutil.copyfile(dist / "yomu-extension.zip", extension)
    shutil.copyfile(root / "VERIFICATION.md", report)

    with ZipFile(extension) as z:
        manifest = json.loads(z.read("manifest.json"))
        check(manifest["version"] == version and not manifest.get("host_permissions"),
              "Wrong extension version or unexpected host permissions")
        check("offscreen.js" in z.namelist(), "Missing extension worker")
    reader = (out / "Yomu.html").read_bytes()
    with ZipFile(portable) as z:
        check(z.read("Yomu.html") == reader, "Portable reader mismatch")
        check(z.read("yomu-extension.zip") == extension.read_bytes(), "Portable extension mismatch")
    with ZipFile(desktop) as z:
        hashes = json.loads(z.read("reader.sha256.json"))
        check(hashes["version"] == version, "Wrong desktop version")
        for name, expected in hashes["files"].items():
            check(sha256(z.read("reader/" + name)).hexdigest() == expected, name)
        check(z.read("reader/yomu-extension.zip") == extension.read_bytes(), "Desktop extension mismatch")
        check(z.read("reader/index.html").replace(
            b'<script defer src="./bridge.js"></script>', b'') == reader, "Desktop reader mismatch")
    for apk in (offline, online):
        with ZipFile(apk) as z:
            page = z.read("assets/index.html")
            check((b'yomu-network' in page) == (apk == online), "Wrong Android network mode")
            for path in (dist / "assets").iterdir():
                if path.suffix in {".js", ".css"}:
                    check(path.name.encode() in page and
                          z.read("assets/assets/" + path.name) == path.read_bytes(), path.name)
    files = [source, web, extension, desktop, portable, offline, online, report,
             out / "Yomu-language-review.html", out / "Yomu-test-articles.apk"]
    evidence = out / "Yomu-testing-kit.zip"
    with ZipFile(evidence, "w", ZIP_DEFLATED) as z:
        for file in ["README.md", "MODELS.md", "VERIFICATION.md", "SPEC.md", "FEATURES.md",
                     "MEDIA.md", "SYNC.md", "src/immersion.ts", "src/extras.ts", "scripts/sync-relay.mjs",
                     "test/DEVICES.md",
                     "test/PROVIDERS.md", "test/TRANSLATORS.md", "test/devices.csv", "android/README.md",
                     "android/test/device_metrics.py", "windows/README.md", "extension/README.md",
                     "windows/test/measure.mjs", "windows/test/metrics.mjs"]:
            z.write(root / file, file)
        for name in ["Yomu-language-review.html", "Yomu-test-articles.apk"]:
            z.write(out / name, name)
        for mode in ["dictionary", "original", "qwen", "hymt3"]:
            path = out / ("Yomu-check-" + mode + ".json")
            if path.exists():
                result = json.loads(path.read_bytes())
                check(result["mode"] == mode and result["first"]["trials"] == 100 and
                      result["repeat"]["trials"] == 100 and len(result["rows"]) == 200,
                      "Unexpected benchmark size or mode " + mode)
                z.write(path, "measurements/" + path.name)
    files.append(evidence)
    for path in files:
        if path.suffix in {".zip", ".apk"}:
            with ZipFile(path) as z:
                verify(z)
            print("Verified", path.name)
    (out / "SHA256SUMS.txt").write_text("".join(digest(p) + "  " + p.name + "\n" for p in files))
    print("Yomu", version, "archives prepared locally")


if __name__ == "__main__":
    main()
