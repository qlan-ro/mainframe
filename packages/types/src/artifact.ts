/** The daemon's answer to `POST /api/artifacts/preview`. */
export type ArtifactPreview =
  /** Downloaded: `path` is the daemon-relative page to load. */
  | { status: 'ready'; path: string; title: string }
  /** Its content isn't in files (Docs, Dashboard), so only claude.ai can show it. */
  | { status: 'unsupported' };

export interface ArtifactDraftSummary {
  id: string;
  projectId: string;
  title: string;
  entrypoint: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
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
