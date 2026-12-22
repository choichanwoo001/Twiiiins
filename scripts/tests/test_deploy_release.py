import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import deploy_release as release


@unittest.skipIf(os.name == 'nt', 'requires native POSIX symlinks')
class DeployTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(tmp.name)
        self.stage = Path('incoming')
        self.old = Path('frontend/releases/old')
        self.old.mkdir(parents=True)
        (self.old / 'index.html').write_text('working')
        release.switch(self.old)
        for folder, text in [(Path('.'), 'old'), (self.stage, 'new')]:
            for name in (*release.CONFIG, 'scripts/site-smoke.py',
                         *(f'scripts/migrate-{step}.sql' for step in release.MIGRATIONS)):
                path = folder / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(text)
        self.calls = []
        self.fail = ''
        self.recovery_failure = False
        guard = patch.object(release, 'run', side_effect=self.run_command)
        guard.start()
        self.addCleanup(guard.stop)

    def run_command(self, *args, **kwargs):
        cmd = ' '.join(map(str, args))
        self.calls.append(cmd)
        if self.fail and self.fail in cmd:
            self.fail = ''
            raise InterruptedError(cmd)
        if self.recovery_failure and 'override.yml' in cmd:
            raise RuntimeError('recovery failed')
        if args[0] == 'tar':
            (args[-1] / 'index.html').write_text('candidate')
        if 'mysqldump' in cmd:
            kwargs['stdout'].write(b'dump')
        return subprocess.CompletedProcess(args, 0, 'sha256:previous' if 'inspect' in cmd else b'<div id="app"></div>')

    def test_mid_release_failures_restore_and_verify_before_clearing_marker(self):
        for i, step in enumerate(['pull backend', 'mysqldump', 'mysql -u', 'up -d --no-deps',
                                  'certbot-renew', 'nginx -t', 'backup.sh', 'site-smoke', 'post-deploy-monitor']):
            with self.subTest(step=step):
                self.calls.clear()
                self.fail = step
                with self.assertRaises(InterruptedError):
                    release.deploy(self.stage, 'a'*40 + '-1-' + str(i))
                self.assertEqual(release.DIST.resolve(), self.old.resolve())
                for name in (*release.CONFIG, 'scripts/site-smoke.py'):
                    self.assertEqual(Path(name).read_text(), 'old')
                self.assertFalse(release.PENDING.exists())
                self.assertEqual(self.calls[-1], 'python3 scripts/site-smoke.py https://twiiiins.com')
                self.assertTrue(any('certbot-renew-ok' in call for call in self.calls))
                self.assertTrue(any('override.yml' in call for call in self.calls))

    def test_legacy_crash_between_rename_and_symlink(self):
        release.DIST.unlink()
        self.old.rename(release.DIST)
        legacy = release.RELEASES / 'legacy-first'
        release.save_previous(self.stage, legacy)
        release.DIST.rename(legacy)
        release.recover()
        self.assertEqual((release.DIST / 'index.html').read_text(), 'working')
        self.assertFalse(release.PENDING.exists())

    def test_unverified_certificate_preserves_pending_marker(self):
        release.save_previous(self.stage, None)
        self.fail = 'certbot-renew-ok'
        with self.assertRaises(InterruptedError):
            release.recover()
        self.assertTrue(release.PENDING.exists())

    def test_recovery_failure_survives_restart_and_same_sha_redeployment(self):
        self.fail = 'site-smoke'
        self.recovery_failure = True
        with self.assertRaisesRegex(RuntimeError, 'recovery failed'):
            release.deploy(self.stage, 'a'*40 + '-1-1')
        self.assertTrue(release.PENDING.exists())
        self.recovery_failure = False
        self.calls.clear()
        release.deploy(self.stage, 'a'*40 + '-1-2')
        self.assertIn('override.yml', self.calls[0])
        self.assertFalse(release.PENDING.exists())
        self.assertEqual((release.DIST / 'index.html').read_text(), 'candidate')
        release.deploy(self.stage, 'a'*40 + '-1-3')
        self.assertTrue((release.RELEASES / ('a'*40 + '-1-2') / 'index.html').is_file())
        self.assertIn('post-deploy-monitor', self.calls[-1])
