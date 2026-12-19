import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  CATEGORIES,
  ENTITIES,
  METRICS,
  analyticsSummarySchema,
  chatResponseSchema,
  ecosystemTimelineSchema,
  entityDetailSchema,
  fieldReportSchema,
  priorityReportSchema,
  regionHotspotReportSchema,
  riskBreakdownSchema,
  simulationResultSchema
} from '@biosphere/shared';

import {
  analyticsSummary,
  createRng,
  decodeShareLink,
  ecosystemTimeline,
  encodeShareLink,
  getEntityDetail,
  hashSeed,
  listEntities,
  priorityReport,
  priorityScore,
  regionHotspots,
  respondToChat,
  riskBreakdown,
  riskScore,
  simulate,
  speciesFieldReport
} from '../src/domain/engine.js';

const target = ENTITIES[0];
const action = ACTIONS[0];
if (!target || !action) throw new Error('Catalogue fixtures are missing');

describe('deterministic primitives', () => {
  it('hashes inputs stably', () => {
    expect(hashSeed('cyber-scape')).toBe(hashSeed('cyber-scape'));
    expect(hashSeed('seed-a')).not.toBe(hashSeed('seed-b'));
  });

  it('produces repeatable random sequences in [0, 1)', () => {
    const first = createRng(7);
    const second = createRng(7);
    const values = [first(), first(), first()];
    expect(values).toEqual([second(), second(), second()]);
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('catalogue', () => {
  it('returns every entity with defaults', () => {
    const page = listEntities({ page: 1, pageSize: 100, sort: 'name' });
    expect(page.total).toBe(ENTITIES.length);
    expect(page.items).toHaveLength(ENTITIES.length);
    expect(page.pageCount).toBe(1);
  });

  it('filters by category and text', () => {
    const category = CATEGORIES[0];
    const filtered = listEntities({ category, page: 1, pageSize: 50, sort: 'name' });
    expect(filtered.total).toBeGreaterThan(0);
    expect(filtered.items.every((entity) => entity.category === category)).toBe(true);

    const search = listEntities({ q: target.name.split(' ')[0] ?? target.id, page: 1, pageSize: 50, sort: 'name' });
    expect(search.items.map((entity) => entity.id)).toContain(target.id);
  });

  it('paginates without losing entities', () => {
    const first = listEntities({ page: 1, pageSize: 5, sort: 'name' });
    const second = listEntities({ page: 2, pageSize: 5, sort: 'name' });
    expect(first.items).toHaveLength(5);
    expect(second.items).toHaveLength(5);
    expect(first.items.map((entity) => entity.id)).not.toEqual(second.items.map((entity) => entity.id));
    expect(second.page).toBe(2);
  });

  it('keeps risk scores in range', () => {
    for (const entity of ENTITIES) {
      const risk = riskScore(entity);
      expect(risk).toBeGreaterThanOrEqual(0);
      expect(risk).toBeLessThanOrEqual(100);
    }
  });
});

describe('entity detail', () => {
  it('returns twelve history points, a risk score, and related entities', () => {
    const detail = getEntityDetail(target.id);
    expect(entityDetailSchema.safeParse(detail).success).toBe(true);
    expect(detail.history).toHaveLength(12);
    expect(detail.related).toHaveLength(3);
    expect(detail.related.every((entity) => entity.id !== target.id)).toBe(true);
  });

  it('throws a typed 404 for unknown ids', () => {
    expect(() => getEntityDetail('missing-species')).toThrowError(/No species/);
  });
});

describe('analytics', () => {
  it('accounts for every entity exactly once', () => {
    const summary = analyticsSummary();
    expect(analyticsSummarySchema.safeParse(summary).success).toBe(true);
    const statusTotal = Object.values(summary.byStatus).reduce((sum, count) => sum + count, 0);
    const categoryTotal = Object.values(summary.byCategory).reduce((sum, count) => sum + count, 0);
    expect(statusTotal).toBe(ENTITIES.length);
    expect(categoryTotal).toBe(ENTITIES.length);
    expect(summary.topRisks).toHaveLength(5);
  });
});

describe('conservation priorities', () => {
  it('ranks every species deterministically with bounded scores', () => {
    const report = priorityReport();
    expect(priorityReportSchema.safeParse(report).success).toBe(true);
    expect(report.items).toHaveLength(ENTITIES.length);
    expect(report.items.map((item) => item.id).sort()).toEqual(ENTITIES.map((entity) => entity.id).sort());
    expect(report).toEqual(priorityReport());
    for (const item of report.items) {
      expect(item.priorityScore).toBeGreaterThanOrEqual(0);
      expect(item.priorityScore).toBeLessThanOrEqual(100);
      expect(item.drivers).toHaveLength(3);
    }
    for (let index = 1; index < report.items.length; index += 1) {
      expect(report.items[index - 1]?.priorityScore).toBeGreaterThanOrEqual(report.items[index]?.priorityScore ?? 0);
    }
  });

  it('puts the most pressured species above the portfolio average', () => {
    const report = priorityReport();
    const top = report.items[0];
    const source = ENTITIES.find((entity) => entity.id === top?.id);
    expect(top).toBeDefined();
    expect(source).toBeDefined();
    expect(top?.priorityScore).toBeGreaterThan(report.averagePriority);
    expect(priorityScore(source ?? ENTITIES[0]!)).toBe(top?.priorityScore);
  });

  it('sorts the catalogue by priority without changing the total', () => {
    const page = listEntities({ page: 1, pageSize: 100, sort: 'priority' });
    const scores = page.items.map((entity) => priorityScore(entity));
    expect(page.total).toBe(ENTITIES.length);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});

describe('simulation', () => {
  const request = {
    action: action.id,
    targetId: target.id,
    intensity: 0.8,
    horizonHours: 24
  };

  it('is deterministic and schema valid', () => {
    const first = simulate(request);
    const second = simulate(request);
    expect(simulationResultSchema.safeParse(first).success).toBe(true);
    expect(second.impactScore).toBe(first.impactScore);
    expect(second.timeline).toEqual(first.timeline);
    expect(first.recommendations.length).toBeGreaterThan(0);
    expect(first.timeline).toHaveLength(7);
  });

  it('bounds availability and load percentages', () => {
    const result = simulate({ ...request, intensity: 1, horizonHours: 72 });
    for (const point of result.timeline) {
      expect(point.availability).toBeGreaterThanOrEqual(0);
      expect(point.availability).toBeLessThanOrEqual(100);
      expect(point.load).toBeGreaterThanOrEqual(0);
      expect(point.load).toBeLessThanOrEqual(100);
      expect(point.risk).toBeGreaterThanOrEqual(0);
      expect(point.risk).toBeLessThanOrEqual(100);
    }
  });

  it('rejects unknown targets', () => {
    expect(() => simulate({ ...request, targetId: 'not-real' })).toThrowError(/No species/);
  });
});

describe('share links', () => {
  it('round-trips a valid payload', () => {
    const token = encodeShareLink({ entityId: target.id, category: target.category });
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeShareLink(token)).toEqual({ entityId: target.id, category: target.category });
  });

  it('rejects invalid tokens', () => {
    expect(() => decodeShareLink('garbage')).toThrowError(/not valid/);
  });
});

describe('extinction-risk explanation', () => {
  it('decomposes exactly the reported risk into weighted drivers', () => {
    const breakdown = riskBreakdown(target.id);
    expect(riskBreakdownSchema.safeParse(breakdown).success).toBe(true);
    expect(breakdown.entityId).toBe(target.id);
    expect(breakdown.drivers).toHaveLength(5);
    const sum = breakdown.drivers.reduce((total, driver) => total + driver.contribution, 0);
    expect(sum).toBeCloseTo(breakdown.totalRisk, 5);
    expect(breakdown.totalRisk).toBe(target.metrics.extinctionRisk);
    expect(breakdown.recoveryHeadroom).toBeCloseTo(100 - breakdown.totalRisk, 5);
    expect(breakdown.drivers[0]!.contribution).toBeGreaterThanOrEqual(breakdown.drivers[1]!.contribution);
  });

  it('is deterministic and explains every driver', () => {
    expect(riskBreakdown(target.id)).toEqual(riskBreakdown(target.id));
    const breakdown = riskBreakdown(target.id);
    for (const driver of breakdown.drivers) {
      expect(driver.detail.length).toBeGreaterThan(10);
      expect(driver.weight).toBeGreaterThan(0);
      expect(driver.weight).toBeLessThanOrEqual(1);
      expect(driver.pressure).toBeGreaterThanOrEqual(0);
      expect(driver.pressure).toBeLessThanOrEqual(1);
    }
    expect(breakdown.summary).toContain(target.name);
  });

  it('throws a typed 404 for unknown ids', () => {
    expect(() => riskBreakdown('missing-species')).toThrowError(/No species/);
  });
});

describe('ecosystem timeline', () => {
  it('projects every requested epoch deterministically', () => {
    const timeline = ecosystemTimeline(12);
    expect(ecosystemTimelineSchema.safeParse(timeline).success).toBe(true);
    expect(timeline.points).toHaveLength(12);
    expect(timeline.periods).toBe(12);
    expect(timeline.points[0]?.index).toBe(0);
    expect(timeline.points[11]?.label).toBe('T-0');
    expect(ecosystemTimeline(12)).toEqual(timeline);
  });

  it('keeps every index inside 0–100 and reports notable events', () => {
    const timeline = ecosystemTimeline(24);
    expect(timeline.points[0]?.events).toHaveLength(0);
    for (const point of timeline.points) {
      for (const value of [point.populationIndex, point.habitatIndex, point.riskIndex, point.diversityIndex]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
      expect(point.endangeredCount).toBeGreaterThanOrEqual(0);
      expect(point.endangeredCount).toBeLessThanOrEqual(ENTITIES.length);
      expect(point.events.length).toBeLessThanOrEqual(2);
    }
    expect(timeline.points.some((point) => point.events.length > 0)).toBe(true);
  });

  it('rejects an out-of-range period count', () => {
    expect(() => ecosystemTimeline(1)).toThrowError(/periods/);
    expect(() => ecosystemTimeline(49)).toThrowError(/periods/);
  });
});

describe('field report', () => {
  it('renders a markdown report with the risk explanation and metrics', () => {
    const report = speciesFieldReport(target.id, 'markdown');
    expect(fieldReportSchema.safeParse(report).success).toBe(true);
    expect(report.filename).toBe(`${target.id}-field-report.md`);
    expect(report.contentType).toContain('text/markdown');
    for (const metric of METRICS) expect(report.content).toContain(metric.label);
    expect(report.content).toContain('Extinction-risk explanation');
    expect(report.content).toContain(target.name);
    expect(report.content).toContain('Provenance');
  });

  it('renders a machine-readable JSON report', () => {
    const report = speciesFieldReport(target.id, 'json');
    const payload = JSON.parse(report.content) as { entity: { id: string }; riskBreakdown: { totalRisk: number } };
    expect(fieldReportSchema.safeParse(report).success).toBe(true);
    expect(report.contentType).toContain('application/json');
    expect(payload.entity.id).toBe(target.id);
    expect(payload.riskBreakdown.totalRisk).toBe(target.metrics.extinctionRisk);
  });
});

describe('assistant', () => {
  it('focuses a named entity', () => {
    const reply = respondToChat({ message: `Tell me about ${target.name}`, model: 'biosphere-1' });
    expect(chatResponseSchema.safeParse(reply).success).toBe(true);
    expect(reply.message).toContain(target.name);
    expect(reply.actions.some((actionItem) => actionItem.type === 'focus_entity')).toBe(true);
  });

  it('explains the deterministic seed', () => {
    const reply = respondToChat({ message: 'How does the seed work?', model: 'biosphere-1' });
    expect(reply.message.toLowerCase()).toContain('seed');
  });

  it('answers risk questions with ranked entities', () => {
    const reply = respondToChat({ message: 'Which species are most at risk?', model: 'biosphere-1' });
    expect(reply.message).toContain('/100');
    expect(reply.actions[0]?.type).toBe('open_page');
  });

  it('falls back with a summary for unknown intents', () => {
    const reply = respondToChat({ message: 'hello', model: 'biosphere-1' });
    expect(reply.message).toContain('BioSphere');
    expect(reply.conversationId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('regional hotspots', () => {
  it('accounts for every species exactly once across ranked regions', () => {
    const report = regionHotspots();
    expect(regionHotspotReportSchema.safeParse(report).success).toBe(true);
    expect(report.total).toBe(report.regions.length);
    expect(report.total).toBeGreaterThan(0);
    expect(report.regions.reduce((sum, row) => sum + row.speciesCount, 0)).toBe(ENTITIES.length);
    expect(report.regions[0]?.region).toBe(report.hottest);

    const risks = report.regions.map((row) => row.averageRisk);
    expect(risks).toEqual([...risks].sort((a, b) => b - a));
    for (const row of report.regions) {
      expect(row.topSpecies).not.toBeNull();
      expect(row.endangeredCount).toBeLessThanOrEqual(row.speciesCount);
    }
  });

  it('is deterministic across calls', () => {
    expect(regionHotspots()).toEqual(regionHotspots());
  });
});
