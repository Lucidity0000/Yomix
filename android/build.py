#!/usr/bin/env python3
"""Build and verify offline and opt-in network APKs from the production web bundle."""
from hashlib import sha256
import argparse
import os
import re
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'android'
DIST = ROOT / 'dist'
OUTPUT = ROOT / 'artifacts'
TOOLS = OUTPUT / 'android-tools'
GOOGLE = 'https://dl.google.com/dl/android/maven2/'
CENTRAL = 'https://repo.maven.apache.org/maven2/'


def run(*args):
    subprocess.run([str(arg) for arg in args], check=True)


def artifact(url, digest):
    path = TOOLS / url.split('/')[-1]
    if not path.exists():
        run('curl', '-fSs', '--max-time', '120', '-o', path.with_suffix('.part'), url)
        path.with_suffix('.part').replace(path)
    if sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f'Integrity check failed for {path.name}')
    return path


def assets(target):
    target.mkdir()
    for folder in ("assets", "ocr", "wasm"):
        shutil.copytree(DIST / folder, target / folder)
    for name in ("icon.svg", "icon-192.png", "icon-512.png", "kamakura.webp", "NOTICES.txt"):
        shutil.copy(DIST / name, target / name)
    index = (DIST / 'index.html').read_text(encoding='utf-8')
    index = re.sub(r'<link rel="manifest"[^>]*>', '', index)
    if index.count('<head>') != 1 or index.count('<body>') != 1:
        raise ValueError('Regenerate dist with npm run build')
    policy = ("default-src 'none'; script-src 'self' 'wasm-unsafe-eval' blob:; "
              "img-src 'self' data: blob:; media-src blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; "
              "connect-src 'self' blob: data:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'")
    head = '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">'
    (target / 'index.html').write_text(index.replace('<head>', head), encoding='utf-8')
    run('node', SOURCE / 'bundle.mjs', target / 'assets/overlay.js')
    (target / 'overlay.html').write_text(
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
        "script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; "
        "connect-src 'self' blob:; base-uri 'none'; form-action 'none'\">"
        '<script src="./assets/overlay.js"></script></head><body></body></html>', encoding='utf-8')


def build(work, options, signing):
    TOOLS.mkdir(parents=True, exist_ok=True)
    platform = artifact(CENTRAL + 'org/robolectric/android-all/14-robolectric-10818077/android-all-14-robolectric-10818077.jar',
                        '6be2218c6a53fe3c57bc22ebdc723edcb7270a8a6f187545708aa5c0ed813977')
    compiler = artifact(CENTRAL + 'org/eclipse/jdt/ecj/3.38.0/ecj-3.38.0.jar',
                        '97c566b120009c203a2fc8b291f4a9adbc171cf1ccb70f06f6b4e1828c00ce8e')
    linker = artifact(GOOGLE + 'com/android/tools/build/aapt2/8.6.1-11315950/aapt2-8.6.1-11315950-linux.jar',
                      '955f14e61cac2e1d70a4703b1aa539ca4f348469ac64a155dcce47bda3de52c8')
    apksig = artifact(GOOGLE + 'com/android/tools/build/apksig/8.6.1/apksig-8.6.1.jar',
                      'c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89')
    r8 = artifact(GOOGLE + 'com/android/tools/r8/8.6.27/r8-8.6.27.jar',
                  '9007144728d47b5f11338c9292d5b74899b6579ad9ddc6942d419e3600c3d6d7')

    with ZipFile(linker) as tool:
        aapt = Path(tool.extract('aapt2', work))
    aapt.chmod(0o700)
    assets(work / 'web')
    shutil.copytree(SOURCE / 'res', work / 'res')
    icon = work / 'res/drawable-xxxhdpi/yomu.png'
    icon.parent.mkdir(parents=True)
    shutil.copy(DIST / 'icon-192.png', icon)
    run(aapt, 'compile', '--dir', work / 'res', '-o', work / 'res.zip')
    checks = work / 'checks'
    run('java', '-jar', compiler, '-proc:none', '-17', '-d', checks,
        SOURCE / 'OverlayPolicy.java', SOURCE / 'test/PolicyTest.java')
    run('java', '-ea', '-cp', checks, 'app.yomu.reader.debug.PolicyTest')
    classes = work / 'classes'
    run('java', '-jar', compiler, '-proc:none', '-1.8', '-cp', platform, '-d', classes, *(x for x in SOURCE.glob('*.java') if x.name != 'SignApk.java'))
    run('java', '-cp', r8, 'com.android.tools.r8.D8', '--release' if options.release else '--debug', '--min-api', 26,
        '--lib', platform, '--output', work, *classes.rglob('*.class'))
    key = Path(signing['YOMU_ANDROID_KEYSTORE']) if options.release else options.output / 'yomu-debug.p12'
    if not options.release and not key.exists():
        run('keytool', '-genkeypair', '-keystore', key, '-storetype', 'PKCS12', '-storepass', 'android',
            '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', 2048, '-validity', 3650,
            '-dname', 'CN=Android Debug,O=Android,C=US')
        key.chmod(0o600)
    signer = work / 'signer'
    run('java', '-jar', compiler, '-proc:none', '-17', '-cp', apksig, '-d', signer, SOURCE / 'SignApk.java')
    flavor = 'release' if options.release else 'debug'

    def sign(unsigned, target):
        # The key password is never passed on the command line or inherited by build tools.
        subprocess.run(['java', '-cp', f'{signer}:{apksig}', 'SignApk', key, unsigned, target, flavor],
                       check=True, env={**os.environ, **signing})

    for network in (False, True):
        package(work, aapt, platform, sign, options.output, flavor, network)
    if options.device_fixture:
        device_fixture(work, aapt, platform, compiler, r8, sign, options.output)


def package(work, aapt, platform, sign, output, flavor, network):
    target = output / (('Yomu-network-' if network else 'Yomu-') + flavor + '.apk')
    app_id = 'app.yomu.reader' + ('.network' if network else '') + ('.debug' if flavor == 'debug' else '')
    source = work / 'AndroidManifest.xml'
    xml = (SOURCE / 'AndroidManifest.xml').read_text(encoding='utf-8')
    xml = xml.replace('package="app.yomu.reader.debug"', f'package="{app_id}"')
    xml = xml.replace('android:name=".', 'android:name="app.yomu.reader.debug.')
    if network:
        xml = xml.replace('android:label="Yomu', 'android:label="Yomu online')
        xml = xml.replace('<application ', '<uses-permission android:name="android.permission.INTERNET" />\n    <application ')
        index = work / 'web/index.html'
        html = index.read_text(encoding='utf-8')
        html = html.replace('<head>', '<head><meta name="yomu-network" content="opt-in">')
        html = html.replace("connect-src 'self' blob: data:;", "connect-src 'self' blob: data: https:;")
        index.write_text(html, encoding='utf-8')
    source.write_text(xml, encoding='utf-8')
    unsigned = work / target.name
    run(aapt, 'link', '-o', unsigned, '-I', platform, '--manifest', source,
        '-A', work / 'web', work / 'res.zip')
    with ZipFile(unsigned, 'a') as apk:
        apk.write(work / 'classes.dex', 'classes.dex', compress_type=ZIP_DEFLATED)
    sign(unsigned, target)
    with ZipFile(target) as apk:
        names = set(apk.namelist())
        if not {'classes.dex','assets/overlay.html','assets/assets/overlay.js','assets/index.html','assets/wasm/wllama.wasm','assets/NOTICES.txt','resources.arsc'} <= names:
            raise ValueError('Missing required APK contents')
        if any(name.endswith(('.zip','.p12','.apk','sw.js')) for name in names):
            raise ValueError('Unexpected archive, key or worker in APK')
        resources = apk.getinfo('resources.arsc')
        # apksig aligns the local ZIP headers, not the central directory.
        with target.open('rb') as data:
            data.seek(resources.header_offset + 26)
            name_size, extra_size = struct.unpack('<HH', data.read(4))
            if resources.compress_type or (data.tell() + name_size + extra_size) % 4:
                raise ValueError('APK resources must be stored and aligned')
    permissions = subprocess.check_output([aapt,'dump','permissions',target], text=True)
    grants = [line for line in permissions.splitlines() if 'uses-permission' in line]
    if len(grants) != int(network) or network and 'android.permission.INTERNET' not in grants[0]:
        raise ValueError('Unexpected Android permissions')
    manifest = subprocess.check_output([aapt, 'dump', 'xmltree', target, '--file', 'AndroidManifest.xml'], text=True)
    required = ['.ReaderActivity', 'android.intent.action.MAIN', 'android.intent.action.SEND',
                'android.intent.action.PROCESS_TEXT', 'text/plain', '.ReadingService', '.OverlaySettingsActivity',
                'android.permission.BIND_ACCESSIBILITY_SERVICE', 'android.accessibilityservice.AccessibilityService']
    if not all(value in manifest for value in required):
        raise ValueError('Missing launcher or Android share intent')
    metadata = subprocess.check_output([aapt, 'dump', 'badging', target], text=True)
    expected = f"package: name='{app_id}' versionCode='7' versionName='4.0.2'"
    if not metadata.startswith(expected) or 'application-debuggable' in metadata:
        raise ValueError('Unexpected app package, version or debug flag')
    print(target.name, permissions.strip(), '· share and protected accessibility service found')


def device_fixture(work, aapt, platform, compiler, r8, sign, output):
    """An independent, permission-free app with deterministic article geometry."""
    source = SOURCE / 'test/device'
    classes = work / 'test-reader'
    dex = work / 'test-dex'
    dex.mkdir()
    run('java', '-jar', compiler, '-proc:none', '-1.8', '-cp', platform, '-d', classes, source / 'TestArticles.java')
    run('java', '-cp', r8, 'com.android.tools.r8.D8', '--debug', '--min-api', 26,
        '--lib', platform, '--output', dex, *classes.rglob('*.class'))
    unsigned = work / 'fixture.apk'
    run(aapt, 'link', '-o', unsigned, '-I', platform, '--manifest', source / 'AndroidManifest.xml')
    with ZipFile(unsigned, 'a') as apk:
        apk.write(dex / 'classes.dex', 'classes.dex', compress_type=ZIP_DEFLATED)
    target = output / 'Yomu-test-articles.apk'
    sign(unsigned, target)
    permissions = subprocess.check_output([aapt, 'dump', 'permissions', target], text=True)
    if 'uses-permission' in permissions or 'org.yomu.fixture.news' not in permissions:
        raise ValueError('Unexpected device fixture manifest')


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=OUTPUT, help='Destination for APKs and debug test key')
    parser.add_argument('--release', action='store_true', help='Use operator-provided PKCS#12 signing credentials')
    parser.add_argument('--device-fixture', action='store_true', help='Include the separate debug-only test reading app')
    options = parser.parse_args()
    names = ('YOMU_ANDROID_KEYSTORE', 'YOMU_ANDROID_KEY_ALIAS', 'YOMU_ANDROID_STORE_PASSWORD', 'YOMU_ANDROID_KEY_PASSWORD')
    signing = {key: os.environ.pop(key) for key in names if key in os.environ}
    if options.release:
        if options.device_fixture:
            parser.error('Device fixtures must be built separately in debug mode')
        if not all(signing.get(key) for key in names[:3]):
            parser.error('Release signing requires ' + ', '.join(names[:3]))
        if not Path(signing['YOMU_ANDROID_KEYSTORE']).is_file():
            parser.error('The release keystore file is unavailable')
    return options, signing if options.release else {}


if __name__ == '__main__':
    options, signing = arguments()
    options.output.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=options.output) as directory:
        build(Path(directory), options, signing)
