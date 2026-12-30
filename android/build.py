#!/usr/bin/env python3
"""Build and verify offline and opt-in network debug APKs from the production web bundle."""
from hashlib import sha256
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
              "img-src 'self' data: blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; "
              "connect-src 'self' blob: data:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'")
    head = '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">'
    (target / 'index.html').write_text(index.replace('<head>', head), encoding='utf-8')
    run('node', SOURCE / 'bundle.mjs', target / 'assets/overlay.js')
    (target / 'overlay.html').write_text(
        '<!doctype html><html><head><meta charset="utf-8">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; base-uri \'none\'">'
        '<script src="./assets/overlay.js"></script></head><body></body></html>', encoding='utf-8')


def build(work):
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
        aapt = Path(tool.extract('aapt2', TOOLS))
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
    run('java', '-jar', compiler, '-proc:none', '-1.8', '-cp', platform, '-d', classes, *(x for x in SOURCE.glob('*.java') if x.name != 'SignDebug.java'))
    run('java', '-cp', r8, 'com.android.tools.r8.D8', '--debug', '--min-api', 26,
        '--lib', platform, '--output', work, *classes.rglob('*.class'))
    key = OUTPUT / 'yomu-debug.p12'
    if not key.exists():
        run('keytool', '-genkeypair', '-keystore', key, '-storetype', 'PKCS12', '-storepass', 'android',
            '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', 2048, '-validity', 3650,
            '-dname', 'CN=Android Debug,O=Android,C=US')
        key.chmod(0o600)
    signer = work / 'signer'
    run('java', '-jar', compiler, '-proc:none', '-17', '-cp', apksig, '-d', signer, SOURCE / 'SignDebug.java')
    for network in (False, True):
        package(work, aapt, platform, key, signer, apksig, network)


def package(work, aapt, platform, key, signer, apksig, network):
    target = OUTPUT / ('Yomu-network-debug.apk' if network else 'Yomu-debug.apk')
    source = SOURCE / 'AndroidManifest.xml'
    if network:
        xml = source.read_text(encoding='utf-8')
        xml = xml.replace('package="app.yomu.reader.debug"', 'package="app.yomu.reader.network.debug"')
        xml = xml.replace('android:name=".', 'android:name="app.yomu.reader.debug.')
        xml = xml.replace('android:label="Yomu', 'android:label="Yomu online')
        xml = xml.replace('<application ', '<uses-permission android:name="android.permission.INTERNET" />\n    <application ')
        source = work / 'AndroidManifest.xml'
        source.write_text(xml, encoding='utf-8')
        index = work / 'web/index.html'
        html = index.read_text(encoding='utf-8')
        html = html.replace('<head>', '<head><meta name="yomu-network" content="opt-in">')
        html = html.replace("connect-src 'self' blob: data:;", "connect-src 'self' blob: data: https:;")
        index.write_text(html, encoding='utf-8')
    unsigned = work / target.name
    run(aapt, 'link', '-o', unsigned, '-I', platform, '--manifest', source,
        '-A', work / 'web', work / 'res.zip')
    with ZipFile(unsigned, 'a') as apk:
        apk.write(work / 'classes.dex', 'classes.dex', compress_type=ZIP_DEFLATED)
    run('java', '-cp', f'{signer}:{apksig}', 'SignDebug', key, unsigned, target)
    with ZipFile(target) as apk:
        names = set(apk.namelist())
        if not {'classes.dex','assets/overlay.html','assets/assets/overlay.js','assets/index.html','assets/NOTICES.txt','resources.arsc'} <= names:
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
    app_id = 'app.yomu.reader.network.debug' if network else 'app.yomu.reader.debug'
    if app_id not in manifest or '2.1-debug' not in manifest:
        raise ValueError('Unexpected app package or version')
    print(target.name, permissions.strip(), '· share and protected accessibility service found')


if __name__ == '__main__':
    OUTPUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as directory:
        build(Path(directory))
