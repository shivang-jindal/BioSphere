import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, MapPinned, Search } from 'lucide-react';

import { BASIS_OF_RECORD_OPTIONS } from '@biosphere/shared';

import { apiGet, apiPost } from '../lib/api';
import { downloadCsv, downloadJson } from '../lib/format';
import { ErrorNote, EmptyState, Panel, SectionHeading, StatCard } from '../components/ui';

type Project = { id: string; name: string };
type Facet = { label: string; count: number };
type Query = {
  name: string;
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
  yearFrom?: number;
  yearTo?: number;
  basisOfRecord?: string;
  offset?: number;
};
type OccurrenceRecord = {
  id: string;
  scientificName: string;
  eventDate: string | null;
  year: number | null;
  latitude: number | null;
  longitude: number | null;
  basisOfRecord: string;
  datasetKey: string | null;
  datasetName: string | null;
  issues: string[];
};
type Result = {
  query: Query;
  taxon: { key: number; scientificName: string; rank: string };
  total: number;
  offset: number;
  limit: number;
  returned: number;
  fetchedAt: string;
  records: OccurrenceRecord[];
  summary: {
    records: number;
    coordinateBearing: number;
    withoutCoordinates: number;
    withIssues: number;
    datasets: Facet[];
    basisOfRecord: Facet[];
    years: Array<{ year: number; count: number }>;
    issues: Facet[];
  };
  source: { name: string; url: string; docs: string; citation: string };
  interpretation: string;
};

const initial = {
  name: 'Panthera tigris',
  minLatitude: '5',
  maxLatitude: '30',
  minLongitude: '65',
  maxLongitude: '105',
  yearFrom: '',
  yearTo: '',
  basisOfRecord: ''
};

const CSV_COLUMNS = [
  { key: 'id', label: 'gbifID' },
  { key: 'scientificName', label: 'scientificName' },
  { key: 'eventDate', label: 'eventDate' },
  { key: 'year', label: 'year' },
  { key: 'latitude', label: 'decimalLatitude' },
  { key: 'longitude', label: 'decimalLongitude' },
  { key: 'basisOfRecord', label: 'basisOfRecord' },
  { key: 'datasetKey', label: 'datasetKey' },
  { key: 'datasetName', label: 'datasetName' },
  { key: 'issues', label: 'issues' }
];

function recordsForCsv(records: OccurrenceRecord[]): Array<Record<string, unknown>> {
  return records.map((record) => ({ ...record, issues: record.issues.join('; ') }));
}

function FacetList({ title, facets, empty }: { title: string; facets: Facet[]; empty: string }) {
  const max = Math.max(1, ...facets.map((facet) => facet.count));
  return (
    <div className="rounded-xl border border-line bg-surface-sunken/40 p-4">
      <p className="text-3xs uppercase tracking-wider text-ink-faint">{title}</p>
      {facets.length ? (
        <ul className="mt-3 space-y-2">
          {facets.map((facet) => (
            <li key={facet.label}>
              <div className="mb-1 flex items-center justify-between gap-2 text-2xs">
                <span className="truncate text-ink-muted" title={facet.label}>{facet.label}</span>
                <span className="font-mono text-ink-faint">{facet.count}</span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-brand-400/70" style={{ width: `${(facet.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-ink-faint">{empty}</p>
      )}
    </div>
  );
}

export function ObservationsPage() {
  const [form, setForm] = useState(initial);
  const [projectId, setProjectId] = useState('');
  const [selectedRecordId, setSelectedRecordId] = useState('');
  const projects = useQuery({ queryKey: ['workspaces'], queryFn: () => apiGet<{ projects: Project[] }>('/workspaces') });
  const search = useMutation({
    mutationFn: (offset: number) =>
      apiPost<{ result: Result; saved: boolean }>('/observations/search', {
        name: form.name,
        minLatitude: Number(form.minLatitude),
        maxLatitude: Number(form.maxLatitude),
        minLongitude: Number(form.minLongitude),
        maxLongitude: Number(form.maxLongitude),
        ...(form.yearFrom ? { yearFrom: Number(form.yearFrom) } : {}),
        ...(form.yearTo ? { yearTo: Number(form.yearTo) } : {}),
        ...(form.basisOfRecord ? { basisOfRecord: form.basisOfRecord } : {}),
        offset,
        ...(projectId ? { projectId } : {})
      })
  });
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const result = search.data?.result;
  const bounds = result?.query ?? {
    minLatitude: Number(form.minLatitude),
    maxLatitude: Number(form.maxLatitude),
    minLongitude: Number(form.minLongitude),
    maxLongitude: Number(form.maxLongitude)
  };
  const selectedRecord = result?.records.find((record) => record.id === selectedRecordId) ?? result?.records[0];
  const years = result?.summary.years ?? [];
  const maxYear = Math.max(1, ...years.map((entry) => entry.count));

  const latitudeError =
    form.minLatitude !== '' &&
    form.maxLatitude !== '' &&
    Number.isFinite(Number(form.minLatitude)) &&
    Number.isFinite(Number(form.maxLatitude)) &&
    Number(form.minLatitude) > Number(form.maxLatitude)
      ? 'Minimum latitude must not exceed maximum latitude.'
      : '';
  const longitudeError =
    form.minLongitude !== '' &&
    form.maxLongitude !== '' &&
    Number.isFinite(Number(form.minLongitude)) &&
    Number.isFinite(Number(form.maxLongitude)) &&
    Number(form.minLongitude) > Number(form.maxLongitude)
      ? 'Minimum longitude must not exceed maximum longitude.'
      : '';
  const yearError =
    form.yearFrom && form.yearTo && Number(form.yearFrom) > Number(form.yearTo)
      ? 'Year from must not be later than year to.'
      : '';
  const formError = latitudeError || longitudeError || yearError;

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="GBIF occurrence records"
        title="Search species observations"
        description="Resolve a scientific name, then find georeferenced occurrence records inside a bounded area and optional year range."
      />
      <Panel title="Search scope" description="The first page is capped at 100 records. Keep the area focused for practical field planning.">
        <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => { event.preventDefault(); search.mutate(0); }}>
          <label className="label sm:col-span-2">Scientific name<input className="input mt-1" required minLength={2} maxLength={120} value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Panthera tigris" /></label>
          <label className="label">Minimum latitude<input className="input mt-1" type="number" min="-90" max="90" step="any" required value={form.minLatitude} onChange={(event) => update('minLatitude', event.target.value)} /></label>
          <label className="label">Maximum latitude<input className="input mt-1" type="number" min="-90" max="90" step="any" required value={form.maxLatitude} onChange={(event) => update('maxLatitude', event.target.value)} /></label>
          <label className="label">Minimum longitude<input className="input mt-1" type="number" min="-180" max="180" step="any" required value={form.minLongitude} onChange={(event) => update('minLongitude', event.target.value)} /></label>
          <label className="label">Maximum longitude<input className="input mt-1" type="number" min="-180" max="180" step="any" required value={form.maxLongitude} onChange={(event) => update('maxLongitude', event.target.value)} /></label>
          <label className="label">Year from<input className="input mt-1" type="number" min="1800" max={new Date().getFullYear()} value={form.yearFrom} onChange={(event) => update('yearFrom', event.target.value)} placeholder="Any" /></label>
          <label className="label">Year to<input className="input mt-1" type="number" min="1800" max={new Date().getFullYear()} value={form.yearTo} onChange={(event) => update('yearTo', event.target.value)} placeholder="Any" /></label>
          <label className="label">Record basis<select className="input mt-1" value={form.basisOfRecord} onChange={(event) => update('basisOfRecord', event.target.value)}><option value="">Any basis</option>{BASIS_OF_RECORD_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          <label className="label sm:col-span-2">Save in field plan<select className="input mt-1" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">Do not save</option>{projects.data?.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>{projects.isPending ? <span className="mt-1 block text-3xs normal-case tracking-normal text-ink-faint">Loading field plans…</span> : projects.isError ? <span className="mt-1 block text-3xs normal-case tracking-normal text-amber-200">Field plans unavailable; the search will run without saving.</span> : null}</label>
          <div className="flex items-end"><button className="btn btn-primary w-full" disabled={search.isPending || Boolean(formError)}><Search className="h-4 w-4" />{search.isPending ? 'Searching GBIF…' : 'Search occurrence records'}</button></div>
          {formError ? <p className="text-xs text-rose-200 sm:col-span-2" role="alert">{formError}</p> : null}
        </form>
      </Panel>

      {search.isError ? <ErrorNote message={(search.error as Error).message} onRetry={() => search.mutate(result?.offset ?? 0)} /> : null}

      {result ? (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <StatCard label="Matched taxon" value={result.taxon.scientificName} hint={`${result.taxon.rank} · GBIF key ${result.taxon.key}`} icon={<MapPinned className="h-4 w-4" />} />
            <StatCard label="Matching records" value={result.total.toLocaleString()} hint="Provider total for this query" />
            <StatCard label="Displayed records" value={result.returned} hint={`Fetched ${new Date(result.fetchedAt).toLocaleString()}`} />
          </div>

          <Panel
            title="Occurrence field"
            description={`Records ${result.offset + 1}–${result.offset + result.returned} of ${result.total.toLocaleString()}. Point positions come from GBIF coordinates; this is not a range map or abundance surface.`}
            actions={
              <div className="flex gap-2">
                <button className="btn text-xs" disabled={result.offset === 0 || search.isPending} onClick={() => search.mutate(Math.max(0, result.offset - result.limit))}>Previous</button>
                <button className="btn text-xs" disabled={result.offset + result.returned >= result.total || search.isPending} onClick={() => search.mutate(result.offset + result.limit)}>Next page</button>
              </div>
            }
          >
            <div className="grid gap-4 xl:grid-cols-[1.4fr_.6fr]">
              <div className="overflow-hidden rounded-xl border border-brand-400/20 bg-surface-sunken p-2">
                <svg role="img" aria-label={`Plot of ${result.returned} occurrence record coordinates within the search bounds`} viewBox="0 0 1000 470" className="w-full">
                  <defs>
                    <pattern id="field-grid" width="50" height="47" patternUnits="userSpaceOnUse"><path d="M 50 0 L 0 0 0 47" fill="none" stroke="var(--color-brand-300)" strokeOpacity=".12" strokeWidth="1" /></pattern>
                  </defs>
                  <rect width="1000" height="470" fill="url(#field-grid)" />
                  {Array.from({ length: 9 }, (_, index) => <line key={`lat-${index}`} x1="0" x2="1000" y1={index * 58.75} y2={index * 58.75} stroke="var(--color-brand-300)" strokeOpacity=".07" strokeDasharray="3 7" />)}
                  {result.records.map((record, index) => {
                    if (record.latitude === null || record.longitude === null) return null;
                    const x = 20 + ((record.longitude - bounds.minLongitude) / Math.max(.0001, bounds.maxLongitude - bounds.minLongitude)) * 960;
                    const y = 20 + ((bounds.maxLatitude - record.latitude) / Math.max(.0001, bounds.maxLatitude - bounds.minLatitude)) * 430;
                    const active = selectedRecord?.id === record.id;
                    return (
                      <g key={`${record.id}-${index}`} role="button" tabIndex={0} aria-label={`${record.scientificName}, ${record.eventDate ?? record.year ?? 'date unknown'}, ${record.latitude}, ${record.longitude}`} onClick={() => setSelectedRecordId(record.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedRecordId(record.id); } }} className="cursor-pointer">
                        <circle cx={x} cy={y} r={active ? 14 : 10} fill="var(--color-brand-400)" fillOpacity={active ? .28 : .14} />
                        <circle cx={x} cy={y} r={active ? 5 : 3.5} fill={active ? 'var(--color-brand-100)' : 'var(--color-brand-200)'} stroke="var(--color-brand-800)" strokeWidth="1.5" />
                        <title>{record.scientificName} · {record.eventDate ?? record.year ?? 'unknown date'}</title>
                      </g>
                    );
                  })}
                  <text x="12" y="16" fill="var(--color-brand-200)" fillOpacity=".75" fontSize="11" fontFamily="monospace">{bounds.maxLatitude.toFixed(1)}°</text>
                  <text x="12" y="462" fill="var(--color-brand-200)" fillOpacity=".75" fontSize="11" fontFamily="monospace">{bounds.minLatitude.toFixed(1)}°</text>
                  <text x="930" y="462" fill="var(--color-brand-200)" fillOpacity=".75" fontSize="11" fontFamily="monospace">{bounds.maxLongitude.toFixed(1)}°</text>
                </svg>
                <p className="px-1 pb-1 text-3xs text-ink-faint">{result.summary.coordinateBearing} plotted · {result.summary.withoutCoordinates} without coordinates on this page</p>
              </div>
              <div className="space-y-3">
                <div className="rounded-xl border border-brand-400/20 bg-brand-500/5 p-4">
                  <p className="text-3xs uppercase tracking-[.18em] text-brand-200">Selected record</p>
                  {selectedRecord ? (
                    <>
                      <p className="mt-2 text-lg font-semibold text-ink">{selectedRecord.scientificName}</p>
                      <p className="mt-1 text-xs text-ink-muted">{selectedRecord.eventDate ?? selectedRecord.year ?? 'Date not supplied'} · {selectedRecord.basisOfRecord}</p>
                      <p className="mt-3 font-mono text-xs text-brand-100">{selectedRecord.latitude?.toFixed(5)}, {selectedRecord.longitude?.toFixed(5)}</p>
                      <p className="mt-1 truncate text-2xs text-ink-faint" title={selectedRecord.datasetName ?? selectedRecord.datasetKey ?? undefined}>{selectedRecord.datasetName ?? selectedRecord.datasetKey ?? 'Dataset not supplied'}</p>
                      {selectedRecord.issues.length ? <p className="mt-2 text-3xs text-amber-200">GBIF flags: {selectedRecord.issues.join(', ')}</p> : null}
                      <a className="mt-3 inline-block text-xs text-brand-200 underline" href={`https://www.gbif.org/occurrence/${encodeURIComponent(selectedRecord.id)}`} target="_blank" rel="noreferrer">Open this occurrence record ↗</a>
                    </>
                  ) : (
                    <p className="mt-2 text-xs text-ink-muted">No coordinate-bearing results in this page.</p>
                  )}
                </div>
                <div className="rounded-xl border border-line bg-surface-sunken/40 p-4">
                  <div className="flex items-center justify-between"><p className="text-3xs uppercase tracking-wider text-ink-faint">Records by year · displayed page</p><span className="font-mono text-xs text-ink-muted">{years.length} years</span></div>
                  {years.length ? (
                    <div className="mt-3 flex h-24 items-end gap-1">
                      {years.map((entry) => <div key={entry.year} title={`${entry.year}: ${entry.count}`} className="relative flex-1 rounded-t bg-brand-500/80" style={{ height: `${Math.max(6, (entry.count / maxYear) * 100)}%` }}><span className="absolute -bottom-4 left-1/2 -translate-x-1/2 text-3xs text-ink-faint">{String(entry.year).slice(2)}</span></div>)}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-ink-faint">No usable year values in displayed records.</p>
                  )}
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="Page composition" description="Facets computed from the displayed records. Quality flags are GBIF's own, not a judgement of the record.">
            <div className="grid gap-3 md:grid-cols-3">
              <FacetList title="Contributing datasets" facets={result.summary.datasets} empty="No dataset identifiers returned." />
              <FacetList title="Basis of record" facets={result.summary.basisOfRecord} empty="No basis values returned." />
              <FacetList title={`Quality flags · ${result.summary.withIssues}/${result.summary.records} records flagged`} facets={result.summary.issues} empty="No GBIF quality flags on this page." />
            </div>
          </Panel>

          <Panel
            title="Georeferenced occurrences"
            description={`Query: ${result.taxon.scientificName}${result.query.basisOfRecord ? ` · ${result.query.basisOfRecord}` : ''}`}
            actions={
              <div className="flex gap-1.5">
                <button className="btn text-xs" onClick={() => downloadJson(`gbif-occurrences-${result.taxon.key}.json`, result)}><Download className="h-3.5 w-3.5" />JSON</button>
                <button className="btn btn-primary text-xs" onClick={() => downloadCsv(`gbif-occurrences-${result.taxon.key}.csv`, CSV_COLUMNS, recordsForCsv(result.records))} disabled={!result.records.length}><Download className="h-3.5 w-3.5" />CSV</button>
              </div>
            }
          >
            <div className="mb-4 rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">{result.interpretation}</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-ink-faint">
                  <tr><th className="p-2">Date</th><th className="p-2">Coordinates</th><th className="p-2">Record basis</th><th className="p-2">Dataset</th><th className="p-2">Flags</th><th className="p-2">GBIF record</th></tr>
                </thead>
                <tbody>
                  {result.records.map((record) => (
                    <tr
                      key={record.id}
                      tabIndex={0}
                      aria-label={`${record.scientificName}, ${record.eventDate ?? record.year ?? 'date unknown'}`}
                      onClick={() => setSelectedRecordId(record.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedRecordId(record.id);
                        }
                      }}
                      className={`cursor-pointer border-t border-line ${selectedRecord?.id === record.id ? 'bg-brand-500/5' : 'hover:bg-white/[.03]'}`}
                    >
                      <td className="p-2">{record.eventDate ?? record.year ?? '—'}</td>
                      <td className="p-2 font-mono">{record.latitude !== null && record.longitude !== null ? `${record.latitude}, ${record.longitude}` : '—'}</td>
                      <td className="p-2">{record.basisOfRecord}</td>
                      <td className="p-2">{record.datasetName ?? record.datasetKey ?? '—'}</td>
                      <td className="p-2 text-amber-200" title={record.issues.join(', ')}>{record.issues.length ? `${record.issues.length} flagged` : '—'}</td>
                      <td className="p-2"><a className="text-brand-300 underline" href={`https://www.gbif.org/occurrence/${encodeURIComponent(record.id)}`} target="_blank" rel="noreferrer">{record.id || 'Open'}</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 flex flex-wrap gap-3 text-xs">
              <a className="text-brand-300 underline" href={result.source.docs} target="_blank" rel="noreferrer">API documentation</a>
              <a className="text-brand-300 underline" href={result.source.citation} target="_blank" rel="noreferrer">GBIF citation guidance</a>
            </p>
          </Panel>
        </>
      ) : (
        <Panel>
          <EmptyState
            icon={<MapPinned className="h-5 w-5" />}
            title="Search GBIF to find recorded observations"
            description="Results include coordinates, datasets, and GBIF quality flags. The legacy species atlas and scenario model are illustrative and do not represent live ecological measurements."
          />
        </Panel>
      )}
    </div>
  );
}
