# IMMUNITY09 worker rollout gates

Production deployment of this endpoint requires explicit approval. Staging uses
an internal Docker network with no published ports and synthetic data only.

## Proposed production path

- Run the key-only SSH/SFTP endpoint on IMMUNITY03, listening only on its
  Tailscale address at TCP 2222, and accepting the IMMUNITY09 address only.
- Mount the existing snapshot volume at `/srv/sftp/app/storage/snapshots` in the
  endpoint. SFTP is chrooted. Its UID 1000 matches the current app snapshot writer.
- PostgreSQL and Redis remain bound to host loopback. The endpoint uses host
  networking, with `SSH_DB_HOST=127.0.0.1` and `SSH_REDIS_HOST=127.0.0.1`.
  Its SSH policy permits forwarding only to ports 5432 and 6379.
- Pin the endpoint host key on IMMUNITY09 using the public key retrieved through
  the existing trusted IMMUNITY03 connection. Use a dedicated worker key outside
  Git; do not disable host-key checking or copy the Mac private key.
- On IMMUNITY09 create local SSH forwards at 127.0.0.1:15432 and :16379.
  Mount the SFTP directory with SSHFS at a new local mountpoint. Pass it to the
  worker at `/app/storage/snapshots`, preserving existing `file://` paths.
  The primary files remain on IMMUNITY03, so shutting IMMUNITY09 down does not
  remove API snapshot access.
- Use a dedicated database role and Redis credential. Transfer only the secrets
  needed by the worker, never the entire API environment. Bypass API migrations
  when launching the worker (`--entrypoint node ... dist/main-worker.js`).
- Initially use one IMMUNITY09 worker, two HTTP slots, one browser slot, and an
  explicit memory limit. Keep per-host pacing shared through Redis.

## Before taking jobs

Check clock, free Windows host space, Docker, pinned SSH host key, tunnel
process, authenticated PostgreSQL SELECT 1, authenticated Redis PING, expected
mount source and sentinel, snapshot write/read/gzip probe, image commit, and
absence of API/provider secrets not needed by the worker. A missing dependency
must stop admission, not create a replacement local snapshot directory.

Windows must start the correct user's WSL distro and keep a supervising process
alive after boot. A Docker restart policy alone does not establish that Windows
has started WSL. Test the supervisor manually before a separately approved
reboot. Never claim a reboot test passed based only on Docker restart tests.

## Commissioning

The operator approved this exact setup, enabling after checks, one owned-site
page test, and one controlled IMMUNITY09 reboot on 6 December 2026. This does
not authorize stopping IMMUNITY03 or changing database/Redis loopback bindings.

1. Build the normal crawler Dockerfile from the committed release on IMMUNITY03.
   Transfer that image to IMMUNITY09; verify its commit label before launching.
2. Generate a new root-only Ed25519 key on IMMUNITY09. Retrieve only its public
   key through the trusted Windows SSH connection.
3. On IMMUNITY03 run `provision-primary.py SOURCE IMAGE PUBLIC_KEY`. This creates
   a non-superuser PostgreSQL role and Redis ACL credential, persists the Redis
   ACL file path in the active Compose configuration, publishes the snapshot
   sentinel, and starts the restricted endpoint. By default it does not restart
   API, PostgreSQL or Redis.
   Apply `--apply-redis-startup` once during a quiet queue window to reconcile
   Redis's container command with the saved ACL setting. A Docker restart of an
   old container does not load a newly edited Compose command. This flag checks
   that queues are empty, preserves the data volume/AOF and loopback binding,
   recreates only Redis, and verifies the dedicated credential after startup.
4. Through trusted SSH, transfer `worker.env`, `host.conf`, and `known_hosts`
   from IMMUNITY03's private worker09 directory to `/etc/reigel-worker` on
   IMMUNITY09, mode 600. Keep the private worker key on IMMUNITY09. Install
   `supervise-worker.sh` as `/usr/local/sbin/reigel-worker-supervisor`.
5. Run `install-startup-task.ps1` as the existing Windows SSH user with elevation.
   Keep Windows OpenSSH and Tailscale set to Automatic. Confirm task execution,
   dependency readiness, restricted role, shared snapshot readback and no extra
   provider secrets before claiming commissioning succeeded.
   The installer also enables and verifies Tailscale's `ForceDaemon` unattended
   mode. Automatic service startup alone is insufficient after Windows logoff;
   see the [Tailscale unattended-mode documentation](https://tailscale.com/docs/how-to/run-unattended).
6. Run the approved one-page crawl on an existing owned-site project. Confirm
   exactly one charge/page, no duplicate rows, and API snapshot readback from
   IMMUNITY03. Record the worker identity that processed the task.
7. Stop isolated staging services, then reboot IMMUNITY09 once. Reconnect and
   verify the scheduled task, tunnels, SSHFS mount and production worker recover
   without an interactive WSL session. Confirm IMMUNITY03 stays healthy and can
   read the stored snapshot while IMMUNITY09 is down.

The supervisor holds WSL open, monitors the tunnel and snapshot sentinel, and
stops the extra worker when dependencies disappear. It grants the Node worker no
Linux capabilities; only the host supervisor can access its SSH private key.

### Current reboot result

The approved reboot on 6 December exposed an access gap: IMMUNITY09 did not
return over Tailscale until Windows sign-in. On 7 December, enabling unattended
Tailscale restored networking before sign-in, but SSH still failed: its fixed
Tailscale-IP bind ran before the address was ready, then exited with Windows
event 7034 and OpenSSH "Cannot bind any address."

Delayed SSH startup and service recovery were applied from this script. A
separately approved final 7 December reboot then passed without Windows
sign-in: Tailscale and SSH returned, the S4U boot task stayed Running, WSL was
already running, and the crawl-only worker started within a minute of boot.
The database, Redis and shared snapshot readiness probe passed after reboot;
the public site and API both returned HTTP 200. No further reboot is authorized
by those completed approvals. IMMUNITY03 remains the production API/worker host.

### Production storage dependency

Read-only DiskPart inspection on 6 December confirmed that the live
`Reigel-Recovered` disk on C: has `Is Child: Yes` and names
`D:\Reigel\Ubuntu\ext4.vhdx` as its parent. The stopped `Ubuntu` registration
and `Get-DiskImage` reporting no ordinary attachment do not make that parent
unused. The live Linux root and Docker storage share the recovered disk.

Preserve the complete parent-child chain. Do not delete, move, or compact the
D: parent independently. `compact-offline-ubuntu.ps1` is retired and refuses
to run. Reclaiming capacity requires a separately reviewed maintenance or
standalone-migration plan, verified backups and a recovery path. No production
disk or service was changed during this inspection.

## Scope of permission

The approved scope includes the new private TCP 2222 listener;
dedicated worker key and credential provisioning; SSHFS installation and the
production mount; Windows startup task; enabling the production worker and one
small approved production crawl. No SMB share is required by this design.
