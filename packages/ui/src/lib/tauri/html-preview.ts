/**
 * Typed wrappers over the isolated renderer for `html_render` previews
 * (`src-tauri/src/html_preview`, todo #437). The renderer is a native child
 * webview with no IPC, so these commands are the only way in or out: the app
 * runs the host's isolation probe, then opens, places and closes renderers. The host
 * judges the probe and refuses to open a page until one has passed.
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

/**
 * Runs the host's isolation probe, aimed at `target` (the daemon's health check). The host builds the probe
 * document itself and accepts only a plain health-check URL here. Resolves to its verdict, `{ verified, failures }`,
 * unchecked (`isolation-probe.ts` checks it).
 */
export function htmlPreviewProbe(target: string): Promise<unknown> {
  return invoke<unknown>('html_preview_probe', { target });
}
