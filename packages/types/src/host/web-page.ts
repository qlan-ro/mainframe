/** A web page shown in the interface, and the native view behind it on Tauri. */
import type { z } from 'zod';
import type { RegionSchema } from './host-contract.js';
import type { Unsubscribe } from './host-bridge.js';

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Region = z.infer<typeof RegionSchema>;

export interface InspectResult {
  tabId: string;
  selector: string | null;
  rect: Bounds | null;
  viewport: Bounds | null;
}

export interface RegionSelectResult {
  tabId: string;
  /** Selected region in webview-viewport CSS px, or null when cancelled (Escape / zero-size). */
  region: Region | null;
}

export interface PreviewOpts {
  /** Selects the persistent session partition: persist:sandbox-{projectId} (Electron). */
  projectId?: string;
  /** Initial frame; the renderer toggles it via handle.setDevice. */
  device?: 'desktop' | 'mobile';
}

/** A web page shown in the interface, as the code around it sees it. Where and how it is drawn is the page view's business. */
export interface WebPage {
  navigate(url: string): Promise<void>;
  retryIfBlank?(url: string): Promise<void>;
  /** Step through the page's history. A missing entry is a no-op. */
  goHistory?(direction: -1 | 1): Promise<void>;
  /** A PNG data URL of the page, or of `region` in the page's own pixels. Something may be laid over the page once it resolves. */
  capture(region?: Region): Promise<string>;
  /** The size of the page's window, in its own pixels. */
  size(): { w: number; h: number };
  /** Clear the page's runtime caches (Cache API + storage) and reload. */
  clearCache?(): Promise<void>;
  startInspect(): Promise<void>;
  /** Tear down an in-progress inspect picker for a toggle-off. */
  cancelInspect?(): Promise<void>;
  onInspect(cb: (result: InspectResult) => void): Unsubscribe;
  onRegionSelect(cb: (result: RegionSelectResult) => void): Unsubscribe;
  /**
   * Subscribe to navigations that occur inside the page: link clicks, redirects,
   * and SPA route changes. Mirrors the address bar in a real browser.
   */
  onNavigate(cb: (url: string) => void): Unsubscribe;
}

/**
 * The native view behind a page on Tauri, drawn above the DOM and placed by a measured rect.
 * Only the Tauri page view uses it.
 *
 * capture() takes its region in the page's own pixels (top-left = page content origin). The shell
 * applies device-pixel-ratio scaling, so nobody multiplies by DPR.
 */
export interface PreviewHandle extends Omit<WebPage, 'capture' | 'size'> {
  setVisible(visible: boolean): void;
  capture(region?: Region): Promise<Uint8Array>;
  /** Re-read the anchor's getBoundingClientRect() into the native layer. */
  refit(): void;
  /**
   * Point the handle at a new anchor element for bounds reads. The device
   * toggle (and any layout swap) can remount the anchor node; without
   * re-anchoring, refit() keeps reading the mount-time element — detached
   * nodes report a 0×0 rect and fling the native webview to garbage bounds.
   */
  reanchor?(el: HTMLElement): void;
  setDevice(device: 'desktop' | 'mobile'): void;
  destroy(): void;
}
