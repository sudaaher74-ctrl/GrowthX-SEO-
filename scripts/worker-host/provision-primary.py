#!/usr/bin/env python3
"""Provision the approved IMMUNITY09 private endpoint; secrets stay outside Git.

Run on IMMUNITY03: provision-primary.py COMMITTED_SOURCE IMAGE WORKER_PUBLIC_KEY
Output files in ~/growthx-desktop/private/worker09 are transferred via trusted SSH.
"""
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys

os.umask(0o077)
source, image, public_key = sys.argv[1:]
assert image.startswith('growthx-crawler:') and len(image.split(':')[1]) == 40
private = Path.home() / 'growthx-desktop/private/worker09'
private.mkdir(parents=True, exist_ok=True)

def run(args, text=None):
    result = subprocess.run(args, input=text, text=True, capture_output=True)
    if result.returncode:
        # Do not print commands, credentials or server error strings containing SQL.
        raise SystemExit('Worker provisioning command failed; inspect protected host logs.')
    return result.stdout.strip()

def inspect(name):
    return json.loads(run(['docker', 'inspect', name]))[0]

pg = inspect('growthx-desktop-postgres-1')
redis = inspect('growthx-desktop-redis-1')
for container, port in [(pg, '5432/tcp'), (redis, '6379/tcp')]:
    assert container['HostConfig']['PortBindings'][port] == [{'HostIp': '127.0.0.1', 'HostPort': port.split('/')[0]}]
env = dict(x.split('=', 1) for x in inspect('growthx-desktop-api-1')['Config']['Env'])
from urllib.parse import urlsplit, unquote
redis_admin = unquote(urlsplit(env['REDIS_URL']).password or '')

credentials = private / 'credentials.json'
if credentials.exists():
    values = json.loads(credentials.read_text())
else:
    values = {name: secrets.token_hex(32) for name in ['database', 'redis', 'mount', 'jwt', 'encryption']}
    credentials.write_text(json.dumps(values))
role = 'reigel_worker09'
password = values['database']
sql = f"""
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='{role}') THEN CREATE ROLE {role} LOGIN; END IF; END $$;
ALTER ROLE {role} PASSWORD '{password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT CONNECT ON DATABASE growthx_crawler TO {role};
GRANT USAGE ON SCHEMA public TO {role};
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO {role};
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO {role};
ALTER DEFAULT PRIVILEGES FOR ROLE growthx IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO {role};
ALTER DEFAULT PRIVILEGES FOR ROLE growthx IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO {role};
"""
run(['docker', 'exec', '-i', 'growthx-desktop-postgres-1', 'psql', '-U', 'growthx', '-d', 'growthx_crawler', '-v', 'ON_ERROR_STOP=1'], sql)
def redis_command(*args):
    auth = ['-e', 'REDISCLI_AUTH=' + redis_admin] if redis_admin else []
    return run(['docker', 'exec', *auth, 'growthx-desktop-redis-1', 'redis-cli', *args])
assert redis_command('ACL', 'SETUSER', role, 'reset', 'on', '>' + values['redis'], '~*', '&*', '+@all',
    '-acl', '-config', '-flushall', '-flushdb', '-shutdown', '-debug', '-module', '-replicaof', '-slaveof', '-migrate', '-restore') == 'OK'
assert redis_command('CONFIG', 'SET', 'aclfile', '/data/worker-users.acl') == 'OK'
assert redis_command('ACL', 'SAVE') == 'OK'
# Persist the ACL path for the next ordinary Redis restart without restarting it now.
release = Path((Path.home() / 'growthx-desktop/runtime/release.txt').read_text().strip())
if not release.is_absolute():
    release = Path.home() / 'growthx-desktop/releases' / str(release)
config_path = release / 'runtime/compose.json'
config = json.loads(config_path.read_text())
command = config['services']['redis']['command']
assert isinstance(command, list)
if '--aclfile' not in command:
    command += ['--aclfile', '/data/worker-users.acl']
    config_path.write_text(json.dumps(config))

key_path = private / 'authorized_keys'
key_path.write_text(Path(public_key).read_text())
key_path.chmod(0o644)
marker = values['mount']
run(['docker', 'exec', 'growthx-desktop-api-1', 'node', '-e',
     "require('fs').writeFileSync('/app/storage/snapshots/.reigel-volume-id',process.argv[1]+'\\n')", marker])
bridge_image = 'reigel-snapshot-ssh:' + image.split(':')[1]
run(['docker', 'build', '-t', bridge_image, str(Path(source) / 'scripts/worker-host'), '-f', str(Path(source) / 'scripts/worker-host/Dockerfile.snapshot-ssh')])
run(['docker', 'volume', 'create', 'reigel-worker-ssh-hostkeys'])
existing = subprocess.run(['docker', 'inspect', 'reigel-worker-snapshot-ssh'], capture_output=True)
if existing.returncode == 0:
    assert json.loads(existing.stdout)[0]['Config']['Image'] == bridge_image
else:
    run(['docker', 'run', '-d', '--name', 'reigel-worker-snapshot-ssh', '--network', 'host', '--restart', 'unless-stopped',
         '--mount', 'source=growthx-desktop_crawler_snapshots,target=/srv/sftp/app/storage/snapshots',
         '--mount', 'source=reigel-worker-ssh-hostkeys,target=/run/hostkeys',
         '--mount', f'type=bind,source={key_path},target=/run/authorized_keys,readonly',
         '-e', 'SSH_LISTEN_ADDRESS=100.72.87.71', '-e', 'SSH_ALLOWED_SOURCE=100.119.212.11',
         '-e', 'SSH_DB_HOST=127.0.0.1', '-e', 'SSH_REDIS_HOST=127.0.0.1', bridge_image])
import time
time.sleep(2)
host_key = run(['docker', 'exec', 'reigel-worker-snapshot-ssh', 'cat', '/run/hostkeys/ssh_host_ed25519_key.pub'])
(private / 'known_hosts').write_text('[100.72.87.71]:2222 ' + host_key + '\n')
worker_env = {
    'NODE_ENV': 'production', 'WORKER_MODE': 'true', 'WORKER_ROLES': 'crawl', 'SCHEDULER_ENABLED': 'false',
    'DATABASE_URL': f'postgresql://{role}:{password}@127.0.0.1:15432/growthx_crawler',
    'DIRECT_URL': f'postgresql://{role}:{password}@127.0.0.1:15432/growthx_crawler',
    'REDIS_URL': f'redis://{role}:{values["redis"]}@127.0.0.1:16379',
    'JWT_SECRET': values['jwt'], 'ENCRYPTION_KEY': values['encryption'],
    'STORAGE_PROVIDER': 'local', 'LOCAL_STORAGE_PATH': '/app/storage/snapshots',
    'SNAPSHOT_REQUIRE_MOUNT': 'true', 'SNAPSHOT_MOUNT_ID': marker,
    'CRAWL_FAIR_SCHEDULING': 'true', 'CRAWL_SPLIT_RENDER_QUEUE': 'true', 'CRAWL_UNLIMITED_PAGES': 'false',
    'CRAWLER_WORKER_CONCURRENCY': '2', 'CRAWLER_JOB_CONCURRENCY': '1',
    'MAX_PLAYWRIGHT_CONCURRENCY': '1', 'MAX_RENDER_CONCURRENCY': '1',
    'CRAWL_DISPATCH_WINDOW': '8', 'CRAWL_TENANT_PAGE_SLOTS': '4',
    'STORE_HTML_IN_DB': 'homepage', 'CRAWL_RETENTION_KEEP_HTML': '1',
    'GIT_COMMIT': image.split(':')[1], 'GIT_BRANCH': 'codex/google-signin-no-link-prompt',
}
(private / 'worker.env').write_text(''.join(f'{k}={v}\n' for k, v in worker_env.items()))
(private / 'host.conf').write_text(f'PRIMARY_ADDRESS=100.72.87.71\nSNAPSHOT_HOST_PATH=/mnt/reigel-snapshots\nSNAPSHOT_MOUNT_ID={marker}\nWORKER_IMAGE={image}\n')
print('Provisioned restricted endpoint and dedicated credentials; PostgreSQL/Redis bindings unchanged.')
