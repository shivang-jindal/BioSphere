/**
 * Pure summaries over GBIF occurrence pages.
 *
 * The provider returns raw records; this module turns one page into the
 * facets a field researcher actually scans: which datasets contributed, how
 * records were made, which years are represented, and which GBIF quality
 * flags need attention. No I/O, so the whole report is unit-testable.
 */

export interface OccurrenceRecordLike {
  year: number | null;
  eventDate: string | null;
  basisOfRecord: string;
  datasetKey: string | null;
  datasetName: string | null;
  issues: string[];
  latitude: number | null;
  longitude: number | null;
}

export interface OccurrenceFacet {
  label: string;
  count: number;
}

export interface OccurrenceSummary {
  records: number;
  coordinateBearing: number;
  withoutCoordinates: number;
  withIssues: number;
  datasets: OccurrenceFacet[];
  basisOfRecord: OccurrenceFacet[];
  years: Array<{ year: number; count: number }>;
  issues: OccurrenceFacet[];
}

function recordYear(record: OccurrenceRecordLike): number | null {
  if (record.year !== null && Number.isInteger(record.year)) return record.year;
  const parsed = record.eventDate?.slice(0, 4);
  const year = parsed ? Number(parsed) : Number.NaN;
  return Number.isInteger(year) && year > 0 ? year : null;
}

function countBy(values: string[], limit?: number): OccurrenceFacet[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const sorted = [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return limit ? sorted.slice(0, limit) : sorted;
}

export function summarizeOccurrences(records: OccurrenceRecordLike[]): OccurrenceSummary {
  const yearCounts = new Map<number, number>();
  for (const record of records) {
    const year = recordYear(record);
    if (year !== null) yearCounts.set(year, (yearCounts.get(year) ?? 0) + 1);
  }

  const coordinateBearing = records.filter(
    (record) => record.latitude !== null && record.longitude !== null
  ).length;

  return {
    records: records.length,
    coordinateBearing,
    withoutCoordinates: records.length - coordinateBearing,
    withIssues: records.filter((record) => record.issues.length > 0).length,
    datasets: countBy(records.map((record) => record.datasetName ?? record.datasetKey ?? 'Unknown dataset'), 8),
    basisOfRecord: countBy(records.map((record) => record.basisOfRecord)),
    years: [...yearCounts.entries()]
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => a.year - b.year),
    issues: countBy(records.flatMap((record) => record.issues))
  };
}
