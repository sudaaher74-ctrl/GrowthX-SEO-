import { QueueService } from './queue.service';

describe('cancellation only removes the selected crawl’s waiting tasks', () => {
  it('handles more than a batch without skipping rows or deleting other jobs', async () => {
    const rows: any[] = [];
    const queue = { getJobs: jest.fn(async (_states, from, to) => rows.slice(from, to + 1)) };
    for (let i = 0; i < 600; i++) {
      const row: any = { data: { jobId: i % 3 === 0 ? 'other-customer' : 'cancelled' } };
      row.remove = jest.fn(async () => { rows.splice(rows.indexOf(row), 1); }); rows.push(row);
    }
    const self: any = { pageFetchQueue: queue };
    await QueueService.prototype.removeWaitingCrawlTasks.call(self, 'cancelled');
    expect(rows).toHaveLength(200);
    expect(rows.every(row => row.data.jobId === 'other-customer')).toBe(true);
  });
  it('leaves a newly acquired task to the worker’s cancellation guard', async () => {
    const row = { data: { jobId: 'cancelled' }, remove: jest.fn(async () => { throw new Error('locked'); }) };
    const self: any = { pageFetchQueue: { getJobs: jest.fn(async () => [row]) } };
    await expect(QueueService.prototype.removeWaitingCrawlTasks.call(self, 'cancelled')).resolves.toBeUndefined();
    expect(row.remove).toHaveBeenCalledTimes(1);
  });
});
