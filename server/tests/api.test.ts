import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ACTIONS, ENTITIES } from '@biosphere/shared';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { AuthService } from '../src/services/auth.service.js';
import { authStore } from '../src/store/authStore.js';

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  PORT: '4200',
  CORS_ORIGIN: 'http://localhost:5173'
} as NodeJS.ProcessEnv);
const logger = createLogger(config);
const app = createApp({ config, logger });

const first = ENTITIES[0];
if (!first) throw new Error('Catalogue fixture is missing');

describe('service metadata', () => {
  it('reports health and version', async () => {
    const health = await request(app).get('/health').expect(200);
    expect(health.body.status).toBe('ok');

    const version = await request(app).get('/api/v1/version').expect(200);
    expect(version.body).toMatchObject({ name: 'BioSphere', version: '1.0.0', apiVersion: 'v1' });
  });

  it('exposes capabilities driven by the shared catalogue', async () => {
    const response = await request(app).get('/api/v1/capabilities').expect(200);
    expect(response.body.entityLabel).toBe('species');
    expect(response.body.categories.length).toBeGreaterThan(3);
    expect(response.body.actions.length).toBe(6);
  });
});

describe('catalogue API', () => {
  it('lists the catalogue', async () => {
    const response = await request(app).get('/api/v1/catalog').expect(200);
    expect(response.body.total).toBe(ENTITIES.length);
    expect(response.body.items[0]).toEqual(expect.objectContaining({ id: expect.any(String) }));
  });

  it('filters by category and query text', async () => {
    const category = encodeURIComponent(first.category);
    const response = await request(app).get(`/api/v1/catalog?category=${category}&pageSize=50`).expect(200);
    expect(response.body.items.every((entity: { category: string }) => entity.category === first.category)).toBe(true);

    const search = await request(app).get(`/api/v1/catalog?q=${encodeURIComponent(first.tags[0] ?? first.name)}`).expect(200);
    expect(search.body.total).toBeGreaterThan(0);
  });

  it('rejects an unknown category', async () => {
    const response = await request(app).get('/api/v1/catalog?category=Moon').expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns a detail with history and related species', async () => {
    const response = await request(app).get(`/api/v1/catalog/${first.id}`).expect(200);
    expect(response.body.entity.name).toBe(first.name);
    expect(response.body.history).toHaveLength(12);
    expect(response.body.related).toHaveLength(3);
  });

  it('returns a typed 404 for an unknown id', async () => {
    const response = await request(app).get('/api/v1/catalog/nope').expect(404);
    expect(response.body.error.code).toBe('ENTITY_NOT_FOUND');
  });

  it('reports analytics', async () => {
    const response = await request(app).get('/api/v1/analytics/summary').expect(200);
    expect(response.body.total).toBe(ENTITIES.length);
    expect(response.body.topRisks).toHaveLength(5);
  });

  it('ranks conservation priorities', async () => {
    const response = await request(app).get('/api/v1/analytics/priorities').expect(200);
    expect(response.body.total).toBe(ENTITIES.length);
    expect(response.body.items).toHaveLength(ENTITIES.length);
    expect(response.body.items[0].priorityScore).toBeGreaterThanOrEqual(response.body.items[1].priorityScore);
    expect(response.body.items[0].drivers).toHaveLength(3);
    expect(response.body.items[0].actionId).toEqual(expect.any(String));
  });

  it('aggregates regional pressure hotspots', async () => {
    const response = await request(app).get('/api/v1/analytics/regions').expect(200);
    expect(response.body.regions.length).toBeGreaterThan(0);
    expect(response.body.hottest).toBe(response.body.regions[0].region);
    expect(response.body.regions[0].averageRisk).toBeGreaterThanOrEqual(
      response.body.regions[response.body.regions.length - 1].averageRisk
    );
  });

  it('sorts the catalogue by priority', async () => {
    const response = await request(app).get('/api/v1/catalog?sort=priority&pageSize=100').expect(200);
    const priorities = await request(app).get('/api/v1/analytics/priorities').expect(200);
    const ids = response.body.items.map((entity: { id: string }) => entity.id);
    expect(ids).toHaveLength(ENTITIES.length);
    expect(ids).toEqual(priorities.body.items.map((item: { id: string }) => item.id));
  });
});

describe('risk explanations, timeline and reports', () => {
  it('explains a species risk breakdown', async () => {
    const response = await request(app).get(`/api/v1/catalog/${first.id}/risk-breakdown`).expect(200);
    expect(response.body.entityId).toBe(first.id);
    expect(response.body.drivers).toHaveLength(5);
    const sum = response.body.drivers.reduce(
      (total: number, driver: { contribution: number }) => total + driver.contribution,
      0
    );
    expect(sum).toBeCloseTo(response.body.totalRisk, 5);
  });

  it('returns a typed 404 for an unknown breakdown', async () => {
    const response = await request(app).get('/api/v1/catalog/nope/risk-breakdown').expect(404);
    expect(response.body.error.code).toBe('ENTITY_NOT_FOUND');
  });

  it('projects the ecosystem timeline over a bounded window', async () => {
    const response = await request(app).get('/api/v1/ecosystem/timeline?periods=10').expect(200);
    expect(response.body.periods).toBe(10);
    expect(response.body.points).toHaveLength(10);
    expect(response.body.points.at(-1).label).toBe('T-0');

    const defaults = await request(app).get('/api/v1/ecosystem/timeline').expect(200);
    expect(defaults.body.points).toHaveLength(24);

    const invalid = await request(app).get('/api/v1/ecosystem/timeline?periods=1').expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('serves a downloadable field report', async () => {
    const response = await request(app).get(`/api/v1/catalog/${first.id}/report`).expect(200);
    expect(response.headers['content-type']).toContain('text/markdown');
    expect(response.headers['content-disposition']).toContain(`${first.id}-field-report.md`);
    expect(response.text).toContain('# BioSphere field report');

    const json = await request(app).get(`/api/v1/catalog/${first.id}/report?format=json`).expect(200);
    expect(json.headers['content-type']).toContain('application/json');
    expect(json.body.entity.id).toBe(first.id);

    const invalid = await request(app).get(`/api/v1/catalog/${first.id}/report?format=pdf`).expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    await request(app).get('/api/v1/catalog/nope/report').expect(404);
  });
});

describe('simulation API', () => {
  const body = {
    action: ACTIONS[1]?.id ?? ACTIONS[0]?.id ?? 'habitat_loss',
    targetId: first.id,
    intensity: 0.7,
    horizonHours: 24
  };

  // Saved field plans are per-account data; the simulator itself is public.
  let cookie: string;
  beforeAll(async () => {
    const user = await authStore.upsertUser({ email: 'api-test@example.com', displayName: 'API Test' });
    const session = await new AuthService(authStore, 1).createSession(user.id);
    cookie = `biosphere_session=${session.token}`;
  });

  it('creates a deterministic simulation', async () => {
    const firstRun = await request(app).post('/api/v1/simulate').send(body).expect(201);
    const secondRun = await request(app).post('/api/v1/simulate').send(body).expect(201);
    expect(firstRun.body.timeline).toEqual(secondRun.body.timeline);
    expect(firstRun.body.impactScore).toBeGreaterThan(0);
    expect(firstRun.body.recommendations.length).toBeGreaterThan(0);
  });

  it('rejects an unknown action', async () => {
    const response = await request(app)
      .post('/api/v1/simulate')
      .send({ ...body, action: 'supernova' })
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an out-of-range intensity', async () => {
    const response = await request(app).post('/api/v1/simulate').send({ ...body, intensity: 3 }).expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('persists a seeded study and its simulation report', async () => {
    const created = await request(app).post('/api/v1/workspaces').set('Cookie', cookie)
      .send({ name: 'Repeatable study', seed: 'study-seed-42', notes: 'Keep assumptions with the result.' }).expect(201);
    const projectId = created.body.project.id as string;
    const saved = await request(app).post(`/api/v1/workspaces/${projectId}/runs`).set('Cookie', cookie)
      .send({ ...body, seed: 'study-seed-42' }).expect(201);
    expect(saved.body.project.runs).toHaveLength(1);
    expect(saved.body.result.seed).toBe('study-seed-42');
    const listed = await request(app).get('/api/v1/workspaces').set('Cookie', cookie).expect(200);
    expect(listed.body.projects.find((item: { id: string }) => item.id === projectId).runs[0].result.seed).toBe('study-seed-42');
    await request(app).delete(`/api/v1/workspaces/${projectId}`).set('Cookie', cookie).expect(204);
  });

  it('reads, updates, and prunes a field plan', async () => {
    const created = await request(app).post('/api/v1/workspaces').set('Cookie', cookie)
      .send({ name: 'Lifecycle study', seed: 'seed-9', notes: 'Initial scope.' }).expect(201);
    const projectId = created.body.project.id as string;

    const detail = await request(app).get(`/api/v1/workspaces/${projectId}`).set('Cookie', cookie).expect(200);
    expect(detail.body.project.name).toBe('Lifecycle study');

    const patched = await request(app).patch(`/api/v1/workspaces/${projectId}`).set('Cookie', cookie)
      .send({ name: 'Lifecycle study v2', notes: 'Narrowed to the corridor.' }).expect(200);
    expect(patched.body.project).toMatchObject({ name: 'Lifecycle study v2', notes: 'Narrowed to the corridor.', seed: 'seed-9' });

    await request(app).patch(`/api/v1/workspaces/${projectId}`).set('Cookie', cookie).send({}).expect(400);

    const run = await request(app).post(`/api/v1/workspaces/${projectId}/runs`).set('Cookie', cookie).send({ ...body, seed: 'seed-9' }).expect(201);
    const runId = run.body.project.runs[0].id as string;
    const pruned = await request(app).delete(`/api/v1/workspaces/${projectId}/runs/${runId}`).set('Cookie', cookie).expect(200);
    expect(pruned.body.project.runs).toHaveLength(0);

    await request(app).delete(`/api/v1/workspaces/${projectId}`).set('Cookie', cookie).expect(204);
    await request(app).get(`/api/v1/workspaces/${projectId}`).set('Cookie', cookie).expect(404);
  });
});

describe('observation search validation', () => {
  it('rejects inverted bounds before contacting GBIF', async () => {
    const response = await request(app).post('/api/v1/observations/search').send({
      name: 'Panthera tigris', minLatitude: 30, maxLatitude: 5, minLongitude: 65, maxLongitude: 105
    }).expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an unknown basis of record', async () => {
    const response = await request(app).post('/api/v1/observations/search').send({
      name: 'Panthera tigris', minLatitude: 5, maxLatitude: 30, minLongitude: 65, maxLongitude: 105, basisOfRecord: 'TELEPATHY'
    }).expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('assistant API', () => {
  it('answers with actions', async () => {
    const response = await request(app)
      .post('/api/v1/ai/chat')
      .send({ message: `Tell me about ${first.name}` })
      .expect(200);
    expect(response.body.message).toContain(first.name);
    expect(response.body.actions.length).toBeGreaterThan(0);
  });

  it('requires a non-empty message', async () => {
    const response = await request(app).post('/api/v1/ai/chat').send({ message: '   ' }).expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('share links', () => {
  it('creates and decodes a share link', async () => {
    const created = await request(app)
      .post('/api/v1/share-links')
      .send({ entityId: first.id, category: first.category })
      .expect(201);
    expect(created.body.token).toBeTruthy();

    const decoded = await request(app).get(`/api/v1/share-links/${created.body.token}`).expect(200);
    expect(decoded.body.payload).toMatchObject({ entityId: first.id });
  });

  it('rejects an invalid token', async () => {
    const response = await request(app).get('/api/v1/share-links/not-a-token').expect(400);
    expect(response.body.error.code).toBe('INVALID_SHARE_LINK');
  });
});

describe('unknown routes', () => {
  it('returns a structured 404', async () => {
    const response = await request(app).get('/api/v1/nope').expect(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
