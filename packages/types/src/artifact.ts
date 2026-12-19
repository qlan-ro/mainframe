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

/** Starts a separate private draft from a published bundle. */
export interface ImportArtifactDraftInput {
  title: string;
  entrypoint: string;
  files: ArtifactDraftFile[];
  /** The artifact's latest version, even when restoring an older one. */
  base: ArtifactDraftBase;
}

/** Records the version a person just published from this draft revision. */
export interface MarkArtifactPublishedInput {
  expectedRevision: number;
  base: ArtifactDraftBase;
}
