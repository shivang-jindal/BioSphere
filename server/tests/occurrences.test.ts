import { afterEach, describe, expect, it, vi } from 'vitest';

import { summarizeOccurrences, type OccurrenceRecordLike } from '../src/domain/occurrences.js';
import { searchOccurrences } from '../src/providers/gbif.js';

const records: OccurrenceRecordLike[] = [
  {
    year: 2020,
    eventDate: '2020-04-01',
    basisOfRecord: 'HUMAN_OBSERVATION',
    datasetKey: 'dataset-a',
    datasetName: 'Museum A',
    issues: ['COORDINATE_ROUNDED'],
    latitude: 1,
    longitude: 2
  },
  {
    year: null,
    eventDate: '2019-07-12',
    basisOfRecord: 'PRESERVED_SPECIMEN',
    datasetKey: 'dataset-b',
    datasetName: null,
    issues: [],
    latitude: null,
    longitude: null
  },
  {
    year: 2019,
    eventDate: null,
    basisOfRecord: 'HUMAN_OBSERVATION',
    datasetKey: 'dataset-a',
    datasetName: 'Museum A',
    issues: ['COORDINATE_ROUNDED', 'TAXON_MATCH_HIGHERRANK'],
    latitude: 3,
    longitude: 4
  },
  {
    year: null,
    eventDate: null,
    basisOfRecord: 'unknown',
    datasetKey: null,
    datasetName: null,
    issues: [],
    latitude: 5,
    longitude: null
  }
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('occurrence summaries', () => {
  it('counts coordinates, datasets, bases, years, and quality flags', () => {
    const summary = summarizeOccurrences(records);
    expect(summary).toMatchObject({
      records: 4,
      coordinateBearing: 2,
      withoutCoordinates: 2,
      withIssues: 2
    });
    expect(summary.datasets).toEqual([
      { label: 'Museum A', count: 2 },
      { label: 'dataset-b', count: 1 },
      { label: 'Unknown dataset', count: 1 }
    ]);
    expect(summary.basisOfRecord).toEqual([
      { label: 'HUMAN_OBSERVATION', count: 2 },
      { label: 'PRESERVED_SPECIMEN', count: 1 },
      { label: 'unknown', count: 1 }
    ]);
    expect(summary.years).toEqual([
      { year: 2019, count: 2 },
      { year: 2020, count: 1 }
    ]);
    expect(summary.issues).toEqual([
      { label: 'COORDINATE_ROUNDED', count: 2 },
      { label: 'TAXON_MATCH_HIGHERRANK', count: 1 }
    ]);
  });

  it('handles an empty page', () => {
    expect(summarizeOccurrences([])).toMatchObject({
      records: 0,
      coordinateBearing: 0,
      withoutCoordinates: 0,
      withIssues: 0,
      datasets: [],
      basisOfRecord: [],
      years: [],
      issues: []
    });
  });
});

describe('GBIF occurrence provider', () => {
  it('forwards bounds, years, and basis filters, then summarizes the page', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('/species/match')) {
          return new Response(JSON.stringify({ usageKey: 2435099, scientificName: 'Panthera tigris', rank: 'SPECIES' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        return new Response(
          JSON.stringify({
            count: 12,
            results: [
              {
                gbifID: '1',
                scientificName: 'Panthera tigris',
                eventDate: '2021-02-03',
                year: 2021,
                decimalLatitude: 20,
                decimalLongitude: 80,
                basisOfRecord: 'HUMAN_OBSERVATION',
                datasetKey: 'dataset-a',
                datasetName: 'Tiger records',
                issues: ['COORDINATE_ROUNDED']
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      })
    );

    const result = await searchOccurrences({
      name: 'Panthera tigris',
      minLatitude: 5,
      maxLatitude: 30,
      minLongitude: 65,
      maxLongitude: 105,
      yearFrom: 2010,
      yearTo: 2025,
      basisOfRecord: 'HUMAN_OBSERVATION'
    });

    expect(urls).toHaveLength(2);
    const occurrenceUrl = urls[1] ?? '';
    expect(occurrenceUrl).toContain('basisOfRecord=HUMAN_OBSERVATION');
    expect(occurrenceUrl).toContain('year=2010%2C2025');
    expect(occurrenceUrl).toContain('decimalLatitude=5%2C30');
    expect(occurrenceUrl).toContain('decimalLongitude=65%2C105');
    expect(result.summary).toMatchObject({ records: 1, coordinateBearing: 1, withIssues: 1 });
    expect(result.summary.datasets[0]).toEqual({ label: 'Tiger records', count: 1 });
    expect(result.records[0]).toMatchObject({ id: '1', year: 2021, basisOfRecord: 'HUMAN_OBSERVATION' });
  });
});
