import gzip
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backup_snapshot as backup


class BackupTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.source = self.root / 'uploads'
        self.source.mkdir()
        (self.source / 'photo.jpg').write_bytes(b'one')
        (self.source / 'other.pdf').write_bytes(b'two')

    def create(self, day, sql=b'SELECT 1;'):
        dump = self.root / 'dump'
        dump.write_bytes(gzip.compress(sql))
        stamp = f'twiiiins-202612{day:02d}-040000'
        backup.snapshot(self.root, stamp, dump, self.source)
        return self.root / 'daily' / stamp

    def test_snapshots_are_immutable_and_only_changes_are_copied(self):
        first = self.create(1)
        (self.source / 'photo.jpg').write_bytes(b'changed')
        second = self.create(2)
        self.assertTrue((first / 'uploads/other.pdf').samefile(second / 'uploads/other.pdf'))
        self.assertFalse((first / 'uploads/photo.jpg').samefile(second / 'uploads/photo.jpg'))
        self.assertTrue((first / 'database.sql.gz').samefile(first.with_suffix('.sql.gz')))
        self.assertEqual(backup.verify(first), backup.verify(self.root / 'monthly' / first.name))
        self.assertEqual(backup.latest(self.root / 'daily'), second)
        with patch.object(time, 'time', return_value=time.time() + 31 * 3600):
            with self.assertRaisesRegex(ValueError, 'out of date'):
                backup.verify(second, 30)
        for path in (first, first.with_suffix('.sql.gz')):
            os.utime(path, (0, 0))
        self.create(3)
        self.assertFalse(first.exists())
        backup.verify(self.root / 'monthly' / first.name)

    def test_damaged_previous_manifest_does_not_block_a_new_snapshot(self):
        first = self.create(1)
        (first / 'manifest.json').write_text('{')
        second = self.create(2)
        self.assertFalse((first / 'uploads/other.pdf').samefile(second / 'uploads/other.pdf'))
        backup.verify(second)

    def test_check_restored_counts_against_stable_baseline(self):
        baseline = dict(before={'users': '3'}, after={'users': '3'})
        backup.compare(baseline, {'users': '3'})
        with self.assertRaisesRegex(ValueError, 'users'):
            backup.compare(baseline, {'users': '2'})

    def test_reject_empty_dump_and_corrupt_files(self):
        good = self.create(2)
        with self.assertRaisesRegex(ValueError, 'Empty'):
            self.create(3, b'')
        self.assertEqual(backup.latest(self.root / 'daily'), good)
        (good / 'uploads/photo.jpg').unlink()
        with self.assertRaisesRegex(ValueError, 'Upload'):
            backup.verify(good)
        (good / 'database.sql.gz').write_bytes(b'corrupt')
        with self.assertRaisesRegex(ValueError, 'Database'):
            backup.verify(good)

    @unittest.skipUnless(os.getenv('REHEARSE_MYSQL') == '1', 'opt in to isolated Docker rehearsal')
    def test_rehearse(self):
        sql = ''.join(f'CREATE TABLE {table} (occurred_at DATETIME); INSERT INTO {table} VALUES (NOW());'
                      for table in backup.TABLES)
        backup.rehearse(self.create(1, sql.encode()))
