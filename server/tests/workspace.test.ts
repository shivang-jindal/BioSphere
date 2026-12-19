import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { WorkspaceStore } from '../src/store/workspaceStore.js';

describe('workspace disk persistence', () => {
  it('reloads projects and scenario reports from the configured file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'biosphere-workspace-'));
    const file = join(directory, 'workspace.json');
    try {
      const first = new WorkspaceStore(file, false);
      const project = await first.create({ name: 'Persistence check', seed: 'seed-17', notes: 'Keep the study context.' });
      await first.addRun(project.id, 'Scenario report', { seed: project.seed, impactScore: 31 });
      const second = new WorkspaceStore(file, false);
      const loaded = await second.list();
      expect(loaded).toHaveLength(1);
      expect(loaded[0]).toMatchObject({ name: project.name, seed: project.seed, notes: project.notes });
      expect(loaded[0]?.runs[0]?.result).toEqual({ seed: 'seed-17', impactScore: 31 });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('reads, updates, and prunes runs on an existing plan', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'biosphere-workspace-'));
    const file = join(directory, 'workspace.json');
    try {
      const store = new WorkspaceStore(file, false);
      const project = await store.create({ name: 'Triage study', seed: 'seed-31', notes: 'Initial scope.' });
      const withRun = await store.addRun(project.id, 'Habitat loss', { impactScore: 44 });
      const runId = withRun.runs[0]?.id;
      expect(runId).toBeTruthy();

      const patched = await store.patch(project.id, { name: 'Triage study v2', notes: 'Narrowed to the corridor.' });
      expect(patched).toMatchObject({ name: 'Triage study v2', notes: 'Narrowed to the corridor.', seed: 'seed-31' });

      const afterRemove = await store.removeRun(project.id, runId ?? '');
      expect(afterRemove.runs).toHaveLength(0);

      const reloaded = await new WorkspaceStore(file, false).get(project.id);
      expect(reloaded).toMatchObject({ name: 'Triage study v2', notes: 'Narrowed to the corridor.' });
      expect(reloaded.runs).toHaveLength(0);

      await expect(store.get('missing-project')).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
      await expect(store.removeRun(project.id, 'missing-run')).rejects.toMatchObject({ code: 'RUN_NOT_FOUND' });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('does not resurrect projects after the store file disappears', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'biosphere-workspace-'));
    const file = join(directory, 'workspace.json');
    try {
      const store = new WorkspaceStore(file, false);
      await store.create({ name: 'Transient plan', seed: 'seed-9', notes: '' });
      await rm(file, { force: true });

      const reopened = new WorkspaceStore(file, false);
      expect(await reopened.list()).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
