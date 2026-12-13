"""Local, immutable DB + uploads snapshots. Never hard-link the live uploads tree."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import uuid

STAMP = re.compile(r'twiiiins-\d{8}-\d{6}')
TABLES = ('users concerts contacts booking_days booking_concerts booking_tour_windows booking_wishes '
          'booking_festival_leads booking_venues booking_contacts booking_audit_logs booking_notifications').split()


def checksum(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def inventory(directory):
    if not directory.is_dir() or directory.is_symlink():
        raise ValueError('Expected a local uploads directory')
    for path in directory.iterdir():
        if path.is_symlink():
            raise ValueError('Unexpected link in uploads')
        if path.is_dir():
            yield from inventory(path)
        elif path.is_file():
            yield path
        else:
            raise ValueError('Unexpected file type in uploads')


def verify(snapshot, max_age=None):
    manifest = json.loads((snapshot / 'manifest.json').read_text(encoding='utf-8'))
    age = time.time() - manifest['created']
    if max_age and not -300 <= age <= max_age * 3600:
        raise ValueError('Backup is out of date')
    dump = snapshot / 'database.sql.gz'
    if dump.is_symlink() or checksum(dump) != manifest['database']:
        raise ValueError('Database checksum mismatch')
    with gzip.open(dump, 'rb') as stream:
        if not stream.read(1):
            raise ValueError('Empty database dump')
        while stream.read(1024 * 1024):
            pass
    uploads = snapshot / 'uploads'
    actual = {path.relative_to(uploads).as_posix(): checksum(path) for path in inventory(uploads)}
    if actual != manifest['uploads']:
        raise ValueError('Upload checksum mismatch')
    return manifest


def latest(daily):
    return max(p for p in daily.iterdir() if STAMP.fullmatch(p.name) and p.is_dir())


def publish(staged, target):
    if target.exists():
        raise FileExistsError('Duplicate backup timestamp')
    staged.rename(target)
    # Keep the original SQL-only restore path available.
    os.link(target / 'database.sql.gz', target.with_suffix('.sql.gz'))


def previous_files(daily):
    old = max((p for p in daily.iterdir() if STAMP.fullmatch(p.name) and p.is_dir()), default=None)
    if not old:
        return {}
    try:
        # Only validated local files are eligible, even if the previous manifest was replaced.
        manifest = verify(old)
        return {digest: old / 'uploads' / relative for relative, digest in manifest['uploads'].items()}
    except (OSError, ValueError, KeyError, TypeError, EOFError):
        print('Previous snapshot is damaged. Copying all uploads independently.', flush=True)
        return {}


def snapshot(root, stamp, dump, uploads, baseline=None):
    if not STAMP.fullmatch(stamp):
        raise ValueError('Bad timestamp')
    daily, monthly = root / 'daily', root / 'monthly'
    for folder in (daily, monthly):
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    previous = previous_files(daily)
    with tempfile.TemporaryDirectory(dir=root) as temporary:
        staged = Path(temporary) / stamp
        (staged / 'uploads').mkdir(parents=True)
        dump.rename(staged / 'database.sql.gz')
        files = {}
        for source in inventory(uploads):
            relative = source.relative_to(uploads)
            target = staged / 'uploads' / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            digest = checksum(source)
            candidate = previous.get(digest)
            if candidate:
                os.link(candidate, target)
            else:
                shutil.copyfile(source, target)
            files[relative.as_posix()] = digest
        manifest = dict(created=time.time(), database=checksum(staged / 'database.sql.gz'), uploads=files,
                        baseline=baseline)
        (staged / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
        verify(staged)
        publish(staged, daily / stamp)
        if stamp[15:17] == '01':
            shutil.copytree(daily / stamp, staged, copy_function=os.link)
            publish(staged, monthly / stamp)
    for folder, days in ((daily, 14), (monthly, 180)):
        for path in folder.iterdir():
            if path.stat().st_mtime >= time.time() - days * 86400:
                continue
            if STAMP.fullmatch(path.name) and path.is_dir() and not path.is_symlink():
                shutil.rmtree(path)
            elif path.name.endswith('.sql.gz') and STAMP.fullmatch(path.name[:-7]):
                path.unlink()


def summary(mysql):
    fields = [f'(SELECT COUNT(*) FROM {table})' for table in TABLES]
    fields += [f'(SELECT MAX(occurred_at) FROM {table})' for table in TABLES[-2:]]
    result = subprocess.check_output(mysql, input="SET time_zone='+00:00'; SELECT " + ','.join(fields) + ';',
                                     text=True, stderr=subprocess.DEVNULL)
    values = result.strip().split('\t')
    keys = TABLES + ['latest_audit', 'latest_notification']
    if len(values) != len(keys):
        raise ValueError('Incomplete database summary')
    return dict(zip(keys, values))


def compare(baseline, restored):
    if not baseline:
        print('No baseline. Manual comparison required.')
        return
    for key, value in restored.items():
        before, after = baseline['before'][key], baseline['after'][key]
        if before != after:
            print(key, 'changed during backup. Manual comparison required.')
        elif value != before:
            raise ValueError('Restored value differs from baseline: ' + key)


def rehearse(folder):
    manifest = verify(folder)
    name = 'twiiiins-rehearsal-' + uuid.uuid4().hex
    # No host ports, bind mounts, application processes or production credentials.
    container = subprocess.check_output([
        'docker', 'run', '-d', '--network=none', '--name', name, '--tmpfs', '/var/lib/mysql',
        '-e', 'MYSQL_ALLOW_EMPTY_PASSWORD=yes', '-e', 'MYSQL_DATABASE=rehearsal', 'mysql:8.0.43'
    ], text=True).strip()
    mysql = ['docker', 'exec', '-i', container, 'mysql', '--protocol=tcp', '-h127.0.0.1',
             '-uroot', '-N', '-B', 'rehearsal']
    try:
        for _ in range(120):
            if subprocess.run(mysql + ['-e', 'SELECT 1'], capture_output=True).returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError('Rehearsal database did not start')
        with gzip.open(folder / 'database.sql.gz', 'rb') as dump, subprocess.Popen(
                mysql, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as restore:
            with restore.stdin:
                shutil.copyfileobj(dump, restore.stdin)
            if restore.wait():
                raise RuntimeError('Could not restore SQL')
        restored = summary(mysql)
        print(json.dumps(restored))
        compare(manifest.get('baseline'), restored)
    finally:
        subprocess.run(['docker', 'rm', '-fv', container], check=True, stdout=subprocess.DEVNULL)


def export(folder, recipient, output):
    if not re.fullmatch('[0-9A-Fa-f]{40}', recipient):
        raise ValueError('Specify a full public key fingerprint')
    verify(folder)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        encrypted = Path(temp) / 'snapshot.gpg'
        with subprocess.Popen(['tar', '-C', str(folder), '-cf', '-', 'database.sql.gz', 'uploads', 'manifest.json'],
                              stdout=subprocess.PIPE) as tar:
            with tar.stdout:
                subprocess.run(['gpg', '--batch', '--trust-model', 'always', '--recipient', recipient,
                                '--output', str(encrypted), '--encrypt'], stdin=tar.stdout, check=True)
            if tar.wait():
                raise RuntimeError('Could not archive snapshot')
        os.link(encrypted, output)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest='action', required=True)
    create = commands.add_parser('create')
    create.add_argument('root', type=Path)
    create.add_argument('stamp')
    create.add_argument('dump', type=Path)
    create.add_argument('uploads', type=Path)
    create.add_argument('before')
    commands.add_parser('summary')
    for command in ('check', 'rehearse', 'export'):
        cmd = commands.add_parser(command)
        cmd.add_argument('folder', type=Path)
        if command == 'export':
            cmd.add_argument('recipient')
            cmd.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.action in ('create', 'summary'):
        current = summary(['docker', 'compose', 'exec', '-T', 'db', 'sh', '-c',
                           'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -N -B -u root "$MYSQL_DATABASE"'])
        if args.action == 'summary':
            print(json.dumps(current))
            return
        snapshot(args.root, args.stamp, args.dump, args.uploads, dict(before=json.loads(args.before), after=current))
    elif args.action == 'check':
        verify(latest(args.folder), max_age=30)
    elif args.action == 'rehearse':
        rehearse(args.folder)
    else:
        export(args.folder, args.recipient, args.output)
    print('Backup operation succeeded')


if __name__ == '__main__':
    main()
