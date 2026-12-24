/** The daemon's answer to `POST /api/artifacts/preview`. */
export type ArtifactPreview =
  /** Downloaded: `path` is the daemon-relative page to load. */
  | { status: 'ready'; path: string; title: string }
  /** Its content isn't in files (Docs, Dashboard), so only claude.ai can show it. */
  | { status: 'unsupported' };

/** The published Cloud version a private draft continues from. A reference, never an access grant. */
export interface ArtifactDraftBase {
  cloudProjectId: string;
  membershipId: string;
  artifactId: string;
  version: number;
}

export interface ArtifactDraftSummary {
  id: string;
  projectId: string;
  title: string;
  entrypoint: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  /** Captured on this worker, not imported from Cloud. Publishing never changes it. Older workers omit it. */
  locallyCreated?: boolean;
  /** Absent until the draft is imported from, or first published as, a Cloud version. */
  base?: ArtifactDraftBase;
  /** The revision whose files are a published version. Absent when none is known to be. */
  publishedRevision?: number;
  /** Present until a person undoes the agent's change or keeps it. */
  agentChange?: ArtifactDraftAgentChange;
}

/** An agent's write to a draft that a person has not decided on yet. */
export interface ArtifactDraftAgentChange {
  /** The chat whose agent wrote last. */
  chatId: string;
  /** The last revision before the agent wrote. Undo restores its files as a new revision. */
  previousRevision: number;
  changedAt: string;
  /** The person saved an edit after the agent first wrote. Undo drops that edit too. */
  editedSince: boolean;
}

/** A draft's files from before the agent's change, which undo restores. */
export interface ArtifactDraftPrevious {
  revision: number;
  files: ArtifactDraftFile[];
}

export interface ArtifactDraftFile {
  path: string;
  contentBase64: string;
}

export interface ArtifactDraft extends ArtifactDraftSummary {
  files: ArtifactDraftFile[];
}

export interface CreateArtifactDraftInput {
  title: string;
  entrypoint: string;
  /** Project or chat-relative paths including the entrypoint. Defaults to the entrypoint alone. */
  paths?: string[];
  chatId?: string;
}

export interface EditArtifactDraftInput {
  expectedRevision: number;
  /** Only include files to replace. The revision covers the entire bundle. */
  files: ArtifactDraftFile[];
}

/** Renaming keeps the revision, so an open edit can still be saved. */
export interface RenameArtifactDraftInput {
  title: string;
}

/** Undoes or keeps the agent's change in exactly this revision. */
export interface DecideArtifactDraftInput {
  expectedRevision: number;
}

/** Starts a separate private draft from a published bundle. */
export interface ImportArtifactDraftInput {
  title: string;
  entrypoint: string;
  files: ArtifactDraftFile[];
  /** The artifact's latest version, even when restoring an older one. */
  base: ArtifactDraftBase;
  /** The files are the base version's own, not an older version's being restored. */
  sameFiles: boolean;
}

/** Records the version a person just published from this draft. */
export interface MarkArtifactPublishedInput {
  expectedRevision: number;
  /** What was published: an earlier revision than the expected one when an edit landed in between. */
  publishedRevision: number;
  base: ArtifactDraftBase;
}
