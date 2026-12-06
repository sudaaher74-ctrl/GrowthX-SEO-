#!/bin/sh
set -eu
# Dedicated key-only SFTP and forwarding endpoint. No app/database secrets live here.
: "${SSH_LISTEN_ADDRESS:?set an explicit private address}"
: "${SSH_ALLOWED_SOURCE:?set the worker address or staging network CIDR}"
: "${SSH_DB_HOST:?set the PostgreSQL destination}"
: "${SSH_REDIS_HOST:?set the Redis destination}"
for value in "$SSH_LISTEN_ADDRESS" "$SSH_ALLOWED_SOURCE" "$SSH_DB_HOST" "$SSH_REDIS_HOST"; do
  case "$value" in *[!a-zA-Z0-9./:_-]*|'') echo 'invalid bridge configuration' >&2; exit 1;; esac
done
test -s /run/authorized_keys
if test ! -s /run/hostkeys/ssh_host_ed25519_key; then
  umask 077
  ssh-keygen -q -t ed25519 -N '' -f /run/hostkeys/ssh_host_ed25519_key
fi
cat > /run/reigel-sshd.conf <<CONFIG
Port 2222
ListenAddress $SSH_LISTEN_ADDRESS
HostKey /run/hostkeys/ssh_host_ed25519_key
AuthorizedKeysFile /run/authorized_keys
PubkeyAuthentication yes
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
UsePAM no
PermitRootLogin no
AllowUsers worker@$SSH_ALLOWED_SOURCE
AllowTcpForwarding local
PermitOpen $SSH_DB_HOST:5432 $SSH_REDIS_HOST:6379
PermitListen none
GatewayPorts no
AllowAgentForwarding no
X11Forwarding no
PermitTTY no
ChrootDirectory /srv/sftp
ForceCommand internal-sftp -d /app/storage/snapshots
Subsystem sftp internal-sftp
LogLevel VERBOSE
CONFIG
/usr/sbin/sshd -t -f /run/reigel-sshd.conf
exec /usr/sbin/sshd -D -e -f /run/reigel-sshd.conf
