"""Run from the OCI app directory. The recovery marker survives a killed runner or host."""
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time

CONFIG = ('.env', 'docker-compose.yml', 'aws/nginx/nginx.conf', 'aws/init-letsencrypt.sh')
DIST = Path('frontend/dist')
RELEASES = Path('frontend/releases')
PENDING = Path('.deploy-pending')
PREVIOUS = Path('.deploy-previous')
SITE = 'https://twiiiins.com'
MIGRATIONS = ('newsletter', 'translations', 'booking', 'optimistic-locking')


def run(*args, **options):
    return subprocess.run(args, check=True, **options)


def compose(*args, **options):
    return run('docker', 'compose', *args, **options)


def install(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(target.name + '.next')
    shutil.copy2(source, tmp)
    tmp.replace(target)


def switch(release):
    if not (release / 'index.html').stat().st_size:
        raise RuntimeError('Missing frontend')
    link = DIST.with_name('dist.next')
    link.unlink(missing_ok=True)
    link.symlink_to(release.resolve(), target_is_directory=True)
    link.replace(DIST)


def save_previous(stage):
    previous = DIST.resolve(strict=True)
    if not (previous / 'index.html').is_file():
        raise RuntimeError('No previous release to restore')
    # Tag the running image by immutable ID before pulling, including same-SHA reruns.
    image = run('docker', 'inspect', '--format={{.Image}}', 'twiiiins-backend',
                capture_output=True, text=True).stdout.strip()
    run('docker', 'tag', image, 'twiiiins-backend:prev')
    backup = stage / 'rollback'
    backup.mkdir()
    for name in CONFIG:
        if Path(name).is_file():
            install(Path(name), backup / name)
    for name in CONFIG[:3]:
        if not (backup / name).is_file():
            raise RuntimeError('Previous deployment configuration incomplete')
    for path in (stage / 'scripts').iterdir():
        if path.is_file() and (Path('scripts') / path.name).is_file():
            install(Path('scripts') / path.name, backup / 'scripts' / path.name)
    (backup / 'frontend').write_text(str(previous))
    (backup / 'override.yml').write_text('services:\n  backend:\n    image: twiiiins-backend:prev\n')
    backup.rename(PENDING)


def verify(guard, monitor):
    compose('exec', '-T', '--interactive=false', 'nginx', 'nginx', '-t')
    compose('exec', '-T', '--interactive=false', 'nginx', 'nginx', '-s', 'reload')
    compose('exec', '-T', '--interactive=false', 'nginx', 'sh', '-ec',
            'nginx -T 2>/dev/null | grep -q "location = /" && grep -q \'<div id="app"></div>\' /usr/share/nginx/html/index.html')
    for path in ('/index.html', '/', '/Website_logo.jpg', '/health'):
        response = run('curl', '-fsSL', '--max-time', '25', '--retry', '5', '--retry-delay', '5',
                       SITE + path, stdout=subprocess.PIPE)
        if path in ('/index.html', '/') and b'<div id="app"></div>' not in response.stdout:
            raise RuntimeError('Invalid frontend')
    run('python3', guard / 'site-smoke.py', SITE)
    if monitor:
        run('python3', guard / 'post-deploy-monitor.py', SITE, '--duration', '180', '--interval', '15',
            '--max-consecutive-failures', '3', '--max-5xx', '5')


def recover(guard):
    previous = Path((PENDING / 'frontend').read_text())
    for path in PENDING.rglob('*'):
        name = path.relative_to(PENDING)
        if path.is_file() and (str(name) in CONFIG or name.parts[0] == 'scripts'):
            install(path, name)
    if DIST.is_symlink() or not DIST.exists():
        switch(previous)
    compose('-f', 'docker-compose.yml', '-f', str(PENDING / 'override.yml'),
            'up', '-d', '--no-deps', '--pull', 'never', '--wait', '--wait-timeout', '180', 'backend')
    compose('up', '-d', '--force-recreate', '--no-deps', 'nginx')
    compose('up', '-d', '--force-recreate', 'certbot')
    verify(guard, monitor=False)
    finish()
    print('Previous release restored and verified. Database unchanged by rollback.', flush=True)


def finish():
    if PREVIOUS.exists():
        shutil.rmtree(PREVIOUS)
    PENDING.rename(PREVIOUS)


def activate(stage, release):
    for name in CONFIG:
        install(stage / name, Path(name))
    for path in (stage / 'scripts').iterdir():
        if path.is_file():
            install(path, Path('scripts') / path.name)
    compose('config', stdout=subprocess.DEVNULL)
    compose('pull', 'backend')
    compose('stop', 'backend')
    Path('backups').mkdir(exist_ok=True)
    sql = Path('backups') / f'pre-newsletter-{release.name}.sql'
    with sql.open('xb') as out:
        compose('exec', '-T', '--interactive=false', 'db', 'sh', '-c',
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction --no-tablespaces "$MYSQL_DATABASE"',
                stdout=out)
    if not sql.stat().st_size:
        raise RuntimeError('Empty pre-migration dump')
    for migration in MIGRATIONS:
        with Path(f'scripts/migrate-{migration}.sql').open('rb') as source:
            compose('exec', '-T', 'db', 'sh', '-c',
                    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -u root "$MYSQL_DATABASE"', stdin=source)
    compose('up', '-d', '--no-deps', '--wait', '--wait-timeout', '180', 'backend')
    switch(release)
    compose('up', '-d', '--force-recreate', '--no-deps', 'nginx')
    run('docker', 'run', '--rm', '-v', str(Path('aws/nginx/data/certbot/www').resolve()) + ':/var/www/certbot',
        'alpine:3.20', 'mkdir', '-p', '/var/www/certbot/.well-known/acme-challenge')
    compose('up', '-d', '--force-recreate', 'certbot')
    for _ in range(12):
        try:
            compose('exec', '-T', '--interactive=false', 'certbot', 'test', '-e', '/tmp/certbot-renew-ok')
            break
        except subprocess.CalledProcessError:
            time.sleep(5)
    else:
        raise RuntimeError('Certificate check failed')
    run('/bin/bash', 'scripts/twiiiins-db-backup.sh')
    verify(stage / 'scripts', monitor=True)


def deploy(stage, release_id):
    if PENDING.exists():
        recover(stage / 'scripts')
    if not re.fullmatch('[a-f0-9]{40}-[0-9]+-[0-9]+', release_id):
        raise ValueError('Invalid release ID')
    RELEASES.mkdir(parents=True, exist_ok=True)
    release = RELEASES / release_id
    release.mkdir(mode=0o755)
    release.chmod(0o755)
    run('tar', '-xzpf', stage / 'frontend-dist.tar.gz', '-C', release)
    if not (release / 'index.html').stat().st_size:
        raise RuntimeError('Missing frontend artifact')
    if not DIST.is_symlink():
        # Preserve the original directory on legacy hosts.
        legacy = RELEASES / ('legacy-' + release_id)
        DIST.rename(legacy)
        try:
            switch(legacy)
        except BaseException:
            legacy.rename(DIST)
            raise
    save_previous(stage)
    try:
        activate(stage, release)
        finish()
    except BaseException:
        if PENDING.exists():
            recover(stage / 'scripts')
        raise
    protected = {release.resolve(), Path((PREVIOUS / 'frontend').read_text())}
    older = sorted(RELEASES.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
    for path in older[3:]:
        if path.is_dir() and not path.is_symlink() and path.resolve() not in protected and re.fullmatch(
                '[a-f0-9]{40}(-[0-9]+-[0-9]+)?', path.name):
            shutil.rmtree(path)


def interrupted(signum, frame):
    raise InterruptedError('Deployment interrupted')


if __name__ == '__main__':
    os.umask(0o077)
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, interrupted)
    if sys.argv[1:] == ['--recover']:
        if PENDING.exists():
            recover(Path('scripts'))
    else:
        incoming = Path(sys.argv[1])
        deploy(incoming, sys.argv[2])
