#!/usr/bin/env python3
"""Build and verify a local debug-only APK from the production web bundle."""
from hashlib import sha256
from base64 import b64encode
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
    # The portable reader embeds fonts, images, styles and the production bundle.
    # Only its exact inline script can run. Shared text never enters the script.
    index = (OUTPUT / 'Yomu.html').read_text(encoding='utf-8')
    scripts = re.findall(r'<script type="module">(.*?)</script>', index, re.DOTALL)
    if (len(scripts) != 1 or index.count('<head>') != 1 or index.count('<body>') != 1
            or 'appassets.androidplatform.net' not in scripts[0]):
        raise ValueError('Regenerate the portable reader before building the APK')
    digest = b64encode(sha256(scripts[0].encode('utf-8')).digest()).decode('ascii')
    policy = (f"default-src 'none'; script-src 'sha256-{digest}'; "
              "img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'")
    head = '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">'
    (target / 'index.html').write_text(index.replace('<head>', head), encoding='utf-8')
    shutil.copy(DIST / 'NOTICES.txt', target / 'NOTICES.txt')


def build(work):
    TOOLS.mkdir(parents=True, exist_ok=True)
    platform = artifact(CENTRAL + 'com/google/android/android/4.1.1.4/android-4.1.1.4.jar',
                        '84072541cbb711eff89f7277100ff854929a446dba7ceb1b195c340e0b4fd3cb')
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
    icon = work / 'res/drawable-xxxhdpi/yomu.png'
    icon.parent.mkdir(parents=True)
    shutil.copy(DIST / 'icon-192.png', icon)
    run(aapt, 'compile', '--dir', work / 'res', '-o', work / 'res.zip')
    unsigned = work / 'unsigned.apk'
    run(aapt, 'link', '-o', unsigned, '-I', platform, '--manifest', SOURCE / 'AndroidManifest.xml',
        '-A', work / 'web', work / 'res.zip')

    classes = work / 'classes'
    run('java', '-jar', compiler, '-proc:none', '-1.8', '-cp', platform, '-d', classes, SOURCE / 'ReaderActivity.java')
    run('java', '-cp', r8, 'com.android.tools.r8.D8', '--debug', '--min-api', 26,
        '--lib', platform, '--output', work, *classes.rglob('*.class'))
    with ZipFile(unsigned, 'a') as apk:
        apk.write(work / 'classes.dex', 'classes.dex', compress_type=ZIP_DEFLATED)
    key = OUTPUT / 'yomu-debug.p12'
    if not key.exists():
        run('keytool', '-genkeypair', '-keystore', key, '-storetype', 'PKCS12', '-storepass', 'android',
            '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', 2048, '-validity', 3650,
            '-dname', 'CN=Android Debug,O=Android,C=US')
        key.chmod(0o600)
    signer = work / 'signer'
    run('java', '-jar', compiler, '-proc:none', '-17', '-cp', apksig, '-d', signer, SOURCE / 'SignDebug.java')
    target = OUTPUT / 'Yomu-debug.apk'
    run('java', '-cp', f'{signer}:{apksig}', 'SignDebug', key, unsigned, target)
    with ZipFile(target) as apk:
        names = set(apk.namelist())
        if not {'classes.dex','assets/index.html','assets/NOTICES.txt','resources.arsc'} <= names:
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
    if 'uses-permission' in permissions:
        raise ValueError('Unexpected Android permissions')
    manifest = subprocess.check_output([aapt, 'dump', 'xmltree', target, '--file', 'AndroidManifest.xml'], text=True)
    required = ['.ReaderActivity', 'android.intent.action.MAIN', 'android.intent.action.SEND',
                'android.intent.action.PROCESS_TEXT', 'text/plain']
    if not all(value in manifest for value in required):
        raise ValueError('Missing launcher or Android share intent')
    print(permissions.strip(), '· both share actions found · no permissions requested')


if __name__ == '__main__':
    OUTPUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as directory:
        build(Path(directory))
