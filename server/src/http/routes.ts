import { Router, type Request } from 'express';
import { z } from 'zod';

import {
  BASIS_OF_RECORD_VALUES,
  chatRequestSchema,
  catalogQuerySchema,
  shareLinkSchema,
  simulationRequestSchema,
  type CatalogQuery
} from '@biosphere/shared';

import { asyncHandler, validateBody, validateQuery } from './middleware.js';
import { workspaceStore } from '../store/workspaceStore.js';
import { searchOccurrences } from '../providers/gbif.js';
import {
  analyticsSummary,
  capabilities,
  decodeShareLink,
  encodeShareLink,
  getEntityDetail,
  listEntities,
  priorityReport,
  respondToChat,
  simulate
} from '../domain/engine.js';

export const apiRouter = Router();

function queryOf(req: Request): CatalogQuery {
  return (req as Request & { validatedQuery: CatalogQuery }).validatedQuery;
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

apiRouter.get('/v1/analytics/summary', (_req, res) => {
  res.json(analyticsSummary());
});

apiRouter.get('/v1/analytics/priorities', (_req, res) => {
  res.json(priorityReport());
});

const occurrenceInput = z.object({ name: z.string().trim().min(2).max(120), minLatitude: z.number().min(-90).max(90), maxLatitude: z.number().min(-90).max(90), minLongitude: z.number().min(-180).max(180), maxLongitude: z.number().min(-180).max(180), yearFrom: z.number().int().min(1800).max(new Date().getUTCFullYear()).optional(), yearTo: z.number().int().min(1800).max(new Date().getUTCFullYear()).optional(), basisOfRecord: z.enum(BASIS_OF_RECORD_VALUES).optional(), offset: z.number().int().min(0).max(100_000).default(0), projectId: z.string().uuid().optional() }).refine((value) => value.minLatitude < value.maxLatitude && value.minLongitude < value.maxLongitude && (value.yearFrom === undefined || value.yearTo === undefined || value.yearFrom <= value.yearTo), 'Bounds and year range must be ordered.');
apiRouter.post('/v1/observations/search', validateBody(occurrenceInput), asyncHandler(async (req, res) => {
  const { projectId, ...input } = req.body; const result = await searchOccurrences(input);
  if (projectId) await workspaceStore.addRun(projectId, `GBIF occurrences: ${result.taxon.scientificName}`, result);
  res.status(201).json({ result, saved: Boolean(projectId) });
}));

const projectInput = z.object({
  name: z.string().trim().min(1).max(100),
  seed: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(2000).default('')
});

apiRouter.get('/v1/workspaces', asyncHandler(async (_req, res) => {
  res.json({ projects: await workspaceStore.list() });
}));

apiRouter.post('/v1/workspaces', validateBody(projectInput), asyncHandler(async (req, res) => {
  res.status(201).json({ project: await workspaceStore.create(req.body) });
}));

apiRouter.get('/v1/workspaces/:id', asyncHandler(async (req, res) => {
  res.json({ project: await workspaceStore.get(req.params.id ?? '') });
}));

const projectPatchInput = projectInput
  .partial()
  .refine((value) => Object.values(value).some((field) => field !== undefined), 'Provide at least one field to update.');

apiRouter.patch('/v1/workspaces/:id', validateBody(projectPatchInput), asyncHandler(async (req, res) => {
  res.json({ project: await workspaceStore.patch(req.params.id ?? '', req.body) });
}));

apiRouter.delete('/v1/workspaces/:id', asyncHandler(async (req, res) => {
  await workspaceStore.remove(req.params.id ?? '');
  res.status(204).end();
}));

apiRouter.post('/v1/workspaces/:id/runs', validateBody(simulationRequestSchema), asyncHandler(async (req, res) => {
  const result = simulate(req.body);
  const project = await workspaceStore.addRun(req.params.id ?? '', result.actionLabel, result);
  res.status(201).json({ project, result });
}));

apiRouter.delete('/v1/workspaces/:id/runs/:runId', asyncHandler(async (req, res) => {
  res.json({ project: await workspaceStore.removeRun(req.params.id ?? '', req.params.runId ?? '') });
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
