import { Router, type Request } from 'express';
import { z } from 'zod';

import {
  BASIS_OF_RECORD_VALUES,
  chatRequestSchema,
  catalogQuerySchema,
  reportQuerySchema,
  shareLinkSchema,
  simulationRequestSchema,
  timelineQuerySchema,
  type CatalogQuery,
  type ReportQuery,
  type TimelineQuery
} from '@biosphere/shared';

import { asyncHandler, requireAuthenticated, validateBody, validateQuery } from './middleware.js';
import { workspaceStore } from '../store/workspaceStore.js';
import { searchOccurrences } from '../providers/gbif.js';
import {
  analyticsSummary,
  capabilities,
  decodeShareLink,
  ecosystemTimeline,
  encodeShareLink,
  getEntityDetail,
  listEntities,
  priorityReport,
  regionHotspots,
  respondToChat,
  riskBreakdown,
  simulate,
  speciesFieldReport
} from '../domain/engine.js';

export const apiRouter = Router();

function validatedQueryOf<T>(req: Request): T {
  return (req as Request & { validatedQuery: T }).validatedQuery;
}

function queryOf(req: Request): CatalogQuery {
  return validatedQueryOf<CatalogQuery>(req);
}

apiRouter.get('/v1/version', (_req, res) => {
  res.json({ name: 'BioSphere', version: '1.0.0', apiVersion: 'v1' });
});

apiRouter.get('/v1/capabilities', (_req, res) => {
  res.json(capabilities());
});

apiRouter.get('/v1/catalog', validateQuery(catalogQuerySchema), (req, res) => {
  res.json(listEntities(queryOf(req)));
});

apiRouter.get('/v1/catalog/:id', (req, res, next) => {
  try {
    res.json(getEntityDetail(req.params.id ?? ''));
  } catch (error) {
    next(error);
  }
});

apiRouter.get('/v1/catalog/:id/risk-breakdown', (req, res, next) => {
  try {
    res.json(riskBreakdown(req.params.id ?? ''));
  } catch (error) {
    next(error);
  }
});

apiRouter.get('/v1/catalog/:id/report', validateQuery(reportQuerySchema), (req, res, next) => {
  try {
    const report = speciesFieldReport(req.params.id ?? '', validatedQueryOf<ReportQuery>(req).format);
    res.setHeader('content-type', report.contentType);
    res.setHeader('content-disposition', `attachment; filename="${report.filename}"`);
    res.send(report.content);
  } catch (error) {
    next(error);
  }
});

apiRouter.get('/v1/analytics/summary', (_req, res) => {
  res.json(analyticsSummary());
});

apiRouter.get('/v1/analytics/priorities', (_req, res) => {
  res.json(priorityReport());
});

apiRouter.get('/v1/analytics/regions', (_req, res) => {
  res.json(regionHotspots());
});

apiRouter.get('/v1/ecosystem/timeline', validateQuery(timelineQuerySchema), (req, res) => {
  res.json(ecosystemTimeline(validatedQueryOf<TimelineQuery>(req).periods));
});

const occurrenceInput = z.object({ name: z.string().trim().min(2).max(120), minLatitude: z.number().min(-90).max(90), maxLatitude: z.number().min(-90).max(90), minLongitude: z.number().min(-180).max(180), maxLongitude: z.number().min(-180).max(180), yearFrom: z.number().int().min(1800).max(new Date().getUTCFullYear()).optional(), yearTo: z.number().int().min(1800).max(new Date().getUTCFullYear()).optional(), basisOfRecord: z.enum(BASIS_OF_RECORD_VALUES).optional(), offset: z.number().int().min(0).max(100_000).default(0), projectId: z.string().uuid().optional() }).refine((value) => value.minLatitude < value.maxLatitude && value.minLongitude < value.maxLongitude && (value.yearFrom === undefined || value.yearTo === undefined || value.yearFrom <= value.yearTo), 'Bounds and year range must be ordered.');
apiRouter.post('/v1/observations/search', validateBody(occurrenceInput), asyncHandler(async (req, res) => {
  const { projectId, ...input } = req.body; const result = await searchOccurrences(input);
  if (projectId) {
    // The search itself is public; saving its report into a field plan is not.
    const principal = req.principal;
    if (!principal) {
      res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to save a search to a field plan.' } });
      return;
    }
    await workspaceStore.addRun(projectId, `GBIF occurrences: ${result.taxon.scientificName}`, result, principal.user.id);
  }
  res.status(201).json({ result, saved: Boolean(projectId) });
}));

const projectInput = z.object({
  name: z.string().trim().min(1).max(100),
  seed: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(2000).default('')
});

/*
 * Saved field plans are per-account data: every route below requires a
 * signed-in caller and only ever touches that caller's plans. The simulator,
 * catalogue, observations search, share links and assistant stay public.
 */
apiRouter.get('/v1/workspaces', requireAuthenticated(), asyncHandler(async (req, res) => {
  res.json({ projects: await workspaceStore.list(req.principal!.user.id) });
}));

apiRouter.post('/v1/workspaces', requireAuthenticated(), validateBody(projectInput), asyncHandler(async (req, res) => {
  res.status(201).json({ project: await workspaceStore.create(req.body, req.principal!.user.id) });
}));

apiRouter.get('/v1/workspaces/:id', requireAuthenticated(), asyncHandler(async (req, res) => {
  res.json({ project: await workspaceStore.get(req.params.id ?? '', req.principal!.user.id) });
}));

const projectPatchInput = projectInput
  .partial()
  .refine((value) => Object.values(value).some((field) => field !== undefined), 'Provide at least one field to update.');

apiRouter.patch('/v1/workspaces/:id', requireAuthenticated(), validateBody(projectPatchInput), asyncHandler(async (req, res) => {
  res.json({ project: await workspaceStore.patch(req.params.id ?? '', req.body, req.principal!.user.id) });
}));

apiRouter.delete('/v1/workspaces/:id', requireAuthenticated(), asyncHandler(async (req, res) => {
  await workspaceStore.remove(req.params.id ?? '', req.principal!.user.id);
  res.status(204).end();
}));

apiRouter.post('/v1/workspaces/:id/runs', requireAuthenticated(), validateBody(simulationRequestSchema), asyncHandler(async (req, res) => {
  const result = simulate(req.body);
  const project = await workspaceStore.addRun(req.params.id ?? '', result.actionLabel, result, req.principal!.user.id);
  res.status(201).json({ project, result });
}));

apiRouter.delete('/v1/workspaces/:id/runs/:runId', requireAuthenticated(), asyncHandler(async (req, res) => {
  res.json({ project: await workspaceStore.removeRun(req.params.id ?? '', req.params.runId ?? '', req.principal!.user.id) });
}));

apiRouter.post(
  '/v1/simulate',
  validateBody(simulationRequestSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(simulate(req.body));
  })
);

apiRouter.post(
  '/v1/ai/chat',
  validateBody(chatRequestSchema),
  asyncHandler(async (req, res) => {
    res.json(respondToChat(req.body));
  })
);

apiRouter.post(
  '/v1/share-links',
  validateBody(shareLinkSchema),
  asyncHandler(async (req, res) => {
    const token = encodeShareLink(req.body);
    res.status(201).json({ token, path: `/?share=${token}` });
  })
);

apiRouter.get('/v1/share-links/:token', (req, res, next) => {
  try {
    res.json({ payload: decodeShareLink(req.params.token ?? '') });
  } catch (error) {
    next(error);
  }
});
