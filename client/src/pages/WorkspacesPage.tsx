import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Download, FolderPlus, Pencil, Play, Trash2, X } from 'lucide-react';

import { apiDelete, apiGet, apiPatch, apiPost } from '../lib/api';
import { downloadJson, timeAgo } from '../lib/format';
import { useToast } from '../components/Toast';
import { ConfirmDialog, ErrorNote, Panel, SectionHeading, Spinner } from '../components/ui';
import { useAppStore } from '../store/appStore';

type SavedRun = { id: string; scenario: string; result: unknown; createdAt: string };
type StudyProject = {
  id: string;
  name: string;
  seed: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  runs: SavedRun[];
};

type PendingDelete =
  | { kind: 'plan'; projectId: string; label: string }
  | { kind: 'run'; projectId: string; runId: string; label: string };

function runImpact(result: unknown): number | null {
  if (typeof result !== 'object' || result === null) return null;
  const value = (result as { impactScore?: unknown }).impactScore;
  return typeof value === 'number' ? value : null;
}

function runSimulation(result: unknown): { action: string; targetId: string } | null {
  if (typeof result !== 'object' || result === null) return null;
  const { action, targetId } = result as { action?: unknown; targetId?: unknown };
  return typeof action === 'string' && typeof targetId === 'string' ? { action, targetId } : null;
}

export function WorkspacesPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [seed, setSeed] = useState('');
  const [notes, setNotes] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editSeed, setEditSeed] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const setSimulationPrefill = useAppStore((state) => state.setSimulationPrefill);
  const { addToast } = useToast();
  const client = useQueryClient();
  const projects = useQuery({ queryKey: ['workspaces'], queryFn: () => apiGet<{ projects: StudyProject[] }>('/workspaces') });

  const create = useMutation({
    mutationFn: () => apiPost<{ project: StudyProject }>('/workspaces', { name, seed, notes }),
    onSuccess: () => {
      setName('');
      setSeed('');
      setNotes('');
      void client.invalidateQueries({ queryKey: ['workspaces'] });
      addToast({ type: 'success', title: 'Field plan created' });
    },
    onError: (error: Error) => addToast({ type: 'error', title: 'Could not create field plan', message: error.message })
  });

  const update = useMutation({
    mutationFn: (input: { id: string; name: string; seed: string; notes: string }) =>
      apiPatch<{ project: StudyProject }>(`/workspaces/${encodeURIComponent(input.id)}`, {
        name: input.name,
        seed: input.seed,
        notes: input.notes
      }),
    onSuccess: () => {
      setEditingId(null);
      void client.invalidateQueries({ queryKey: ['workspaces'] });
      addToast({ type: 'success', title: 'Field plan updated' });
    },
    onError: (error: Error) => addToast({ type: 'error', title: 'Could not update field plan', message: error.message })
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiDelete(`/workspaces/${encodeURIComponent(id)}`),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['workspaces'] });
      addToast({ type: 'success', title: 'Field plan deleted' });
    },
    onError: (error: Error) => addToast({ type: 'error', title: 'Could not delete field plan', message: error.message })
  });

  const removeRun = useMutation({
    mutationFn: (input: { projectId: string; runId: string }) =>
      apiDelete<{ project: StudyProject }>(
        `/workspaces/${encodeURIComponent(input.projectId)}/runs/${encodeURIComponent(input.runId)}`
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['workspaces'] });
      addToast({ type: 'success', title: 'Scenario run deleted' });
    },
    onError: (error: Error) => addToast({ type: 'error', title: 'Could not delete scenario run', message: error.message })
  });

  function startEditing(project: StudyProject) {
    setEditingId(project.id);
    setEditName(project.name);
    setEditSeed(project.seed);
    setEditNotes(project.notes);
  }

  function openRun(project: StudyProject, run: SavedRun) {
    const simulation = runSimulation(run.result);
    if (!simulation) {
      addToast({ type: 'info', title: 'Not a simulation run', message: 'This report is an occurrence search; export it to inspect the records.' });
      return;
    }
    setSimulationPrefill({ ...simulation, workspaceId: project.id });
    navigate('/simulator');
  }

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="conservation planning"
        title="Field plans"
        description="Keep a conservation planning brief with a reproducible scenario seed and habitat intervention runs. Population and cascade outputs are modeled scenarios, not field observations."
        actions={<Link className="btn text-xs" to="/simulator">Open simulator <ArrowRight className="h-3.5 w-3.5" /></Link>}
      />
      <Panel title="Create field plan" description="Name the question you want to investigate. Its seed will be used to reproduce each saved scenario.">
        <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
          <label className="label">Study name<input className="input mt-1" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="A clear question or location" /></label>
          <label className="label">Scenario seed<input className="input mt-1" required maxLength={120} value={seed} onChange={(event) => setSeed(event.target.value)} placeholder="A reproducible seed" /></label>
          <label className="label md:col-span-2">Assumptions and notes<textarea className="input mt-1 min-h-20" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Scope, assumptions, or decision to support" /></label>
          <div className="md:col-span-2"><button className="btn btn-primary" disabled={create.isPending || !name.trim() || !seed.trim()}><FolderPlus className="h-4 w-4" />{create.isPending ? 'Creating…' : 'Create study'}</button>{!name.trim() || !seed.trim() ? <p className="mt-1 text-3xs text-ink-faint">A study name and scenario seed are required.</p> : null}{create.isError ? <ErrorNote message={(create.error as Error).message} /> : null}</div>
        </form>
      </Panel>
      {projects.isPending ? <Panel><Spinner label="Loading saved studies…" /></Panel> : projects.isError ? <ErrorNote message={(projects.error as Error).message} onRetry={() => void projects.refetch()} /> : projects.data?.projects.length ? <div className="space-y-3">{projects.data.projects.map((project) => <Panel
        key={project.id}
        title={project.name}
        description={`Seed: ${project.seed} · ${project.runs.length} ${project.runs.length === 1 ? 'run' : 'runs'} · updated ${timeAgo(project.updatedAt)}`}
        actions={<div className="flex items-center gap-1">
          <button className="btn btn-ghost px-2" aria-label={`Edit ${project.name}`} title="Edit name, seed, or notes" onClick={() => (editingId === project.id ? setEditingId(null) : startEditing(project))}><Pencil className="h-4 w-4" /></button>
          <button className="btn btn-ghost px-2" aria-label={`Export ${project.name}`} title="Export the full field plan" onClick={() => downloadJson(`study-${project.id}.json`, project)}><Download className="h-4 w-4" /></button>
          <button className="btn btn-ghost px-2" aria-label={`Delete ${project.name}`} title="Delete study and its saved runs" onClick={() => setPendingDelete({ kind: 'plan', projectId: project.id, label: project.name })} disabled={remove.isPending}><Trash2 className="h-4 w-4" /></button>
        </div>}
      >
        {editingId === project.id ? <form className="mb-3 grid gap-2 rounded-xl border border-brand-400/30 bg-brand-500/5 p-3 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); update.mutate({ id: project.id, name: editName, seed: editSeed, notes: editNotes }); }}>
          <label className="label">Study name<input className="input mt-1" required maxLength={100} value={editName} onChange={(event) => setEditName(event.target.value)} /></label>
          <label className="label">Scenario seed<input className="input mt-1" required maxLength={120} value={editSeed} onChange={(event) => setEditSeed(event.target.value)} /></label>
          <label className="label md:col-span-2">Assumptions and notes<textarea className="input mt-1 min-h-16" maxLength={2000} value={editNotes} onChange={(event) => setEditNotes(event.target.value)} /></label>
          <div className="flex gap-2 md:col-span-2">
            <button className="btn btn-primary text-xs" disabled={update.isPending || !editName.trim() || !editSeed.trim()}><Check className="h-3.5 w-3.5" />{update.isPending ? 'Saving…' : 'Save changes'}</button>
            <button type="button" className="btn text-xs" onClick={() => setEditingId(null)}><X className="h-3.5 w-3.5" />Cancel</button>
          </div>
        </form> : project.notes ? <p className="mb-3 text-sm text-ink-muted">{project.notes}</p> : null}
        {project.runs.length ? <ul className="space-y-2">{project.runs.map((run) => {
          const impact = runImpact(run.result);
          const simulation = runSimulation(run.result);
          return <li key={run.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken/50 px-3 py-2">
            <span className="min-w-0">
              <span className="block truncate text-sm text-ink">{run.scenario}</span>
              <span className="block text-3xs text-ink-faint">{timeAgo(run.createdAt)}{impact !== null ? ` · impact ${Math.round(impact)}/100` : ''}</span>
            </span>
            <span className="flex items-center gap-1">
              {simulation ? <button className="btn btn-ghost px-2 text-xs" title="Open this run in the simulator" onClick={() => openRun(project, run)}><Play className="h-3.5 w-3.5" />Re-run</button> : null}
              <button className="btn btn-ghost px-2" aria-label={`Export ${run.scenario}`} title="Export report" onClick={() => downloadJson(`study-run-${run.id}.json`, run.result)}><Download className="h-3.5 w-3.5" /></button>
              <button className="btn btn-ghost px-2" aria-label={`Delete ${run.scenario}`} title="Delete this saved run" disabled={removeRun.isPending} onClick={() => setPendingDelete({ kind: 'run', projectId: project.id, runId: run.id, label: run.scenario })}><Trash2 className="h-3.5 w-3.5" /></button>
            </span>
          </li>;
        })}</ul> : <p className="text-sm text-ink-faint">No habitat scenarios saved yet. Choose this study in the simulator after running a scenario.</p>}
      </Panel>)}</div> : <Panel><p className="py-5 text-center text-sm text-ink-muted">No saved conservation planning yet. Create one to preserve its seed, assumptions, and future runs.</p></Panel>}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.kind === 'plan' ? 'Delete field plan?' : 'Delete saved run?'}
        description={
          pendingDelete?.kind === 'plan'
            ? `“${pendingDelete.label}” and all of its saved runs will be permanently deleted.`
            : pendingDelete
              ? `The saved run “${pendingDelete.label}” will be permanently deleted.`
              : ''
        }
        confirmLabel="Delete"
        pending={remove.isPending || removeRun.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          if (pendingDelete.kind === 'plan') {
            remove.mutate(pendingDelete.projectId, { onSettled: () => setPendingDelete(null) });
          } else {
            removeRun.mutate(
              { projectId: pendingDelete.projectId, runId: pendingDelete.runId },
              { onSettled: () => setPendingDelete(null) }
            );
          }
        }}
      />
    </div>
  );
}
