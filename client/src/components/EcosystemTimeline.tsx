import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

import { apiGet } from '../lib/api';
import { cx } from '../lib/format';
import type { EcosystemTimeline } from '../lib/types';
import { ErrorNote, Panel, Spinner } from './ui';

const PERIODS = 24;
const CHART_WIDTH = 640;
const CHART_HEIGHT = 150;
const CHART_PADDING = 12;

const SERIES = [
  { key: 'populationIndex', label: 'Population', color: 'var(--color-brand-300)' },
  { key: 'riskIndex', label: 'Risk', color: 'var(--color-chart-risk)' },
  { key: 'habitatIndex', label: 'Habitat', color: 'var(--color-chart-availability)' }
] as const;

type SeriesKey = (typeof SERIES)[number]['key'];

const EVENT_TONES: Record<string, string> = {
  boom: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
  recovery: 'border-sky-400/30 bg-sky-400/10 text-sky-200',
  bust: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  decline: 'border-rose-400/30 bg-rose-400/10 text-rose-200'
};

const TREND_TONES: Record<EcosystemTimeline['trend'], string> = {
  recovering: 'text-emerald-300',
  stable: 'text-sky-300',
  declining: 'text-rose-300'
};

export function EcosystemTimelinePanel() {
  const [index, setIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);

  const timeline = useQuery({
    queryKey: ['ecosystem', 'timeline', PERIODS],
    queryFn: () => apiGet<EcosystemTimeline>(`/ecosystem/timeline?periods=${PERIODS}`)
  });

  const points = timeline.data?.points ?? [];
  const lastIndex = Math.max(0, points.length - 1);
  const active = Math.min(index ?? lastIndex, lastIndex);
  const point = points[active];

  useEffect(() => {
    if (!playing || points.length === 0) return;
    const timer = window.setInterval(() => {
      setIndex((current) => {
        const next = (current ?? lastIndex) + 1;
        return next > lastIndex ? 0 : next;
      });
    }, 900);
    return () => window.clearInterval(timer);
  }, [playing, points.length, lastIndex]);

  const chart = useMemo(() => {
    const usableWidth = CHART_WIDTH - CHART_PADDING * 2;
    const usableHeight = CHART_HEIGHT - CHART_PADDING * 2;
    const xAt = (position: number) =>
      CHART_PADDING + (points.length <= 1 ? usableWidth / 2 : (position / (points.length - 1)) * usableWidth);
    const yAt = (value: number) => CHART_PADDING + usableHeight * (1 - Math.max(0, Math.min(100, value)) / 100);

    const paths = Object.fromEntries(
      SERIES.map((series) => [
        series.key,
        points
          .map((entry, position) => `${position === 0 ? 'M' : 'L'}${xAt(position).toFixed(1)},${yAt(entry[series.key]).toFixed(1)}`)
          .join(' ')
      ])
    ) as Record<SeriesKey, string>;

    return { xAt, yAt, paths };
  }, [points]);

  const step = (delta: number) => {
    setPlaying(false);
    setIndex((current) => Math.max(0, Math.min(lastIndex, (current ?? lastIndex) + delta)));
  };

  return (
    <Panel
      title="Biosphere timeline"
      description={`Scrub ${PERIODS} deterministic epochs of the whole atlas: aggregates of every species' projected state.`}
      actions={
        timeline.data ? (
          <span className={cx('chip capitalize', TREND_TONES[timeline.data.trend])}>
            {timeline.data.trend} · avg risk {timeline.data.averageRisk}
          </span>
        ) : null
      }
    >
      {timeline.isPending ? (
        <Spinner label="Projecting epochs…" />
      ) : timeline.isError ? (
        <ErrorNote message={(timeline.error as Error).message} onRetry={() => timeline.refetch()} />
      ) : point ? (
        <div className="space-y-4">
          <div>
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              width="100%"
              height={CHART_HEIGHT}
              role="img"
              aria-label={`Ecosystem indices across ${points.length} epochs, showing epoch ${point.label}`}
              preserveAspectRatio="none"
              className="overflow-visible"
            >
              {[25, 50, 75].map((value) => (
                <line
                  key={value}
                  x1={CHART_PADDING}
                  x2={CHART_WIDTH - CHART_PADDING}
                  y1={chart.yAt(value)}
                  y2={chart.yAt(value)}
                  stroke="rgb(255 255 255 / 0.05)"
                  strokeWidth="1"
                />
              ))}
              {SERIES.map((series) =>
                chart.paths[series.key] ? (
                  <path
                    key={series.key}
                    d={chart.paths[series.key]}
                    fill="none"
                    stroke={series.color}
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ) : null
              )}
              <line
                x1={chart.xAt(active)}
                x2={chart.xAt(active)}
                y1={CHART_PADDING}
                y2={CHART_HEIGHT - CHART_PADDING}
                stroke="var(--color-brand-200)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {SERIES.map((series) => (
                <circle
                  key={series.key}
                  cx={chart.xAt(active)}
                  cy={chart.yAt(point[series.key])}
                  r="3"
                  fill={series.color}
                  stroke="var(--color-surface)"
                  strokeWidth="1.5"
                />
              ))}
            </svg>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-3xs text-ink-faint">
              {SERIES.map((series) => (
                <span key={series.key} className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-4 rounded-full" style={{ backgroundColor: series.color }} aria-hidden="true" />
                  {series.label}
                </span>
              ))}
              <span className="ml-auto font-mono uppercase tracking-wider">epoch {point.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={() => step(-1)} disabled={active === 0} className="btn px-2" aria-label="Previous epoch">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPlaying((value) => !value)}
              className="btn btn-primary px-2.5"
              aria-label={playing ? 'Pause playback' : 'Play epochs'}
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              disabled={active === lastIndex}
              className="btn px-2"
              aria-label="Next epoch"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <input
              type="range"
              min={0}
              max={lastIndex}
              value={active}
              onChange={(event) => {
                setPlaying(false);
                setIndex(Number(event.target.value));
              }}
              className="mx-1 flex-1"
              aria-label="Epoch scrubber"
              aria-valuetext={`Epoch ${point.label}`}
            />
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setIndex(lastIndex);
              }}
              disabled={active === lastIndex}
              className="btn text-xs"
            >
              Latest
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Population index', value: point.populationIndex },
              { label: 'Habitat index', value: point.habitatIndex },
              { label: 'Risk index', value: point.riskIndex },
              { label: 'Diversity index', value: point.diversityIndex }
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-line bg-surface-sunken/60 px-3 py-2">
                <p className="text-3xs font-semibold uppercase tracking-[0.12em] text-ink-faint">{item.label}</p>
                <p className="mt-0.5 font-mono text-lg font-semibold text-ink">{item.value}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-2xs text-ink-muted">
            <span className="chip border-rose-400/30 bg-rose-400/10 text-rose-200">
              {point.endangeredCount} endangered at this epoch
            </span>
            <span className="text-ink-faint">Aggregates across every tracked species; deterministic from each seed.</span>
          </div>

          <div>
            <h3 className="mb-1.5 text-3xs font-semibold uppercase tracking-[0.14em] text-ink-faint">Notable events</h3>
            {point.events.length === 0 ? (
              <p className="text-2xs text-ink-faint">
                {active === 0 ? 'The first epoch has no previous state to compare against.' : 'No standout species movement in this epoch.'}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {point.events.map((event) => (
                  <li key={`${event.entityId}-${event.kind}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-sunken/50 px-3 py-1.5">
                    <span className={cx('chip capitalize', EVENT_TONES[event.kind])}>{event.kind}</span>
                    <span className="text-xs font-semibold text-ink">{event.entityName}</span>
                    <span className="text-2xs text-ink-faint">{event.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </Panel>
  );
}
