# BioSphere

> **Conservation research workbench for searching georeferenced GBIF occurrence records.**

[![CI](https://github.com/shivang-jindal/BioSphere/actions/workflows/ci.yml/badge.svg)](https://github.com/shivang-jindal/BioSphere/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61dafb)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4-lightgrey)](https://expressjs.com/)
[![Vite](https://img.shields.io/badge/Vite-6-646cff)](https://vite.dev/)

---

## What it is

BioSphere is a deterministic living-planet simulator you can browse, compare,
and stress-test. Every species is a pure function of its seed: range,
population, habitat health, genetic diversity, migration, and extinction risk
all derive from the same 32-bit value. Share the seed and anyone reconstructs
the same biosphere.

The repository is a complete open-source product:

- **Client** — React 18, Vite 6, TypeScript, Tailwind v4, React Router, TanStack Query
- **Server** — Express 4, Zod-validated API, structured logging, security middleware
- **Shared** — one Zod schema and constant catalogue for runtime and types
- **Engine** — pure functions, no database required, fully reproducible

## Sign-in and saved data

Google is the only sign-in method: the browser obtains a Firebase ID token
from a Google popup, and the API verifies it against Google's published keys
(signature, audience, issuer, `google.com` provider, verified email) before
creating or linking an account. Sessions are opaque random tokens in an
HTTP-only cookie; only their SHA-256 hashes are stored.

This is a public simulator, so **the simulator is not gated**. Catalogue,
simulation, observations search, assistant and share links work anonymously.
Only saved field plans require an account, and each plan belongs to the
account that created it: another account gets a 404, never a peek. Accounts and
sessions live in `.data/auth.json` next to the workspace file (override with
`AUTH_FILE`), which keeps the repo's no-database architecture intact.

Configure the Firebase project id on the API (`FIREBASE_PROJECT_ID`) and the
public web config for the client (`VITE_FIREBASE_*`). Without them the Google
button is disabled with an honest note instead of failing after a click.

## Conservation field plans

BioSphere supports scenario comparison for conservation planning. Create a named field plan with a seed and assumptions, run habitat or climate interventions under that seed, and retain/export the modeled report. Plans can be inspected, renamed, re-scoped, exported whole, and pruned run by run; reopening a saved run in the simulator restores its study seed. The bundled species catalogue and simulated outcomes are illustrative; they are not current field observations, population estimates, or conservation recommendations validated by ecologists. Studies are stored in `.data/workspaces.json` (override with `WORKSPACE_FILE`) on the server installation. Saving requires sign-in (Google only) and each plan is scoped to the account that created it; the storage itself is still single-installation, not cloud collaboration.

---

## Current implementation and limits

The GBIF Observations workflow resolves a scientific name and searches up to 100 coordinate-bearing occurrence records in a supplied bounding box, optional year range, and optional basis of record. Results retain record dates, coordinates, basis of record, dataset identifiers, GBIF quality flags, and source/citation links. Each page also carries a derived composition report (datasets, bases, years, flags) and can be exported as JSON or CSV. These facets describe only the displayed page. GBIF occurrences are records of reported observations, not a census, abundance estimate, or evidence of absence. Sampling effort, taxonomic coverage, and georeferencing vary. The bundled species atlas and intervention simulations are illustrative, not current field data or validated conservation recommendations.

Some sections below describe the original product vision and aspirational capabilities. They are not a claim that those functions are implemented. See [SPEC.md](SPEC.md) for the vision and this section for present behavior.

## Features

### Living atlas
1. **Species catalogue** — 14 tracked populations spanning mammals, birds, marine life, reptiles, amphibians, insects, and plants.
2. **Search and filters** — by free text, taxon, biogeographic region, and conservation status.
3. **Risk ranking** — deterministic risk score derived from status and seed.
4. **Species dossier** — summary, six ecological metrics, a 12-point history, and related species.
5. **Portfolio analytics** — totals by status and taxon, average risk, top five at-risk species.
6. **Shareable views** — encode the current species and filters into a URL-safe token.

### Deterministic ecology
7. **Seeded PRNG** — FNV-1a seed derivation plus Mulberry32, identical on every platform.
8. **Taxonomic breadth** — mammals, birds, marine species, reptiles, amphibians, insects, and plants.
9. **Conservation model** — thriving, vulnerable, and endangered populations with distinct risk behaviour.
10. **History series** — a comparable 12-period habitat-health trend per species.
11. **Related-species graph** — taxonomic neighbours plus cross-taxon discovery.
12. **Seed explanation** — the assistant describes exactly how the seed propagates.

### Simulation lab
13. **Six ecological scenarios** — habitat loss, climate shift, invasive species, poaching surge, corridor restore, and rewilding.
14. **Intensity and horizon controls** — 0–1 intensity over 1–72 simulated hours.
15. **Impact scoring** — severity-weighted, bounded 0–100.
16. **Timeline projection** — habitat availability, pressure, and risk at seven checkpoints.
17. **Cascade analysis** — affected species with per-taxon severity.
18. **Actionable recommendations** — three field-ready steps per scenario.

### Assistant and integrations
19. **Intent-aware field ecologist** — focuses species, opens pages, and queues simulations from natural language.
20. **Structured API** — every capability is available headlessly under `/api/v1`.

### Conservation operations
21. **Priority triage** — a weighted 0–100 score across extinction risk, habitat health, genetic diversity, population trend, and range shift, with the top drivers and a suggested intervention; the atlas can sort by it.
22. **Field plan lifecycle** — inspect, rename, re-scope, export, and prune plans and their saved runs; reopen any simulation run in the lab with its study seed.
23. **Occurrence quality report** — per-page dataset, basis-of-record, year, and GBIF flag facets, a basis-of-record search filter, and CSV/JSON export.
24. **Extinction-risk explanation** — every species' risk index is decomposed into weighted drivers (status baseline, habitat, genetics, trend, range) whose contributions sum exactly to the reported total; the dossier shows the stacked attribution and a plain-language summary.
25. **Ecosystem timeline scrubber** — a deterministic multi-epoch projection of the whole atlas with population, habitat, risk, and diversity indices, endangered counts, and per-epoch notable events; scrub, step, or play it on the overview.
26. **Field report export** — one species rendered as a portable Markdown or JSON report: identity, metrics, risk explanation, 12-epoch history, stewardship priority, related species, and provenance.
27. **Regional pressure hotspots** — the atlas aggregated per biogeographic region: species count, endangered count, average risk and triage score, and each region's lead species, ranked so the hottest region comes first.

---

## Quick start

Prerequisites: **Node 20.11+**, **npm 10+**.

```bash
git clone https://github.com/shivang-jindal/BioSphere.git
cd BioSphere
npm install
npm run dev
```

- Web: <http://localhost:5173>
- API: <http://localhost:4000/health>

Copy `.env.example` to `.env` to change ports, CORS origins, or logging.

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | API + web with prefixed output |
| `npm run dev:server` | API only (tsx watch) |
| `npm run dev:client` | Vite dev server only |
| `npm run typecheck` | Shared build, then server and client type-checks |
| `npm run lint` | ESLint over the whole workspace |
| `npm test` | Vitest unit + integration suite |
| `npm run build` | Production build for shared, server, and client |
| `npm run verify` | The full gate: typecheck → lint → test → build |
| `npm run smoke` | Post-deployment smoke test against a running API |

---

## API

All endpoints are under `/api/v1` and validate input with Zod.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Liveness/uptime probe |
| `GET` | `/api/v1/version` | Service name and API version |
| `GET` | `/api/v1/capabilities` | Categories, regions, metrics, actions |
| `GET` | `/api/v1/catalog` | Search and filter species |
| `GET` | `/api/v1/catalog/:id` | Detail with history and related species |
| `GET` | `/api/v1/catalog/:id/risk-breakdown` | Weighted drivers that explain the extinction-risk index |
| `GET` | `/api/v1/catalog/:id/report` | Field report as Markdown (`?format=json` for pipelines) |
| `GET` | `/api/v1/analytics/summary` | Portfolio analytics |
| `GET` | `/api/v1/analytics/priorities` | Weighted conservation triage with drivers |
| `GET` | `/api/v1/analytics/regions` | Regional pressure hotspots ranked by average extinction risk |
| `GET` | `/api/v1/ecosystem/timeline` | Deterministic multi-epoch biosphere projection (`?periods=2..48`) |
| `POST` | `/api/v1/simulate` | Run a deterministic intervention |
| `POST` | `/api/v1/ai/chat` | Field-ecologist reply plus actions |
| `POST` | `/api/v1/share-links` | Encode a shareable view |
| `GET` | `/api/v1/share-links/:token` | Decode a shareable view |
| `POST` | `/api/v1/observations/search` | Search GBIF occurrences in a bounded area |
| `GET` | `/api/v1/workspaces` | List field plans |
| `POST` | `/api/v1/workspaces` | Create a field plan |
| `GET` | `/api/v1/workspaces/:id` | Read one field plan |
| `PATCH` | `/api/v1/workspaces/:id` | Update a plan's name, seed, or notes |
| `DELETE` | `/api/v1/workspaces/:id` | Delete a field plan |
| `POST` | `/api/v1/workspaces/:id/runs` | Run a scenario into a plan |
| `DELETE` | `/api/v1/workspaces/:id/runs/:runId` | Prune a saved scenario run |

The catalogue accepts `sort=name|risk|priority` alongside its text, category,
region, status, and pagination filters. Validation failures return `400` with a
machine-readable `issues` array.
Unknown routes return a structured `404`, and unexpected failures never leak
internals.

---

## Architecture

```
BioSphere/
├── client/                 # React 18 + Vite 6 + Tailwind v4
│   └── src/
│       ├── components/     # shell, living globe, sparkline, toasts
│       ├── pages/          # overview, atlas, simulator, ecologist, settings
│       └── store/          # Zustand filters and selection
├── server/
│   └── src/
│       ├── domain/engine.ts  # deterministic ecology + simulation
│       ├── http/             # routes and middleware
│       └── app.ts            # testable Express factory
├── shared/                 # Zod schemas, catalogue, derived types
└── scripts/                # dev launcher, verify pipeline, smoke test
```

`createApp({ config, logger })` keeps the HTTP layer testable without binding a
port; the engine has no I/O and can be imported anywhere.

---

## Testing

The suite covers deterministic generation, filtering, pagination, risk scoring,
risk attribution, ecosystem timelines, field reports, priority triage,
occurrence summaries and GBIF query forwarding, field-plan lifecycle and disk
persistence, simulation bounds, share-link round-trips, assistant intents,
validation, and every public endpoint:

```bash
npm test
```

---

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and
the [Code of Conduct](CODE_OF_CONDUCT.md). Security reports go through
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Shivang Jindal

## Firebase

- **Project:** `nexhub-github` (all Nex sites share this project).
- **Hosting site:** https://biosphere-nex.web.app
- **Web app:** none registered for this site; reuse the shared web config below.
- **Web config (public by design - the apiKey is not a secret):**
  ```js
  { apiKey: "AIzaSyARiystwHlevMcBQQRtmhn6ABlLz72Dzos", authDomain: "nexhub-github.firebaseapp.com",
    projectId: "nexhub-github", storageBucket: "nexhub-github.firebasestorage.app", messagingSenderId: "558198861790" }
  ```
- **Deploy:** `npm run build`, then `firebase deploy --only hosting:biosphere-nex --project nexhub-github`
  (requires `{ "hosting": { "site": "biosphere-nex", "public": "client/dist" } }` in `firebase.json`).
- **Authorized domains:** Firebase console -> Authentication -> Settings -> Authorized domains -> add `biosphere-nex.web.app`.
- **Project quota:** new Firebase projects cannot be created (the org is at its 9-project limit), so new products get another Hosting site inside an existing project.
