// Exercise the compiled service with real Git. No remote, secrets or user repository.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { GitService } = require('../dist/modules/autonomous-engineer/agents/git/git.service.js');

test('Git transport supports local clone, branch, commit and revert with scoped settings', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'growthx-git-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const repo = path.join(root, 'source');
  const copy = path.join(root, 'copy');
  await fs.mkdir(repo);
  const service = new GitService();
  const git = service.createGit(repo);
  await git.init();
  await git.addConfig('user.name', 'Fixture');
  await git.addConfig('user.email', 'fixture@example.test');
  await fs.writeFile(path.join(repo, 'sample'), 'original');
  await git.add('.');
  await git.commit('initial');
  await git.clone(repo, copy, ['--no-tags', '--single-branch', '--progress']);
  const local = service.createGit(copy, 30000, { origin: 'https://github.com', token: 'fixture-only' });
  await local.checkoutLocalBranch('verification');
  await local.addConfig('user.name', 'Fixture');
  await local.addConfig('user.email', 'fixture@example.test');
  await fs.writeFile(path.join(copy, 'sample'), 'changed');
  await local.add('.');
  await local.commit('change');
  await local.raw(['revert', '--no-edit', 'HEAD']);
  assert.equal(await fs.readFile(path.join(copy, 'sample'), 'utf8'), 'original');
  assert.doesNotMatch(await fs.readFile(path.join(copy, '.git/config'), 'utf8'), /extraheader|fixture-only/i);
});
