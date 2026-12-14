#!/usr/bin/env python3
"""Resolve an existing fleet config privately, pin its image and apply public tuning.

Usage: prepare-crawler-runtime.py PROJECT ENV RELEASE SHA SERVICE [SERVICE ...] -- COMPOSE_FILE ...
Does not start containers. Existing containers supply the authoritative secrets.
"""
import json
import os
from pathlib import Path
import subprocess
import sys


def prepare(project, env_file, release, sha, services, compose_files):
    if len(sha) != 40 or any(c not in '0123456789abcdef' for c in sha):
        raise ValueError('Full committed image SHA required')
    os.umask(0o077)
    release = Path(release)
    runtime = release / 'runtime'
    runtime.mkdir(parents=True, exist_ok=True)
    args = ['docker', 'compose', '-p', project, '--env-file', env_file]
    for filename in compose_files:
        args += ['-f', filename]
    config = json.loads(subprocess.check_output(args + ['config', '--format', 'json'], text=True))
    # Actual running config retains private extras that an older env file may lack.
    for service in services:
        container = json.loads(subprocess.check_output(['docker', 'inspect', f'{project}-{service}-1'], text=True))[0]
        spec = config['services'][service]
        spec.pop('build', None)
        spec['image'] = container['Image']
        spec['environment'] = dict(value.split('=', 1) for value in container['Config']['Env'])
    def literal(value):
        if isinstance(value, str): return value.replace('$', '$$')
        if isinstance(value, dict): return {k: literal(v) for k, v in value.items()}
        if isinstance(value, list): return [literal(v) for v in value]
        return value
    rollback = runtime / 'rollback.json'
    if rollback.exists():
        raise RuntimeError('Rollback configuration already exists; choose a fresh runtime directory')
    rollback.write_text(json.dumps(literal(config)))
    profile = json.loads((Path(__file__).resolve().parents[1] / 'deploy/crawler-small-fleet.json').read_text())
    for service in services:
        spec = config['services'][service]
        spec['image'] = f'growthx-crawler:{sha}'
        spec['stop_grace_period'] = '3m'
        spec['environment'].update(profile)
        spec['environment'].update(GIT_COMMIT=sha, GIT_BRANCH='codex/crawler-capacity-safety', WORKER_MODE=str(service == 'worker').lower())
    (runtime / 'compose.json').write_text(json.dumps(literal(config)))
    print(f'Prepared {project}: {", ".join(services)}; private configuration retained')


if __name__ == '__main__':
    args = sys.argv[1:]
    divider = args.index('--')
    prepare(*args[:4], args[4:divider], args[divider + 1:])
