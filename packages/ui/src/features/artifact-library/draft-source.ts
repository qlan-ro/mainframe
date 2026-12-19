/**
 * Where a library reads and saves private drafts. A linked worker is checked
 * again before every request: the binding, its pairing and its live project.
 * Nothing read from it is stored on this host.
 */
import {
  type ArtifactDraft,
  type ArtifactDraftSummary,
  type EditArtifactDraftInput,
  editArtifactDraft,
  getArtifactDraft,
  listArtifactDrafts,
} from '@/lib/api/artifacts';
import { workerApi } from '@/features/projects/placement/worker-client';
import type { DraftLink } from './draft-links';
import { currentDraftLinks } from './linked-workers';

export interface DraftSource {
  list(): Promise<ArtifactDraftSummary[]>;
  get(draftId: string): Promise<ArtifactDraft>;
  edit(draftId: string, input: EditArtifactDraftInput): Promise<ArtifactDraft>;
}

export const localDraftSource = (projectId: string): DraftSource => ({
  list: () => listArtifactDrafts(projectId),
  get: (draftId) => getArtifactDraft(projectId, draftId),
  edit: (draftId, input) => editArtifactDraft(projectId, draftId, input),
});

/** The worker no longer confirms this project; nothing was read or saved. */
export class DraftLinkGone extends Error {
  override name = 'DraftLinkGone';
}

export function workerDraftSource(activeId: string, projectId: string, link: DraftLink): DraftSource {
  async function ready() {
    const linked = currentDraftLinks(activeId, projectId);
    if (!linked.some((l) => l.workerId === link.workerId && l.projectId === link.projectId))
      throw new DraftLinkGone('This project is no longer linked to that worker. Confirm it again from Run on.');
    const api = await workerApi(link.workerId);
    const projects = await api.projects();
    if (!projects.some((p) => p.id === link.projectId && p.available !== false))
      throw new DraftLinkGone(`The linked project is no longer on ${api.label}.`);
    return api;
  }
  function own<T extends ArtifactDraftSummary>(draft: T, draftId?: string): T {
    if (draft.projectId !== link.projectId || draft.base || (draftId && draft.id !== draftId))
      throw new DraftLinkGone('The worker returned a different draft. Nothing was opened.');
    return draft;
  }
  return {
    list: async () =>
      (await (await ready()).drafts.list(link.projectId)).filter((d) => d.projectId === link.projectId && !d.base),
    get: async (draftId) => own(await (await ready()).drafts.get(link.projectId, draftId), draftId),
    edit: async (draftId, input) => own(await (await ready()).drafts.edit(link.projectId, draftId, input), draftId),
  };
}
