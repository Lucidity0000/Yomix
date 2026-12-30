#!/usr/bin/env python3
"""Sample Yomu while a separate synthetic article app runs on an explicitly selected test device."""
import argparse
import json
import re
import subprocess
import time

VARIANTS = {
    'debug': 'app.yomu.reader.debug',
    'network-debug': 'app.yomu.reader.network.debug',
    'release': 'app.yomu.reader',
    'network-release': 'app.yomu.reader.network',
}
ARTICLES = 'org.yomu.fixture.news'


def device(serial):
    """No discovery, app installation, settings writes, input injection or log capture."""
    def command(*args):
        try:
            result = subprocess.run(['adb', '-s', serial, *args], check=False, text=True,
                                    capture_output=True, timeout=45)
        except FileNotFoundError:
            raise RuntimeError('Install Android SDK platform-tools and put adb on PATH.') from None
        except (OSError, subprocess.TimeoutExpired):
            raise RuntimeError('The selected device did not respond to adb.') from None
        if result.returncode:
            raise RuntimeError('Check that the selected test device is connected and authorized for adb.')
        return result.stdout
    return command


def integer(text, label):
    match = re.search(r'^\s*' + label + r':\s*(-?\d+)\s*$', text, re.MULTILINE)
    return int(match[1]) if match else None


def start(command, component, *extras):
    report = command('shell', 'am', 'start', '-W', '-a', 'android.intent.action.MAIN',
                     '-c', 'android.intent.category.LAUNCHER', '-n', component, *extras)
    if not re.search(r'^\s*Status:\s*ok\s*$', report, re.MULTILINE):
        raise RuntimeError('Could not launch a test app. Verify both APKs are installed.')
    state = re.search(r'^\s*LaunchState:\s*(COLD|WARM|HOT)\s*$', report, re.MULTILINE)
    return {
        'state': state[1] if state else 'UNKNOWN',
        'total_ms': integer(report, 'TotalTime'),
        'wait_ms': integer(report, 'WaitTime'),
    }


def memory(report):
    pss = re.search(r'\bTOTAL PSS:\s*(\d+)', report)
    if not pss:
        # Older Android versions use TOTAL in the first (PSS) column.
        pss = re.search(r'^\s*TOTAL:?\s+(\d+)\b', report, re.MULTILINE)
    rss = re.search(r'\bTOTAL RSS:\s*(\d+)', report)
    if not pss:
        raise RuntimeError('Android returned no app PSS. Check the Yomu process and meminfo support.')
    return int(pss[1]), int(rss[1]) if rss else None


def temperature(command):
    # BatteryManager.EXTRA_TEMPERATURE is reported in tenths of a degree Celsius.
    reading = integer(command('shell', 'dumpsys', 'battery'), 'temperature')
    return reading / 10 if reading is not None else None


def measure(command, variant, seconds):
    package = VARIANTS[variant]
    if command('get-state').strip() != 'device':
        raise RuntimeError('Select an online Android test device.')
    for app in (package, ARTICLES):
        if not command('shell', 'pm', 'path', app).strip().startswith('package:'):
            raise RuntimeError('Install the chosen Yomu variant and the test articles app first.')
    baseline = temperature(command)
    launch = start(command, package + '/app.yomu.reader.debug.ReaderActivity')
    # Only the synthetic app receives a scroll schedule. It moves its own ScrollView.
    start(command, ARTICLES + '/.TestArticles', '--ei', 'exercise_seconds', str(seconds))
    samples = []
    began = time.monotonic()
    while True:
        pss, rss = memory(command('shell', 'dumpsys', 'meminfo', '-s', package))
        temp = temperature(command)
        elapsed = time.monotonic() - began
        samples.append({'elapsed_s': round(elapsed, 2), 'pss_kib': pss, 'rss_kib': rss, 'battery_c': temp})
        if elapsed >= seconds:
            break
        time.sleep(min(2, seconds - elapsed))

    def peak(field):
        return max((row[field] for row in samples if row[field] is not None), default=None)

    return {
        'variant': variant,
        'reader_launch': launch,
        'sample_seconds': seconds,
        'sampled_peak_pss_kib': peak('pss_kib'),
        'sampled_peak_rss_kib': peak('rss_kib'),
        'battery_before_c': baseline,
        'battery_peak_c': peak('battery_c'),
        'battery_after_c': samples[-1]['battery_c'],
        'samples': samples,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--serial', required=True, help='Exact adb serial of a dedicated test device')
    parser.add_argument('--variant', choices=VARIANTS, default='debug')
    parser.add_argument('--seconds', type=int, default=30, help='Fixture duration from 5 to 180 seconds')
    args = parser.parse_args()
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.:\-_]*', args.serial):
        parser.error('Use the exact serial of one test device.')
    if not 5 <= args.seconds <= 180:
        parser.error('Choose a duration between 5 and 180 seconds.')
    try:
        summary = measure(device(args.serial), args.variant, args.seconds)
    except RuntimeError as error:
        parser.error(str(error))
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
