"""Assemble local release-candidate archives from the tested builds and committed source."""
from base64 import b64decode, b64encode
from gzip import decompress
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import re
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


def verify_web_build():
    # Check all reader assets. The extension archive is an on-demand download.
    # Rebuild the worker in memory, then independently verify the manifest
    # and each offline cache key against the release payload.
    subprocess.run(["node", "scripts/offline.mjs", "--verify"], cwd=root, check=True)
    service_worker = (dist / "sw.js").read_text()
    header, body = service_worker.split("\n", 1)
    files = json.loads(body.splitlines()[0].removeprefix("const assets = "))
    resources = json.loads(body.splitlines()[1].removeprefix("const revisions = "))
    expected = {"./" + p.relative_to(dist).as_posix() for p in dist.rglob("*") if p.is_file()}
    check(len(files) == len(set(files)) and set(files) == expected - {"./sw.js", "./yomu-extension.zip"},
          "Offline installation is incomplete")
    optional = {name for name in files if name != "./index.html" and
                not re.fullmatch(r"\./assets/.*\.(js|css)", name)}
    check(set(resources) == optional, "Wrong list of offline support files")
    revision = sha256(body.encode())
    for name in files:
        data = (dist / name).read_bytes()
        if name in resources:
            check(resources[name] == b64encode(sha256(data).digest()).decode(),
                  "Offline resource mismatch " + name)
        else:
            revision.update(data)
    check(header == "const version = 'yomu-" + revision.hexdigest()[:15] + "'",
          "Service worker revision does not match packaged assets")


def main():
    check(not subprocess.check_output(["git", "status", "--porcelain"], cwd=root),
          "Prepare a clean commit for the source archive first")
    verify_web_build()
    version = json.loads((root / "package.json").read_text())["version"]
    check(json.loads((root / "package-lock.json").read_text())["version"] == version,
          "Wrong package lock version")
    check(('version:"' + version + '"') in (out / "Yomu-language-review.html").read_text(),
          "Regenerate the language review for this version")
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
        check({"offscreen.js", "inference.js", "worker.js", "wllama-worker.js", "content.js"} <= set(z.namelist()),
              "Missing extension scripts")
        # The unpacked extension has its own worker adaptation for Manifest V3.
        unpacked = root / "dist-extension"
        paths = {p.relative_to(unpacked).as_posix() for p in unpacked.rglob("*") if p.is_file()}
        check(paths == set(z.namelist()), "Extension file list changed after packaging")
        for path in paths:
            check(z.read(path) == (unpacked / path).read_bytes(), "Extension mismatch " + path)
        check(z.read("index.html") == (dist / "index.html").read_bytes(), "Extension reader mismatch")
    reader = (out / "Yomu.html").read_bytes()
    optional = {p.relative_to(dist).as_posix() for folder in ("ocr", "wasm")
                for p in (dist / folder).iterdir() if p.is_file()}
    packs = re.compile(rb'<script type="application/octet-stream" id="pack-([^"]+)">([^<]+)</script>')
    embedded = packs.findall(reader)
    check(len(embedded) == len(optional) and {name.decode() for name, _ in embedded} == optional,
          "Unexpected portable reader assets")
    for name, data in embedded:
        payload = b64decode(data, validate=True)
        check((payload if name.endswith(b'.bin') else decompress(payload)) == (dist / name.decode()).read_bytes(),
              "Portable asset mismatch " + name.decode())
    shell = packs.sub(b"", reader)
    check(shell == (out / "reader-shell.html").read_bytes(), "Stale desktop reader shell")
    with ZipFile(portable) as z:
        check(z.read("Yomu.html") == reader, "Portable reader mismatch")
        check(z.read("yomu-extension.zip") == extension.read_bytes(), "Portable extension mismatch")
        check(z.read("Extension guide.md") == (root / "extension/README.md").read_bytes(),
              "Outdated portable extension guide")
    with ZipFile(desktop) as z:
        hashes = json.loads(z.read("reader.sha256.json"))
        check(hashes["version"] == version, "Wrong desktop version")
        required = optional | {"bridge.js", "index.html", "yomu-extension.zip"}
        check(set(hashes["files"]) == required and
              {p[7:] for p in z.namelist() if p.startswith("reader/")} == required,
              "Desktop reader file list mismatch")
        for name, expected in hashes["files"].items():
            check(sha256(z.read("reader/" + name)).hexdigest() == expected, name)
        for name in optional:
            check(z.read("reader/" + name) == (dist / name).read_bytes(),
                  "Desktop asset mismatch " + name)
        check(z.read("reader/yomu-extension.zip") == extension.read_bytes(), "Desktop extension mismatch")
        check(z.read("reader/index.html").replace(
            b'<script defer src="./bridge.js"></script>', b'') == shell, "Desktop reader mismatch")
    for package in (desktop, portable):
        with ZipFile(package) as z:
            check(z.read("Translation guide.md") == (root / "MODELS.md").read_bytes(),
                  "Outdated translation guide in " + package.name)
            for path in ("scripts/sync-relay.mjs", "SYNC.md", "MEDIA.md", "tools/voxnexus.py",
                         "tools/VoxNexus.md"):
                check(z.read(path) == (root / path).read_bytes(), "Outdated file " + path)
    for apk in (offline, online):
        with ZipFile(apk) as z:
            page = z.read("assets/index.html")
            check((b'yomu-network' in page) == (apk == online), "Wrong Android network mode")
            for folder in ("assets", "ocr", "wasm"):
                for path in (dist / folder).iterdir():
                    if folder == "assets" and path.suffix in {".js", ".css"}:
                        check(path.name.encode() in page, "Missing Android resource " + path.name)
                    check(z.read("assets/" + folder + "/" + path.name) == path.read_bytes(),
                          "Android resource mismatch " + path.name)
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
