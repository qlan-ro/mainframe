/**
 * Typed wrappers over the isolated renderer for `html_render` previews
 * (`src-tauri/src/html_preview`, todo #437). The renderer is a native child
 * webview with no IPC, so these commands are the only way in or out: the app
 * opens, places and closes it, and reads the isolation probe's record.
 */
import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '@/lib/host/detect';

/** Window-logical pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The page's full frame, and the part of the window it may show through. */
export interface Placement {
  frame: Rect;
  clip: Rect;
}

/** What the host's own handlers saw while the probe ran. */
export interface HostObservations {
  navigationsAllowed: number;
  navigationsBlocked: number;
  newWindowsBlocked: number;
  extraRequests: number;
}

export interface ProbeFacts {
  /** The probe page's record of its checks; `null` if it never wrote one. */
  report: Record<string, unknown> | null;
  /** The probe's document was still there after it tried to navigate away. */
  stayed: boolean;
  host: HostObservations;
}

let supported: Promise<boolean> | undefined;

/** Whether this app has the isolated renderer: the desktop app on macOS. Web and mobile clients never do. */
export function htmlPreviewSupported(): Promise<boolean> {
  if (!isTauriRuntime()) return Promise.resolve(false);
  if (!supported) supported = invoke<boolean>('html_preview_supported').catch(() => false);
  return supported;
}

export function htmlPreviewOpen(id: string, document: string, placement: Placement | null): Promise<void> {
  return invoke('html_preview_open', { id, document, placement });
}

/** `null` hides the renderer. */
export function htmlPreviewPlace(id: string, placement: Placement | null): Promise<void> {
  return invoke('html_preview_place', { id, placement });
}

export function htmlPreviewClose(id: string): Promise<void> {
  return invoke('html_preview_close', { id });
}

export function htmlPreviewProbe(document: string): Promise<ProbeFacts> {
  return invoke<ProbeFacts>('html_preview_probe', { document });
}
