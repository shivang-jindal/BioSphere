/**
 * BioSphere living-planet engine.
 *
 * Pure, deterministic functions power every endpoint. A species is a function
 * of its seed: the same seed and variables always produce the same range,
 * population trajectory, trophic links, and extinction envelope. That property
 * makes the living atlas reproducible and the whole system testable without a
 * database.
 */

import { randomUUID } from 'node:crypto';

import {
  ACTIONS,
  CATEGORIES,
  ENTITIES,
  METRICS,
  PRODUCT,
  REGIONS,
  STATUSES,
  STATUS_RISK,
  analyticsSummarySchema,
  chatResponseSchema,
  ecosystemTimelineSchema,
  entityDetailSchema,
  fieldReportSchema,
  priorityReportSchema,
  regionHotspotReportSchema,
  riskBreakdownSchema,
  shareLinkSchema,
  simulationResultSchema,
  type AnalyticsSummary,
  type CatalogEntity,
  type CatalogMetric,
  type CatalogQuery,
  type ChatRequest,
  type ChatResponse,
  type EcosystemPoint,
  type EcosystemTimeline,
  type EntityDetail,
  type FieldReport,
  type PriorityEntry,
  type PriorityReport,
  type RegionHotspotReport,
  type ReportFormat,
  type RiskBreakdown,
  type ShareLink,
  type SimulationRequest,
  type SimulationResult
} from '@biosphere/shared';

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'REQUEST_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** FNV-1a hash, used to derive a stable seed from any request. */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Mulberry32 PRNG — tiny, fast, deterministic. */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

function findEntity(id: string): CatalogEntity | undefined {
  return ENTITIES.find((entity) => entity.id === id);
}

/** Deterministic risk score: status sets the baseline, the seed adds spread. */
export function riskScore(entity: CatalogEntity): number {
  const base = STATUS_RISK[entity.status] ?? 18;
  return round(clamp(base + (hashSeed(entity.id) % 100) / 5 - 10), 1);
}

export interface CatalogPage {
  items: CatalogEntity[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export function listEntities(query: CatalogQuery): CatalogPage {
  const search = query.q?.toLowerCase();
  const filtered = ENTITIES.filter((entity) => {
    if (query.category && entity.category !== query.category) return false;
    if (query.region && entity.region !== query.region) return false;
    if (query.status && entity.status !== query.status) return false;
    if (search) {
      const haystack = [entity.name, entity.summary, entity.category, entity.region, ...entity.tags]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });

  if (query.sort === 'risk') {
    filtered.sort((a, b) => riskScore(b) - riskScore(a) || a.name.localeCompare(b.name));
  } else if (query.sort === 'priority') {
    filtered.sort((a, b) => priorityScore(b) - priorityScore(a) || a.name.localeCompare(b.name));
  } else {
    filtered.sort((a, b) => a.name.localeCompare(b.name));
  }

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, pageCount);
  const start = (page - 1) * query.pageSize;

  return {
    items: filtered.slice(start, start + query.pageSize),
    total,
    page,
    pageSize: query.pageSize,
    pageCount
  };
}

export function getEntityDetail(id: string): EntityDetail {
  const entity = findEntity(id);
  if (!entity) {
    throw new ApiError(`No ${PRODUCT.entitySingular} matches "${id}"`, 404, 'ENTITY_NOT_FOUND');
  }

  const tracked = METRICS[1] ?? METRICS[0];
  const metricKey = tracked?.key ?? 'habitability';
  const base = entity.metrics[metricKey] ?? 50;
  const rng = createRng(hashSeed(`${entity.id}:history`));

  const history = Array.from({ length: 12 }, (_, index) => ({
    period: `T-${11 - index}`,
    value: round(clamp(base + Math.sin(index / 2) * 6 + (rng() - 0.5) * 8), 1)
  }));

  const sameCategory = ENTITIES.filter((candidate) => candidate.id !== entity.id && candidate.category === entity.category);
  const rest = ENTITIES.filter((candidate) => candidate.id !== entity.id && candidate.category !== entity.category);
  const related = [...sameCategory, ...rest].slice(0, 3);

  return entityDetailSchema.parse({
    entity,
    riskScore: riskScore(entity),
    history,
    related
  });
}

export function analyticsSummary(): AnalyticsSummary {
  const byStatus: Record<string, number> = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  const byCategory: Record<string, number> = Object.fromEntries(CATEGORIES.map((category) => [category, 0]));
  let riskTotal = 0;

  for (const entity of ENTITIES) {
    byStatus[entity.status] = (byStatus[entity.status] ?? 0) + 1;
    byCategory[entity.category] = (byCategory[entity.category] ?? 0) + 1;
    riskTotal += riskScore(entity);
  }

  const topRisks = [...ENTITIES]
    .map((entity) => ({
      id: entity.id,
      name: entity.name,
      category: entity.category,
      risk: riskScore(entity)
    }))
    .sort((a, b) => b.risk - a.risk)
    .slice(0, 5);

  return analyticsSummarySchema.parse({
    total: ENTITIES.length,
    byStatus,
    byCategory,
    averageRisk: round(riskTotal / Math.max(1, ENTITIES.length)),
    topRisks
  });
}

/**
 * Conservation triage weights. Extinction risk dominates, followed by the
 * pressures that make a population fragile even when its current risk is low.
 */
const PRIORITY_WEIGHTS = {
  extinctionRisk: 0.3,
  geneticDiversity: 0.2,
  habitatHealth: 0.2,
  populationTrend: 0.2,
  rangeShiftKm: 0.1
} as const;

type PriorityDriverKey = keyof typeof PRIORITY_WEIGHTS;

function priorityPressure(entity: CatalogEntity): Record<PriorityDriverKey, number> {
  const metrics = entity.metrics;
  return {
    extinctionRisk: clamp(metrics.extinctionRisk ?? 0) / 100,
    geneticDiversity: clamp(100 - (metrics.geneticDiversity ?? 100)) / 100,
    habitatHealth: clamp(100 - (metrics.habitatHealth ?? 100)) / 100,
    populationTrend: clamp((5 - (metrics.populationTrend ?? 0)) * 2.5) / 100,
    rangeShiftKm: clamp((metrics.rangeShiftKm ?? 0) / 3) / 100
  };
}

/** Weighted 0–100 triage score; higher means a more urgent stewardship case. */
export function priorityScore(entity: CatalogEntity): number {
  const pressure = priorityPressure(entity);
  const weighted = (Object.keys(PRIORITY_WEIGHTS) as PriorityDriverKey[]).reduce(
    (total, key) => total + pressure[key] * PRIORITY_WEIGHTS[key],
    0
  );
  return round(clamp(weighted * 100), 1);
}

function driverLabel(entity: CatalogEntity, key: PriorityDriverKey): string {
  const metric = METRICS.find((candidate) => candidate.key === key);
  const value = entity.metrics[key] ?? 0;
  const label = metric?.label ?? key;
  if (key === 'populationTrend') return `${label} ${value > 0 ? '+' : ''}${round(value)}% / yr`;
  if (key === 'geneticDiversity' || key === 'habitatHealth') return `${label} ${round(value)}%`;
  if (key === 'rangeShiftKm') return `${label} ${round(value)} km`;
  return `${label} ${round(value)}/100`;
}

export function priorityDrivers(entity: CatalogEntity): string[] {
  const pressure = priorityPressure(entity);
  return (Object.keys(PRIORITY_WEIGHTS) as PriorityDriverKey[])
    .map((key) => ({ key, weighted: pressure[key] * PRIORITY_WEIGHTS[key] }))
    .sort((a, b) => b.weighted - a.weighted)
    .slice(0, 3)
    .map(({ key }) => driverLabel(entity, key));
}

/** Map the dominant pressure to the intervention most likely to address it. */
export function suggestedActionId(entity: CatalogEntity): string {
  const metrics = entity.metrics;
  if ((metrics.populationTrend ?? 0) <= -8) return 'poaching_surge';
  if ((metrics.habitatHealth ?? 100) < 45) return 'habitat_loss';
  if ((metrics.rangeShiftKm ?? 0) >= 150) return 'climate_shift';
  if ((metrics.geneticDiversity ?? 100) < 35) return 'corridor_restore';
  if ((metrics.extinctionRisk ?? 0) >= 50) return 'invasive_species';
  return 'rewilding';
}

export function priorityReport(): PriorityReport {
  const items: PriorityEntry[] = ENTITIES.map((entity) => ({
    id: entity.id,
    name: entity.name,
    category: entity.category,
    region: entity.region,
    status: entity.status,
    riskScore: riskScore(entity),
    priorityScore: priorityScore(entity),
    drivers: priorityDrivers(entity),
    actionId: suggestedActionId(entity)
  })).sort((a, b) => b.priorityScore - a.priorityScore || a.name.localeCompare(b.name));

  return priorityReportSchema.parse({
    total: items.length,
    averagePriority: round(items.reduce((sum, item) => sum + item.priorityScore, 0) / Math.max(1, items.length)),
    items
  });
}

/**
 * Aggregate pressure per region: where extinction risk and triage urgency
 * concentrate, and which species carries the most there. Regions are ranked
 * by average risk so the first row is the place to look first.
 */
export function regionHotspots(): RegionHotspotReport {
  const regions = REGIONS.map((region) => {
    const members = ENTITIES.filter((entity) => entity.region === region);
    const top = [...members].sort(
      (a, b) => priorityScore(b) - priorityScore(a) || a.name.localeCompare(b.name)
    )[0];
    return {
      region,
      speciesCount: members.length,
      endangeredCount: members.filter((entity) => entity.status === 'endangered').length,
      averageRisk: round(members.reduce((sum, entity) => sum + riskScore(entity), 0) / Math.max(1, members.length)),
      averagePriority: round(members.reduce((sum, entity) => sum + priorityScore(entity), 0) / Math.max(1, members.length)),
      topSpecies: top ? { id: top.id, name: top.name, priorityScore: priorityScore(top) } : null
    };
  })
    .filter((row) => row.speciesCount > 0)
    .sort((a, b) => b.averageRisk - a.averageRisk || b.averagePriority - a.averagePriority || a.region.localeCompare(b.region));

  return regionHotspotReportSchema.parse({
    total: regions.length,
    hottest: regions[0]?.region ?? null,
    regions
  });
}

/* -------------------------------------------------------------------------- */
/* Extinction-risk explanation                                                 */
/* -------------------------------------------------------------------------- */

/**
 * How much each pressure counts toward the explained risk index. Status sets
 * the baseline, then the pressures that make a population fragile even when
 * its current risk looks moderate.
 */
const RISK_DRIVER_WEIGHTS = {
  status: 0.3,
  habitat: 0.2,
  genetics: 0.2,
  trend: 0.2,
  range: 0.1
} as const;

type RiskDriverKey = keyof typeof RISK_DRIVER_WEIGHTS;

const RISK_DRIVER_LABELS: Record<RiskDriverKey, string> = {
  status: 'Conservation status',
  habitat: 'Habitat health',
  genetics: 'Genetic diversity',
  trend: 'Population trend',
  range: 'Range shift'
};

function riskBandLabel(risk: number): 'nominal' | 'watch' | 'elevated' | 'critical' {
  if (risk >= 70) return 'critical';
  if (risk >= 45) return 'elevated';
  if (risk >= 25) return 'watch';
  return 'nominal';
}

/** Normalised 0–1 pressure per driver, derived from the species' own metrics. */
function riskDriverPressure(entity: CatalogEntity): Record<RiskDriverKey, number> {
  const metrics = entity.metrics;
  return {
    status: clamp(STATUS_RISK[entity.status] ?? 18, 0, 100) / 100,
    habitat: clamp(100 - (metrics.habitatHealth ?? 100), 0, 100) / 100,
    genetics: clamp(100 - (metrics.geneticDiversity ?? 100), 0, 100) / 100,
    trend: clamp((6 - (metrics.populationTrend ?? 0)) / 30, 0, 1),
    range: clamp((metrics.rangeShiftKm ?? 0) / 300, 0, 1)
  };
}

function riskDriverDetail(entity: CatalogEntity, key: RiskDriverKey): string {
  const metrics = entity.metrics;
  if (key === 'status') {
    return `${entity.status} populations begin from a ${STATUS_RISK[entity.status] ?? 18}/100 baseline before local pressures are applied.`;
  }
  if (key === 'habitat') return `Habitat health is ${round(metrics.habitatHealth ?? 0)}%, so ${round(100 - (metrics.habitatHealth ?? 0))}% of carrying capacity is under pressure.`;
  if (key === 'genetics') return `Genetic diversity is ${round(metrics.geneticDiversity ?? 0)}%, limiting adaptive potential and genetic rescue.`;
  if (key === 'trend') {
    const trend = metrics.populationTrend ?? 0;
    return `Population trend is ${trend > 0 ? '+' : ''}${round(trend)}% per year; ${trend < 0 ? 'a decline compounds into extinction debt' : 'growth offsets part of the pressure'}.`;
  }
  return `The range has shifted ${round(metrics.rangeShiftKm ?? 0)} km, testing the modelled dispersal envelope.`;
}

/**
 * Decompose a species' extinction-risk index into weighted, human-readable
 * drivers. Contributions always sum to the reported total, so the breakdown is
 * an explanation of the number, not a separate guess.
 */
export function riskBreakdown(id: string): RiskBreakdown {
  const entity = findEntity(id);
  if (!entity) {
    throw new ApiError(`No ${PRODUCT.entitySingular} matches "${id}"`, 404, 'ENTITY_NOT_FOUND');
  }

  const totalRisk = round(clamp(entity.metrics.extinctionRisk ?? 0), 1);
  const pressure = riskDriverPressure(entity);
  const keys = Object.keys(RISK_DRIVER_WEIGHTS) as RiskDriverKey[];
  const weightedTotal = keys.reduce((sum, key) => sum + pressure[key] * RISK_DRIVER_WEIGHTS[key], 0);

  const drivers = keys
    .map((key) => ({
      key,
      label: RISK_DRIVER_LABELS[key],
      weight: RISK_DRIVER_WEIGHTS[key],
      pressure: round(pressure[key], 3),
      contribution: weightedTotal === 0 ? 0 : round((totalRisk * pressure[key] * RISK_DRIVER_WEIGHTS[key]) / weightedTotal, 1),
      detail: riskDriverDetail(entity, key)
    }))
    .sort((a, b) => b.contribution - a.contribution || a.key.localeCompare(b.key));

  // Rounding can leave a tenth of a point unexplained; assign it to the
  // largest driver so the parts add up to the whole exactly.
  const explained = round(drivers.reduce((sum, driver) => sum + driver.contribution, 0), 1);
  const residual = round(totalRisk - explained, 1);
  if (residual !== 0 && drivers[0]) {
    drivers[0].contribution = round(clamp(drivers[0].contribution + residual, 0, 100), 1);
  }

  const [top, second] = drivers;
  const band = riskBandLabel(totalRisk);

  return riskBreakdownSchema.parse({
    entityId: entity.id,
    name: entity.name,
    status: entity.status,
    totalRisk,
    band,
    drivers,
    recoveryHeadroom: round(100 - totalRisk, 1),
    summary: `${entity.name} carries a ${band} extinction-risk index of ${totalRisk}/100. ${top?.label ?? 'Status'} contributes the most (${top?.contribution ?? 0} points)${second ? `, followed by ${second.label.toLowerCase()} (${second.contribution} points)` : ''}. Lowering those pressures moves the modelled index the most.`
  });
}

/* -------------------------------------------------------------------------- */
/* Ecosystem timeline                                                         */
/* -------------------------------------------------------------------------- */

/** One species' state in an epoch. Pure in (entity, index, periods). */
function epochState(entity: CatalogEntity, index: number, periods: number) {
  const rng = createRng(hashSeed(`${entity.id}:epoch`));
  const phase = rng() * Math.PI * 2;
  const cycles = 0.8 + rng() * 1.4;
  const amplitude = 5 + rng() * 7;
  const t = periods <= 1 ? 0 : index / (periods - 1);
  const wave = Math.sin(phase + t * Math.PI * 2 * cycles);
  const secondary = Math.cos(phase * 1.7 + t * Math.PI * 3);
  const trend = entity.metrics.populationTrend ?? 0;

  return {
    population: clamp(52 + wave * amplitude + (trend / 6) * t * 14 + secondary * 3),
    habitat: clamp((entity.metrics.habitatHealth ?? 50) + wave * 5 + secondary * 2 + (trend / 10) * t * 5),
    risk: clamp((entity.metrics.extinctionRisk ?? 50) + (1 - wave) * 6 - (trend / 10) * t * 6),
    diversity: clamp((entity.metrics.geneticDiversity ?? 50) + Math.cos(phase + t * Math.PI * 2) * 4)
  };
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * A deterministic multi-epoch projection of the whole atlas. Each point is an
 * aggregate snapshot: the scrubber in the client moves across these epochs.
 */
export function ecosystemTimeline(periods = 24): EcosystemTimeline {
  if (!Number.isInteger(periods) || periods < 2 || periods > 48) {
    throw new ApiError('periods must be an integer between 2 and 48', 400, 'INVALID_PERIODS');
  }

  const label = (index: number) => `T-${periods - 1 - index}`;
  const states = ENTITIES.map((entity) => Array.from({ length: periods }, (_, index) => epochState(entity, index, periods)));

  const points: EcosystemPoint[] = Array.from({ length: periods }, (_, index) => {
    const epoch = states.map((series) => series[index] as ReturnType<typeof epochState>);
    const endangeredCount = epoch.filter((state) => state.risk >= 75).length;

    const events: EcosystemPoint['events'] = [];
    if (index > 0) {
      const moves = ENTITIES.map((entity, entityIndex) => {
        const current = states[entityIndex]?.[index];
        const previous = states[entityIndex]?.[index - 1];
        const delta = (current?.population ?? 0) - (previous?.population ?? 0);
        return { entity, current, delta };
      })
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, 2);

      for (const move of moves) {
        const kind: EcosystemPoint['events'][number]['kind'] =
          move.delta >= 0
            ? (move.current?.population ?? 0) >= 60
              ? 'boom'
              : 'recovery'
            : (move.current?.risk ?? 0) >= 65
              ? 'decline'
              : 'bust';
        events.push({
          kind,
          entityId: move.entity.id,
          entityName: move.entity.name,
          detail: `${move.delta >= 0 ? 'Up' : 'Down'} ${Math.abs(round(move.delta))} population index points from ${label(index - 1)}.`
        });
      }
    }

    return {
      index,
      label: label(index),
      populationIndex: round(average(epoch.map((state) => state.population))),
      habitatIndex: round(average(epoch.map((state) => state.habitat))),
      riskIndex: round(average(epoch.map((state) => state.risk))),
      diversityIndex: round(average(epoch.map((state) => state.diversity))),
      endangeredCount,
      events
    };
  });

  const window = Math.max(1, Math.round(periods / 4));
  const firstRisk = average(points.slice(0, window).map((point) => point.riskIndex));
  const lastRisk = average(points.slice(-window).map((point) => point.riskIndex));
  const trend = lastRisk < firstRisk - 2 ? 'recovering' : lastRisk > firstRisk + 2 ? 'declining' : 'stable';

  return ecosystemTimelineSchema.parse({
    periods,
    trend,
    averageRisk: round(average(points.map((point) => point.riskIndex))),
    points
  });
}

/* -------------------------------------------------------------------------- */
/* Field report                                                               */
/* -------------------------------------------------------------------------- */

function reportMetricValue(metric: CatalogMetric, value: number): string {
  if (metric.format === 'percent') return `${round(value)}${metric.unit}`;
  if (metric.format === 'compact') {
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  }
  return `${round(value)}${metric.unit ? ` ${metric.unit}` : ''}`;
}

function markdownTable(headers: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n');
}

/**
 * A portable field report for one species: identity, metrics, risk
 * explanation, history, stewardship priority, and provenance. Delivered as
 * Markdown for people and JSON for pipelines.
 */
export function speciesFieldReport(id: string, format: ReportFormat = 'markdown'): FieldReport {
  const detail = getEntityDetail(id);
  const entity = detail.entity;
  const breakdown = riskBreakdown(entity.id);
  const priority = priorityReport().items.find((item) => item.id === entity.id);
  const generatedAt = new Date().toISOString();

  const action = ACTIONS.find((candidate) => candidate.id === priority?.actionId);

  if (format === 'json') {
    const payload = {
      generatedAt,
      entity,
      riskScore: detail.riskScore,
      riskBreakdown: breakdown,
      priority: priority ?? null,
      suggestedAction: action ?? null,
      history: detail.history,
      related: detail.related.map((related) => ({ id: related.id, name: related.name, status: related.status })),
      provenance:
        'Illustrative modelled values from BioSphere\'s deterministic living atlas. Not field observations, population estimates, or validated conservation recommendations.'
    };
    return fieldReportSchema.parse({
      entityId: entity.id,
      name: entity.name,
      format,
      filename: `${entity.id}-field-report.json`,
      contentType: 'application/json; charset=utf-8',
      content: `${JSON.stringify(payload, null, 2)}\n`,
      generatedAt
    });
  }

  const sections = [
    `# BioSphere field report — ${entity.name}`,
    '',
    `> Generated ${generatedAt} from the deterministic living atlas.`,
    '> Illustrative modelled values, not field observations or a census.',
    '',
    '## Identity',
    '',
    `- **Taxon:** ${entity.category}`,
    `- **Region:** ${entity.region}`,
    `- **Conservation status:** ${entity.status}`,
    `- **Seed fingerprint:** \`${entity.id}\``,
    `- **Tags:** ${entity.tags.map((tag) => `#${tag}`).join(' ') || 'none'}`,
    '',
    entity.summary,
    '',
    '## Ecological metrics',
    '',
    markdownTable(
      ['Metric', 'Value', 'Direction'],
      METRICS.map((metric) => [
        metric.label,
        reportMetricValue(metric, entity.metrics[metric.key] ?? 0),
        metric.higherIsBetter ? 'higher is better' : 'lower is better'
      ])
    ),
    '',
    '## Extinction-risk explanation',
    '',
    `Risk index: **${breakdown.totalRisk}/100** (${breakdown.band}). Recovery headroom: ${breakdown.recoveryHeadroom} points.`,
    '',
    markdownTable(
      ['Driver', 'Weight', 'Contribution', 'Why'],
      breakdown.drivers.map((driver) => [
        driver.label,
        `${Math.round(driver.weight * 100)}%`,
        `${driver.contribution} pts`,
        driver.detail
      ])
    ),
    '',
    breakdown.summary,
    '',
    '## Twelve-epoch history (habitat health)',
    '',
    detail.history.map((point) => `\`${point.period}\` ${point.value}`).join(' · '),
    '',
    '## Stewardship priority',
    '',
    priority
      ? [
          `Priority score: **${priority.priorityScore}/100** (portfolio average ${priorityReport().averagePriority}).`,
          '',
          `Top drivers: ${priority.drivers.join('; ')}.`,
          '',
          `Suggested intervention: **${action?.label ?? priority.actionId}**${action ? ` — ${action.description}` : ''}`
        ].join('\n')
      : 'No priority entry is available for this species.',
    '',
    '## Related species',
    '',
    ...detail.related.map((related) => `- ${related.name} (${related.category}, ${related.status})`),
    '',
    '## Provenance',
    '',
    'Every value is a pure function of the seed fingerprint above. The bundled catalogue is illustrative: it is not current field data, a population estimate, or an IUCN assessment. Confirm against primary sources before acting.',
    ''
  ];

  return fieldReportSchema.parse({
    entityId: entity.id,
    name: entity.name,
    format,
    filename: `${entity.id}-field-report.md`,
    contentType: 'text/markdown; charset=utf-8',
    content: sections.join('\n'),
    generatedAt
  });
}

const SEVERITY_WEIGHT: Record<string, number> = {
  low: 10,
  medium: 25,
  high: 45,
  critical: 70
};

const RECOMMENDATIONS: Record<string, string[]> = {
  habitat_loss: [
    'Protect the last unfragmented core before restoring the matrix between patches.',
    'Model carrying capacity at half the current range so the extinction debt is visible.',
    'Secure a stepping-stone corridor before the isolation threshold is crossed.'
  ],
  climate_shift: [
    'Compare range velocity with dispersal ability; a fast shift is not a rescue if the species cannot follow.',
    'Identify microrefugia that stay cooler than the surrounding matrix.',
    'Protect the leading edge from new land conversion while the trailing edge contracts.'
  ],
  invasive_species: [
    'Map the generalist competitor against native nesting and forage sites first.',
    'Stage removal at the invasion front, not in the saturated core.',
    'Monitor the trophic cascade for at least three breeding cycles after control.'
  ],
  poaching_surge: [
    'Raise patrol coverage where adult survival has the largest effect on population growth.',
    'Protect recruitment as well as adults; removing either can invert the trend.',
    'Run a population viability projection before and after every enforcement change.'
  ],
  corridor_restore: [
    'Reconnect the narrowest pinch point before widening the whole corridor.',
    'Measure gene flow after two generations, not after one season.',
    'Keep crossing structures dark, vegetated, and free of human activity at peak movement.'
  ],
  rewilding: [
    'Confirm that the missing keystone has a viable founder group and prey base.',
    'Stage the return behind a monitored fence or island to learn before release.',
    'Track the cascade across three trophic levels, not just the reintroduced species.'
  ]
};

export function simulate(request: SimulationRequest): SimulationResult {
  const action = ACTIONS.find((candidate) => candidate.id === request.action);
  if (!action) {
    throw new ApiError(`Unknown action "${request.action}"`, 400, 'UNKNOWN_ACTION');
  }

  const target = findEntity(request.targetId);
  if (!target) {
    throw new ApiError(`No ${PRODUCT.entitySingular} matches "${request.targetId}"`, 404, 'ENTITY_NOT_FOUND');
  }

  const seed = request.seed?.trim() || target.id;
  const rng = createRng(hashSeed(`${seed}:${request.action}:${target.id}:${request.horizonHours}`));
  const severity = SEVERITY_WEIGHT[action.severity] ?? 25;
  const impactScore = round(clamp(severity + request.intensity * 28 + (rng() * 8 - 4)), 1);

  const timeline = Array.from({ length: 7 }, (_, index) => {
    const fraction = index / 6;
    const hour = Math.round(fraction * request.horizonHours);
    const noise = rng() * 6 - 3;
    return {
      hour,
      availability: round(clamp(100 - impactScore * fraction * 0.9 + noise), 1),
      load: round(clamp(25 + impactScore * fraction * 0.8 + noise), 1),
      risk: round(clamp(impactScore * fraction + noise), 1)
    };
  });

  const sameCategory = ENTITIES.filter(
    (candidate) => candidate.id !== target.id && candidate.category === target.category
  );
  const affected = sameCategory.slice(0, 3).map((candidate, index) => {
    const adjusted = impactScore - index * 12;
    const level = adjusted >= 70 ? 'critical' : adjusted >= 45 ? 'high' : adjusted >= 20 ? 'medium' : 'low';
    return {
      id: candidate.id,
      name: candidate.name,
      category: candidate.category,
      severity: level as 'low' | 'medium' | 'high' | 'critical'
    };
  });

  return simulationResultSchema.parse({
    id: randomUUID(),
    action: request.action,
    actionLabel: action.label,
    targetId: target.id,
    seed,
    targetName: target.name,
    impactScore,
    affected,
    timeline,
    recommendations: RECOMMENDATIONS[request.action] ?? RECOMMENDATIONS[ACTIONS[0]?.id ?? 'habitat_loss'] ?? [],
    createdAt: new Date().toISOString()
  });
}

function summaryAnswer(): string {
  const summary = analyticsSummary();
  const worst = summary.topRisks[0];
  return [
    `${PRODUCT.name} is tracking ${summary.total} ${PRODUCT.entityLabel} across ${CATEGORIES.length} categories.`,
    `Average risk is ${summary.averageRisk}/100.`,
    worst ? `The highest-risk ${PRODUCT.entitySingular} right now is ${worst.name} at ${worst.risk}/100.` : '',
    `Ask me to focus ${PRODUCT.entityArticle} ${PRODUCT.entitySingular}, open its dossier, or simulate an ecological event.`
  ]
    .filter(Boolean)
    .join(' ');
}

export function respondToChat(request: ChatRequest): ChatResponse {
  const lower = request.message.toLowerCase();
  const entity = ENTITIES.find(
    (candidate) => lower.includes(candidate.name.toLowerCase()) || lower.includes(candidate.id)
  );
  const action = ACTIONS.find((candidate) => lower.includes(candidate.label.toLowerCase()));
  const category = CATEGORIES.find((candidate) => lower.includes(candidate.toLowerCase()));
  const wantsRisk = /risk|worst|critical|danger|threat/.test(lower);
  const wantsSeed = /seed|determin/.test(lower);

  const actions: ChatResponse['actions'] = [];
  let message: string;

  if (entity) {
    actions.push({ type: 'focus_entity', label: `Open ${entity.name}`, params: { entityId: entity.id } });
    if (action) {
      actions.push({
        type: 'run_simulation',
        label: `Simulate ${action.label}`,
        params: { action: action.id, targetId: entity.id }
      });
      message = `${entity.name} is a ${entity.category.toLowerCase()} ${PRODUCT.entitySingular} in ${entity.region}, currently ${entity.status}. ${action.label} has been queued as a simulation target.`;
    } else {
      actions.push({ type: 'open_page', label: 'Open simulator', params: { page: 'simulator' } });
      message = `${entity.name} is a ${entity.category.toLowerCase()} ${PRODUCT.entitySingular} in ${entity.region}, currently ${entity.status}. ${entity.summary}`;
    }
  } else if (wantsSeed) {
    message =
      'Every species is a pure function of its 32-bit seed. The seed deterministically drives range, population, migration, genetic diversity, and trophic links — so the same seed always reconstructs the same living planet, down to the last seedling. Fork a seed when you want a parallel biosphere without losing the original.';
    actions.push({ type: 'open_page', label: 'Open the atlas', params: { page: 'catalog' } });
  } else if (wantsRisk) {
    const summary = analyticsSummary();
    message = `${summary.topRisks.map((item) => `${item.name} (${item.risk}/100)`).join(', ')} are the current risk leaders. ${summary.byStatus.endangered ?? 0} ${PRODUCT.entityLabel} are flagged endangered.`;
    actions.push({ type: 'open_page', label: 'Open risk-ranked species', params: { page: 'catalog', sort: 'risk' } });
  } else if (category) {
    const members = ENTITIES.filter((candidate) => candidate.category === category);
    message = `${members.length} ${PRODUCT.entityLabel} are classified as ${category}: ${members
      .slice(0, 4)
      .map((member) => member.name)
      .join(', ')}.`;
    actions.push({ type: 'open_page', label: `Show ${category}`, params: { page: 'catalog', category } });
  } else if (action) {
    message = `${action.label}: ${action.description} Pick ${PRODUCT.entityArticle} ${PRODUCT.entitySingular} and I can run it in the simulator.`;
    actions.push({ type: 'open_page', label: 'Open simulator', params: { page: 'simulator', action: action.id } });
  } else if (/help|what can|how do/.test(lower)) {
    message = `I can focus ${PRODUCT.entityArticle} ${PRODUCT.entitySingular}, filter the catalogue, explain the deterministic seed, or run a simulation. Try "Which species are most at risk?" or "Simulate habitat loss on Bengal Tiger".`;
    actions.push({ type: 'answer', label: 'Show me the catalogue', params: { page: 'catalog' } });
  } else {
    message = summaryAnswer();
    actions.push({ type: 'open_page', label: 'Explore the catalogue', params: { page: 'catalog' } });
  }

  return chatResponseSchema.parse({
    message,
    conversationId: request.conversationId ?? randomUUID(),
    actions,
    metadata: {
      model: request.model,
      tokensUsed: Math.max(16, Math.ceil((request.message.length + message.length) / 4)),
      latencyMs: 30 + (hashSeed(lower) % 120)
    }
  });
}

export function encodeShareLink(payload: ShareLink): string {
  const validated = shareLinkSchema.parse(payload);
  return Buffer.from(JSON.stringify(validated), 'utf8').toString('base64url');
}

export function decodeShareLink(token: string): ShareLink {
  const json = Buffer.from(token, 'base64url').toString('utf8');
  try {
    return shareLinkSchema.parse(JSON.parse(json));
  } catch {
    throw new ApiError('Share link is not valid', 400, 'INVALID_SHARE_LINK');
  }
}

/** Aggregate counts used by the overview and the capabilities endpoint. */
export function capabilities() {
  return {
    product: PRODUCT.name,
    tagline: PRODUCT.tagline,
    entityLabel: PRODUCT.entityLabel,
    entitySingular: PRODUCT.entitySingular,
    categories: CATEGORIES,
    regions: REGIONS,
    statuses: STATUSES,
    metrics: METRICS,
    actions: ACTIONS
  };
}
