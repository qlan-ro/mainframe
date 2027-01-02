import type { ArtifactDraftFile } from './artifact.js';

/**
 * What the person on a worker allows one version of an artifact's interactive page to do.
 * Everything is off until they turn it on. The worker stores the choice for exactly that
 * version, and it never leaves the worker with the artifact.
 */
export interface ArtifactPreviewPermissions {
  /** Load from and connect to HTTPS and WSS addresses. */
  network: boolean;
  /** Keep the page's `localStorage` on this worker. */
  savedData: boolean;
  /** Submit forms to its own scripts, show dialogs and download files. */
  actions: boolean;
}

/** A private draft at one revision, or a published artifact at one version. */
export interface ArtifactPreviewTarget {
  kind: 'draft' | 'published';
  id: string;
  version: number;
}

export interface OpenArtifactPreviewInput {
  /** The HTML file to run. Defaults to the entrypoint. */
  path?: string;
  /** Required for a published version, whose files the worker doesn't have. Not allowed for a draft. */
  bundle?: { entrypoint: string; files: ArtifactDraftFile[] };
}

export interface ArtifactPreviewTicket {
  /** Loads the page once, within 60 seconds. */
  ticket: string;
  /** The `sandbox` attribute the preview's iframe must have. */
  sandbox: string;
  permissions: ArtifactPreviewPermissions;
}

/**
 * Posted by the page to the window that embeds it, after it changes its `localStorage`.
 * Check that the event came from the preview's iframe, then send `data` to the worker.
 */
export interface ArtifactPreviewDataMessage {
  type: 'mainframe-preview-data';
  /** Only changed keys. A null value deletes the key. */
  data: Record<string, string | null>;
}
