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
source, image, public_key = sys.argv[1:4]
apply_redis_startup = '--apply-redis-startup' in sys.argv[4:]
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
# Redis 7's aclfile setting is immutable at runtime. Export the current ACLs
# (including the existing default user) without restarting the live queue.
# The persisted Compose argument below loads this file after applying the
# changed Redis container configuration, not merely restarting its old container.
acl = redis_command('ACL', 'LIST')
assert any(line.startswith('user ' + role + ' ') for line in acl.splitlines())
run(['docker', 'exec', '-i', '--user', 'redis', 'growthx-desktop-redis-1', 'sh', '-c',
     'umask 077; cat > /data/worker-users.acl'], acl + '\n')
# Persist the ACL path before reconciling the existing container startup command.
release = Path((Path.home() / 'growthx-desktop/runtime/release.txt').read_text().strip())
if not release.is_absolute():
    release = Path.home() / 'growthx-desktop/releases' / str(release)
# A release may already be prepared while its predecessor is still live.
# Persist in both so the next API activation cannot lose the Redis boot setting.
target = Path.home() / 'growthx-desktop/releases' / image.split(':')[1]
for candidate in {release, target}:
    config_path = candidate / 'runtime/compose.json'
    if not config_path.exists():
        continue
    config = json.loads(config_path.read_text())
    command = config['services']['redis']['command']
    assert isinstance(command, list)
    if '--aclfile' not in command:
        command += ['--aclfile', '/data/worker-users.acl']
        config_path.write_text(json.dumps(config))

if apply_redis_startup and '--aclfile' not in (redis['Config'].get('Cmd') or []):
    # Reconcile the live container only with empty queues. Existing Redis data
    # and append-only persistence stay on the same volume; API/PostgreSQL stay up.
    probe = """const {Queue}=require('bullmq');const Redis=require('ioredis');
const c=new Redis(process.env.REDIS_URL,{maxRetriesPerRequest:null});
(async()=>{for(const n of ['crawl-jobs','page-fetch','page-render','github-engineer','ai-visibility-journeys','backlink-verification']){
const q=new Queue(n,{connection:c});const x=await q.getJobCounts('waiting','active','delayed','prioritized');
await q.close();if(Object.values(x).some(n=>n>0))throw Error('Queues are not idle');}
await c.quit();})().catch(()=>process.exit(1));"""
    run(['docker', 'exec', 'growthx-desktop-api-1', 'node', '-e', probe])
    live_config = release / 'runtime/compose.json'
    project_name = json.loads(live_config.read_text())['name']
    run(['docker', 'compose', '-p', project_name, '-f', str(live_config), 'up', '-d', '--no-deps', 'redis'])
    import time
    for _ in range(30):
        try:
            if redis_command('PING') == 'PONG':
                break
        except SystemExit:
            pass
        time.sleep(1)
    else:
        raise SystemExit('Redis did not recover; inspect the protected runtime configuration.')
    applied = inspect('growthx-desktop-redis-1')
    assert '--aclfile' in applied['Config']['Cmd']
    assert applied['HostConfig']['PortBindings'] == redis['HostConfig']['PortBindings']
    assert run(['docker', 'exec', '-e', 'REDISCLI_AUTH=' + values['redis'],
                'growthx-desktop-redis-1', 'redis-cli', '--user', role, 'PING']) == 'PONG'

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
