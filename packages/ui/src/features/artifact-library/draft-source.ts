/**
 * Where a private draft lives. The worker that made it serves it, and every
 * read and save goes there. A linked worker is checked again before each
 * request: the binding, its pairing and its live project.
 */
import { workerInSentence } from '@/lib/daemon/local-target';
import {
  type ArtifactDraft,
  type ArtifactDraftPrevious,
  type ArtifactDraftSummary,
  type DecideArtifactDraftInput,
  type EditArtifactDraftInput,
  type MarkArtifactPublishedInput,
  deleteArtifactDraft,
  editArtifactDraft,
  getArtifactDraft,
  getPreviousArtifactDraft,
  keepAgentChange,
  listArtifactDrafts,
  markArtifactPublished,
  undoAgentChange,
} from '@/lib/api/artifacts';
import { type ArtifactPreviewsApi, artifactPreviews } from '@/lib/api/artifact-previews';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { WorkerUnavailable, workerApi } from '@/features/projects/placement/worker-client';
import type { DraftLink } from './draft-links';
import { currentDraftLinks } from './linked-workers';

export interface DraftSource {
  workerId: string;
  /** The project's id on that worker. */
  projectId: string;
  /** False once a request would reach a different worker than the one opened. */
  reachesWorker(): boolean;
  list(): Promise<ArtifactDraftSummary[]>;
  get(draftId: string): Promise<ArtifactDraft>;
  edit(draftId: string, input: EditArtifactDraftInput): Promise<ArtifactDraft>;
  markPublished(draftId: string, input: MarkArtifactPublishedInput): Promise<ArtifactDraft>;
  /** Deletes the draft. A version published from it stays. */
  remove(draftId: string): Promise<void>;
  /** The files an agent's undecided change replaced. */
  previous(draftId: string): Promise<ArtifactDraftPrevious>;
  undo(draftId: string, input: DecideArtifactDraftInput): Promise<ArtifactDraft>;
  keep(draftId: string, input: DecideArtifactDraftInput): Promise<ArtifactDraft>;
  /** The title of a chat on that worker. */
  chatTitle(chatId: string): Promise<string | undefined>;
  /** Runs a page there. Absent on a project worker, whose gateway keeps running pages closed. */
  previews?: ArtifactPreviewsApi;
}

/** The worker a question about a draft belongs to. A linked draft names its own. */
export const questionWorker = ({ workerId, reachesWorker }: DraftSource): string | null =>
  reachesWorker() && workerId !== getActiveDaemon().id ? null : workerId;

const chatTitle = (workerId: string) => async (chatId: string) =>
  (await (await workerApi(workerId)).chat(chatId)).title;

/** Drafts on the worker the app is connected to. */
export function activeDraftSource(workerId: string, projectId: string): DraftSource {
  return {
    workerId,
    projectId,
    reachesWorker: () => getActiveDaemon().id === workerId,
    list: () => listArtifactDrafts(projectId),
    get: (draftId) => getArtifactDraft(projectId, draftId),
    edit: (draftId, input) => editArtifactDraft(projectId, draftId, input),
    markPublished: (draftId, input) => markArtifactPublished(projectId, draftId, input),
    remove: (draftId) => deleteArtifactDraft(projectId, draftId),
    previous: (draftId) => getPreviousArtifactDraft(projectId, draftId),
    undo: (draftId, input) => undoAgentChange(projectId, draftId, input),
    keep: (draftId, input) => keepAgentChange(projectId, draftId, input),
    chatTitle: chatTitle(workerId),
    previews: isWorkspace(workerId) ? undefined : artifactPreviews(projectId),
  };
}

/** The worker no longer confirms this project; nothing was read or saved. */
export class DraftLinkGone extends Error {
  override name = 'DraftLinkGone';
}

/** The draft can't be reached at all, as opposed to one request failing. */
export const isUnreachable = (e: unknown) => e instanceof WorkerUnavailable || e instanceof DraftLinkGone;

export function linkedDraftSource(activeId: string, projectId: string, link: DraftLink): DraftSource {
  async function ready() {
    const linked = currentDraftLinks(activeId, projectId);
    if (!linked.some((l) => l.workerId === link.workerId && l.projectId === link.projectId))
      throw new DraftLinkGone('This project is no longer linked to that worker. Confirm it again from Run on.');
    const api = await workerApi(link.workerId);
    const projects = await api.projects();
    if (!projects.some((p) => p.id === link.projectId && p.available !== false))
      throw new DraftLinkGone(`The linked project is no longer on ${workerInSentence(api.label)}.`);
    return api.drafts;
  }
  function own(draft: ArtifactDraft, draftId: string) {
    if (draft.projectId !== link.projectId || draft.id !== draftId)
      throw new DraftLinkGone('The worker returned a different draft. Nothing was opened.');
    return draft;
  }
  const previews = async () => (await ready()).previews(link.projectId);
  return {
    ...link,
    reachesWorker: () => true,
    list: async () => (await (await ready()).list(link.projectId)).filter((d) => d.projectId === link.projectId),
    get: async (draftId) => own(await (await ready()).get(link.projectId, draftId), draftId),
    edit: async (draftId, input) => own(await (await ready()).edit(link.projectId, draftId, input), draftId),
    markPublished: async (draftId, input) =>
      own(await (await ready()).markPublished(link.projectId, draftId, input), draftId),
    remove: async (draftId) => (await ready()).remove(link.projectId, draftId),
    previous: async (draftId) => (await ready()).previous(link.projectId, draftId),
    undo: async (draftId, input) => own(await (await ready()).undo(link.projectId, draftId, input), draftId),
    keep: async (draftId, input) => own(await (await ready()).keep(link.projectId, draftId, input), draftId),
    chatTitle: chatTitle(link.workerId),
    previews: {
      getPreviewPermissions: async (target) => (await previews()).getPreviewPermissions(target),
      setPreviewPermissions: async (target, allow) => (await previews()).setPreviewPermissions(target, allow),
      savePreviewData: async (target, data) => (await previews()).savePreviewData(target, data),
      openPreview: async (target, input) => (await previews()).openPreview(target, input),
    },
  };
}
