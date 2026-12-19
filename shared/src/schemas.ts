import { z } from 'zod';

import { ACTION_IDS, CATEGORIES, REGIONS, STATUSES } from './constants.js';

export const entitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(CATEGORIES),
  region: z.enum(REGIONS),
  status: z.enum(STATUSES),
  summary: z.string().min(1),
  metrics: z.record(z.number()),
  tags: z.array(z.string())
});

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(CATEGORIES).optional(),
  region: z.enum(REGIONS).optional(),
  status: z.enum(STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
  sort: z.enum(['name', 'risk', 'priority']).default('name')
});

export const entityDetailSchema = z.object({
  entity: entitySchema,
  riskScore: z.number().min(0).max(100),
  history: z.array(
    z.object({
      period: z.string(),
      value: z.number()
    })
  ),
  related: z.array(entitySchema)
});

export const simulationRequestSchema = z.object({
  action: z.enum(ACTION_IDS),
  targetId: z.string().min(1).max(120),
  seed: z.string().trim().min(1).max(120).optional(),
  intensity: z.number().min(0).max(1).default(0.5),
  horizonHours: z.number().int().min(1).max(72).default(24)
});

export const simulationResultSchema = z.object({
  id: z.string().uuid(),
  action: z.string(),
  actionLabel: z.string(),
  targetId: z.string(),
  seed: z.string().optional(),
  targetName: z.string(),
  impactScore: z.number().min(0).max(100),
  affected: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      category: z.string(),
      severity: z.enum(['low', 'medium', 'high', 'critical'])
    })
  ),
  timeline: z.array(
    z.object({
      hour: z.number().int().min(0),
      availability: z.number().min(0).max(100),
      load: z.number().min(0).max(100),
      risk: z.number().min(0).max(100)
    })
  ),
  recommendations: z.array(z.string()),
  createdAt: z.string()
});

export const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(600),
  conversationId: z.string().uuid().optional(),
  model: z.string().max(60).default('biosphere-1')
});

export const chatActionSchema = z.object({
  type: z.enum(['focus_entity', 'open_page', 'run_simulation', 'answer']),
  label: z.string(),
  params: z.record(z.unknown()).default({})
});

export const chatResponseSchema = z.object({
  message: z.string(),
  conversationId: z.string().uuid(),
  actions: z.array(chatActionSchema),
  metadata: z.object({
    model: z.string(),
    tokensUsed: z.number().int().nonnegative(),
    latencyMs: z.number().int().nonnegative()
  })
});

export const shareLinkSchema = z.object({
  entityId: z.string().min(1).optional(),
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.number().int().min(1).optional()
});

/* -------------------------------------------------------------------------- */
/* Auth                                                                        */
/* -------------------------------------------------------------------------- */

/** A Firebase ID token is a JWT; bound its size before any parsing. */
export const googleSignInSchema = z.object({
  idToken: z.string().trim().min(20).max(10_000)
});

export const sessionUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  displayName: z.string().min(1).max(120),
  createdAt: z.string()
});

/** The payload every auth endpoint returns for a signed-in caller. */
export const authSessionSchema = z.object({
  user: sessionUserSchema
});

export const analyticsSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  byStatus: z.record(z.number().int().nonnegative()),
  byCategory: z.record(z.number().int().nonnegative()),
  averageRisk: z.number().min(0).max(100),
  topRisks: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      category: z.string(),
      risk: z.number().min(0).max(100)
    })
  )
});

export const priorityEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(CATEGORIES),
  region: z.enum(REGIONS),
  status: z.enum(STATUSES),
  riskScore: z.number().min(0).max(100),
  priorityScore: z.number().min(0).max(100),
  drivers: z.array(z.string()).min(1),
  actionId: z.enum(ACTION_IDS)
});

export const priorityReportSchema = z.object({
  total: z.number().int().nonnegative(),
  averagePriority: z.number().min(0).max(100),
  items: z.array(priorityEntrySchema)
});

/** One region's aggregate pressure across the species tracked there. */
export const regionHotspotSchema = z.object({
  region: z.enum(REGIONS),
  speciesCount: z.number().int().nonnegative(),
  endangeredCount: z.number().int().nonnegative(),
  averageRisk: z.number().min(0).max(100),
  averagePriority: z.number().min(0).max(100),
  topSpecies: z
    .object({
      id: z.string().min(1),
      name: z.string().min(1),
      priorityScore: z.number().min(0).max(100)
    })
    .nullable()
});

export const regionHotspotReportSchema = z.object({
  total: z.number().int().nonnegative(),
  /** The region with the highest average risk, or null when nothing is tracked. */
  hottest: z.enum(REGIONS).nullable(),
  regions: z.array(regionHotspotSchema)
});

/* -------------------------------------------------------------------------- */
/* Risk explanation, ecosystem timeline, field report                          */
/* -------------------------------------------------------------------------- */

export const RISK_BANDS = ['nominal', 'watch', 'elevated', 'critical'] as const;
export const ECOSYSTEM_EVENT_KINDS = ['boom', 'bust', 'recovery', 'decline'] as const;
export const REPORT_FORMATS = ['markdown', 'json'] as const;

/** One explanatory factor behind a species' extinction-risk index. */
export const riskDriverSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  /** Share of the explained risk assigned to this factor (0–1). */
  weight: z.number().min(0).max(1),
  /** Normalised pressure of the factor (0 = none, 1 = maximal). */
  pressure: z.number().min(0).max(1),
  /** Points of the 0–100 risk index attributed to this factor. */
  contribution: z.number().min(0).max(100),
  detail: z.string().min(1)
});

export const riskBreakdownSchema = z.object({
  entityId: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(STATUSES),
  totalRisk: z.number().min(0).max(100),
  band: z.enum(RISK_BANDS),
  drivers: z.array(riskDriverSchema).min(1),
  /** Points of the index that are not currently explained by pressure. */
  recoveryHeadroom: z.number().min(0).max(100),
  summary: z.string().min(1)
});

export const ecosystemEventSchema = z.object({
  kind: z.enum(ECOSYSTEM_EVENT_KINDS),
  entityId: z.string().min(1),
  entityName: z.string().min(1),
  detail: z.string().min(1)
});

export const ecosystemPointSchema = z.object({
  index: z.number().int().nonnegative(),
  label: z.string().min(1),
  populationIndex: z.number().min(0).max(100),
  habitatIndex: z.number().min(0).max(100),
  riskIndex: z.number().min(0).max(100),
  diversityIndex: z.number().min(0).max(100),
  endangeredCount: z.number().int().nonnegative(),
  events: z.array(ecosystemEventSchema)
});

export const ecosystemTimelineSchema = z.object({
  periods: z.number().int().min(2).max(48),
  trend: z.enum(['recovering', 'stable', 'declining']),
  averageRisk: z.number().min(0).max(100),
  points: z.array(ecosystemPointSchema).min(2)
});

export const timelineQuerySchema = z.object({
  periods: z.coerce.number().int().min(2).max(48).default(24)
});

export const reportQuerySchema = z.object({
  format: z.enum(REPORT_FORMATS).default('markdown')
});

export const fieldReportSchema = z.object({
  entityId: z.string().min(1),
  name: z.string().min(1),
  format: z.enum(REPORT_FORMATS),
  filename: z.string().min(1),
  contentType: z.string().min(1),
  content: z.string().min(1),
  generatedAt: z.string()
});

export type RiskDriver = z.infer<typeof riskDriverSchema>;
export type RiskBreakdown = z.infer<typeof riskBreakdownSchema>;
export type EcosystemEvent = z.infer<typeof ecosystemEventSchema>;
export type EcosystemPoint = z.infer<typeof ecosystemPointSchema>;
export type EcosystemTimeline = z.infer<typeof ecosystemTimelineSchema>;
export type TimelineQuery = z.infer<typeof timelineQuerySchema>;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export type FieldReport = z.infer<typeof fieldReportSchema>;

export type PriorityEntry = z.infer<typeof priorityEntrySchema>;
export type PriorityReport = z.infer<typeof priorityReportSchema>;
export type RegionHotspot = z.infer<typeof regionHotspotSchema>;
export type RegionHotspotReport = z.infer<typeof regionHotspotReportSchema>;
export type GoogleSignIn = z.infer<typeof googleSignInSchema>;
export type SessionUser = z.infer<typeof sessionUserSchema>;
export type AuthSession = z.infer<typeof authSessionSchema>;

export type CatalogQuery = z.infer<typeof catalogQuerySchema>;
export type EntityDetail = z.infer<typeof entityDetailSchema>;
export type SimulationRequest = z.infer<typeof simulationRequestSchema>;
export type SimulationResult = z.infer<typeof simulationResultSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ChatResponse = z.infer<typeof chatResponseSchema>;
export type ShareLink = z.infer<typeof shareLinkSchema>;
export type AnalyticsSummary = z.infer<typeof analyticsSummarySchema>;
