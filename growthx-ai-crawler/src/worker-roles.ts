/** Restrict an extra crawl host to crawl queues without copying AI/GitHub secrets. */
export function workerRoleEnabled(role: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.WORKER_MODE === 'false' || env.DISABLE_WORKERS === 'true') return false;
  const roles = (env.WORKER_ROLES ?? 'all').split(',').map(value => value.trim()).filter(Boolean);
  return roles.includes('all') || roles.includes(role);
}
