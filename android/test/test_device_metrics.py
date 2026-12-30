"""Test parser compatibility and the complete command list without an Android device."""
import json
import unittest
from unittest.mock import patch
import device_metrics as metrics


class DeviceMetricsTest(unittest.TestCase):
    def test_legacy_and_missing_readings(self):
        self.assertEqual(metrics.memory('\n  TOTAL    46120    20480     0\n'), (46120, None))
        self.assertIsNone(metrics.temperature(lambda *_: 'status: 1'))
        self.assertEqual(metrics.temperature(lambda *_: '  temperature: -4\n'), -0.4)
        with self.assertRaises(RuntimeError):
            metrics.memory('No process found')

    def test_no_device_discovery_or_mutations(self):
        commands = []
        temperatures = iter((300, 303, 311, 306))
        pss = iter((50000, 61234, 55000))

        def command(*args):
            commands.append(args)
            if args == ('get-state',):
                return 'device\n'
            if args[:3] == ('shell', 'pm', 'path'):
                return 'package:/data/app/fixture.apk\n'
            if args[:3] == ('shell', 'am', 'start'):
                return 'Status: ok\nLaunchState: WARM\nTotalTime: 318\nWaitTime: 327\n'
            if args == ('shell', 'dumpsys', 'battery'):
                return 'temperature: ' + str(next(temperatures))
            if args == ('shell', 'dumpsys', 'meminfo', '-s', 'app.yomu.reader.debug'):
                return 'TOTAL PSS:     %d   TOTAL RSS:  99118\n' % next(pss)
            self.fail('Unexpected adb operation')

        with patch('device_metrics.time.monotonic', side_effect=[10, 11, 13, 15]), \
                patch('device_metrics.time.sleep'):
            summary = metrics.measure(command, 'debug', 5)
        self.assertEqual(summary['reader_launch'], {'state': 'WARM', 'total_ms': 318, 'wait_ms': 327})
        self.assertEqual(summary['battery_peak_c'], 31.1)
        self.assertEqual(summary['battery_after_c'], 30.6)
        self.assertEqual(summary['sampled_peak_pss_kib'], 61234)
        self.assertEqual(summary['sampled_peak_rss_kib'], 99118)
        self.assertNotIn('/data/app', json.dumps(summary))
        launches = [c for c in commands if c[:3] == ('shell', 'am', 'start')]
        self.assertEqual(len(launches), 2)
        self.assertEqual(launches[1][-4:], ('org.yomu.fixture.news/.TestArticles', '--ei', 'exercise_seconds', '5'))
        for launch in launches:
            self.assertNotIn('-S', launch)

    def test_explicit_serial_required(self):
        with patch('device_metrics.subprocess.run') as invoke:
            invoke.return_value.returncode = 0
            invoke.return_value.stdout = 'device'
            metrics.device('emulator-5554')('get-state')
            self.assertEqual(invoke.call_args.args[0], ['adb', '-s', 'emulator-5554', 'get-state'])


if __name__ == '__main__':
    unittest.main()
