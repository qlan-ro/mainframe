/**
 * Names of drafts already seen on linked workers, so the list can still show
 * them while a worker is offline. Never their contents. Drafts of a Cloud
 * version are left out: losing access to the project has to remove them.
 */
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { guardedLocalStorage } from '@/lib/guarded-storage';

type Names = Record<string, ArtifactDraftSummary[]>;

const key = (activeId: string, projectId: string) => 'mf:draft-names:' + JSON.stringify([activeId, projectId]);

function isSummary(value: unknown): value is ArtifactDraftSummary {
  const row = value as Partial<ArtifactDraftSummary> | null;
  return typeof row?.id === 'string' && typeof row.title === 'string' && typeof row.projectId === 'string';
}

function read(activeId: string, projectId: string): Names {
  try {
    const stored: unknown = JSON.parse(guardedLocalStorage.getItem(key(activeId, projectId)) ?? '{}');
    if (!stored || typeof stored !== 'object') return {};
    return Object.fromEntries(
      Object.entries(stored).map(([workerId, rows]) => [workerId, Array.isArray(rows) ? rows.filter(isSummary) : []]),
    );
  } catch {
    return {};
  }
}

function write(activeId: string, projectId: string, names: Names) {
  if (Object.keys(names).length) guardedLocalStorage.setItem(key(activeId, projectId), JSON.stringify(names));
  else guardedLocalStorage.removeItem(key(activeId, projectId));
}

export function knownDrafts(activeId: string, projectId: string, workerId: string) {
  return read(activeId, projectId)[workerId] ?? [];
}

export function rememberDrafts(activeId: string, projectId: string, workerId: string, drafts: ArtifactDraftSummary[]) {
  const rows = drafts
    .filter((d) => !d.base)
    .map(({ id, projectId, title, entrypoint, revision, createdAt, updatedAt }) => ({
      id,
      projectId,
      title,
      entrypoint,
      revision,
      createdAt,
      updatedAt,
    }));
  write(activeId, projectId, { ...read(activeId, projectId), [workerId]: rows });
}

/** Drops the names of every worker outside `workerIds`. */
export function keepDraftNames(activeId: string, projectId: string, workerIds: string[]) {
  const names = Object.entries(read(activeId, projectId)).filter(([id]) => workerIds.includes(id));
  write(activeId, projectId, Object.fromEntries(names));
}
