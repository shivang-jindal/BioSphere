import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

export interface StudyProject {
  id: string; name: string; seed: string; notes: string;
  /** Account that created the plan. Null for plans saved before sign-in existed. */
  ownerId?: string | null;
  createdAt: string; updatedAt: string;
  runs: Array<{ id: string; scenario: string; result: unknown; createdAt: string }>;
}
interface StoreFile { version: 1; projects: StudyProject[] }
const STORE_PATH = process.env.WORKSPACE_FILE ?? fileURLToPath(new URL('../../../.data/workspaces.json', import.meta.url));
/** A fresh empty document per read: `update` mutates the state it is given. */
const emptyStore = (): StoreFile => ({ version: 1, projects: [] });

export class WorkspaceStore {
  private queue: Promise<unknown> = Promise.resolve();
  private memoryState: StoreFile = { version: 1, projects: [] };
  constructor(private readonly path = STORE_PATH, private readonly memory = process.env.NODE_ENV === 'test') {}

  private async read(): Promise<StoreFile> {
    if (this.memory) return this.memoryState;
    try {
      const data: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (typeof data === 'object' && data !== null && 'version' in data &&
          (data as StoreFile).version === 1 && Array.isArray((data as StoreFile).projects)) return data as StoreFile;
      throw new Error('Workspace file has an unsupported format');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyStore();
      throw error;
    }
  }
  private async write(state: StoreFile): Promise<void> {
    if (this.memory) { this.memoryState = state; return; }
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(tmp, this.path);
  }
  private async update<T>(fn: (state: StoreFile) => T): Promise<T> {
    const task = this.queue.then(async () => { const state = await this.read(); const result = fn(state); await this.write(state); return result; });
    this.queue = task.catch(() => undefined);
    return task;
  }
  /**
   * Finds a plan, optionally scoped to its owner. A record owned by someone
   * else is reported as missing, never as forbidden, so the API cannot be used
   * to probe for the existence of foreign ids.
   */
  private findProject(state: StoreFile, id: string, ownerId?: string): StudyProject {
    const project = state.projects.find((item) => item.id === id);
    if (!project || (ownerId !== undefined && project.ownerId !== ownerId)) {
      throw Object.assign(new Error('Project not found'), { statusCode: 404, code: 'PROJECT_NOT_FOUND' });
    }
    return project;
  }
  async list(ownerId?: string): Promise<StudyProject[]> {
    await this.queue;
    const projects = (await this.read()).projects;
    return ownerId === undefined ? projects : projects.filter((project) => project.ownerId === ownerId);
  }
  async get(id: string, ownerId?: string): Promise<StudyProject> {
    await this.queue;
    return this.findProject(await this.read(), id, ownerId);
  }
  async patch(id: string, input: { name?: string; seed?: string; notes?: string }, ownerId?: string): Promise<StudyProject> {
    return this.update((state) => {
      const project = this.findProject(state, id, ownerId);
      if (input.name !== undefined) project.name = input.name;
      if (input.seed !== undefined) project.seed = input.seed;
      if (input.notes !== undefined) project.notes = input.notes;
      project.updatedAt = new Date().toISOString();
      return project;
    });
  }
  async create(input: { name: string; seed: string; notes: string }, ownerId?: string): Promise<StudyProject> {
    return this.update((state) => {
      if (state.projects.length >= 200) throw Object.assign(new Error('This server has reached its 200-project limit.'), { statusCode: 409, code: 'PROJECT_LIMIT_REACHED' });
      const now = new Date().toISOString();
      const project = { id: randomUUID(), ...input, ownerId: ownerId ?? null, createdAt: now, updatedAt: now, runs: [] };
      state.projects.unshift(project); return project;
    });
  }
  async addRun(id: string, scenario: string, result: unknown, ownerId?: string): Promise<StudyProject> {
    return this.update((state) => {
      const project = this.findProject(state, id, ownerId);
      if (project.runs.length >= 250) throw Object.assign(new Error('This project has reached its 250-run limit.'), { statusCode: 409, code: 'RUN_LIMIT_REACHED' });
      const now = new Date().toISOString();
      project.runs.unshift({ id: randomUUID(), scenario, result, createdAt: now });
      project.updatedAt = now; return project;
    });
  }
  async removeRun(id: string, runId: string, ownerId?: string): Promise<StudyProject> {
    return this.update((state) => {
      const project = this.findProject(state, id, ownerId);
      const index = project.runs.findIndex((run) => run.id === runId);
      if (index < 0) throw Object.assign(new Error('Scenario run not found'), { statusCode: 404, code: 'RUN_NOT_FOUND' });
      project.runs.splice(index, 1);
      project.updatedAt = new Date().toISOString();
      return project;
    });
  }
  async remove(id: string, ownerId?: string): Promise<void> {
    await this.update((state) => {
      this.findProject(state, id, ownerId);
      state.projects = state.projects.filter((project) => project.id !== id);
    });
  }
}
export const workspaceStore = new WorkspaceStore();
