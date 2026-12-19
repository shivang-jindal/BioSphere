/**
 * Durable account storage.
 *
 * BioSphere keeps its state in a JSON document on disk (see
 * `workspaceStore.ts`), so accounts and sessions live in their own document
 * instead of introducing a database just for authentication. Writes are
 * atomic (temp file + rename) and serialised. Session tokens are stored only
 * as SHA-256 hashes: a leaked file cannot be replayed as a login.
 *
 * Swap this class for a Postgres-backed implementation without touching the
 * routes: they only depend on the method surface below.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface AuthUserRecord {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  lastLoginAt: string | null;
  disabledAt: string | null;
}

export interface AuthSessionRecord {
  id: string;
  userId: string;
  /** SHA-256 of the opaque session token. The token itself is never stored. */
  tokenHash: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  createdAt: string;
  revokedAt: string | null;
}

interface StoreFile {
  version: 1;
  users: AuthUserRecord[];
  sessions: AuthSessionRecord[];
}

const STORE_PATH =
  process.env.AUTH_FILE ?? fileURLToPath(new URL('../../../.data/auth.json', import.meta.url));
/** A fresh empty document per read: `update` mutates the state it is given. */
const emptyStore = (): StoreFile => ({ version: 1, users: [], sessions: [] });

/** Drop sessions that expired long ago so the document stays bounded. */
const SESSION_RETENTION_DAYS = 30;

export class AuthStore {
  private queue: Promise<unknown> = Promise.resolve();
  private memoryState: StoreFile = { version: 1, users: [], sessions: [] };

  constructor(
    private readonly path = STORE_PATH,
    private readonly memory = process.env.NODE_ENV === 'test'
  ) {}

  private async read(): Promise<StoreFile> {
    if (this.memory) return this.memoryState;
    try {
      const data: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (
        typeof data === 'object' &&
        data !== null &&
        'version' in data &&
        (data as StoreFile).version === 1 &&
        Array.isArray((data as StoreFile).users) &&
        Array.isArray((data as StoreFile).sessions)
      ) {
        return data as StoreFile;
      }
      throw new Error('Auth file has an unsupported format');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyStore();
      throw error;
    }
  }

  private async write(state: StoreFile): Promise<void> {
    if (this.memory) {
      this.memoryState = state;
      return;
    }
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(tmp, this.path);
  }

  private async update<T>(fn: (state: StoreFile) => T): Promise<T> {
    const task = this.queue.then(async () => {
      const state = await this.read();
      const result = fn(state);
      await this.write(state);
      return result;
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  async findUserByEmail(email: string): Promise<AuthUserRecord | null> {
    await this.queue;
    return (await this.read()).users.find((user) => user.email === email) ?? null;
  }

  async findUserById(id: string): Promise<AuthUserRecord | null> {
    await this.queue;
    return (await this.read()).users.find((user) => user.id === id) ?? null;
  }

  /** Creates the account or returns the existing one for the same email. */
  async upsertUser(input: { email: string; displayName: string }): Promise<AuthUserRecord> {
    return this.update((state) => {
      const existing = state.users.find((user) => user.email === input.email);
      if (existing) return existing;
      const now = new Date().toISOString();
      const user: AuthUserRecord = {
        id: randomUUID(),
        email: input.email,
        displayName: input.displayName,
        createdAt: now,
        lastLoginAt: null,
        disabledAt: null
      };
      state.users.push(user);
      return user;
    });
  }

  async markLogin(userId: string): Promise<void> {
    await this.update((state) => {
      const user = state.users.find((candidate) => candidate.id === userId);
      if (user) user.lastLoginAt = new Date().toISOString();
    });
  }

  async createSession(input: Omit<AuthSessionRecord, 'id' | 'createdAt' | 'revokedAt'>): Promise<AuthSessionRecord> {
    return this.update((state) => {
      const cutoff = new Date(Date.now() - SESSION_RETENTION_DAYS * 86_400_000).toISOString();
      state.sessions = state.sessions.filter((session) => session.expiresAt > cutoff);
      const session: AuthSessionRecord = {
        id: randomUUID(),
        ...input,
        createdAt: new Date().toISOString(),
        revokedAt: null
      };
      state.sessions.push(session);
      return session;
    });
  }

  async findSessionByTokenHash(tokenHash: string): Promise<AuthSessionRecord | null> {
    await this.queue;
    return (await this.read()).sessions.find((session) => session.tokenHash === tokenHash) ?? null;
  }

  async revokeSession(tokenHash: string): Promise<void> {
    await this.update((state) => {
      const session = state.sessions.find((candidate) => candidate.tokenHash === tokenHash);
      if (session && !session.revokedAt) session.revokedAt = new Date().toISOString();
    });
  }
}

export const authStore = new AuthStore();
