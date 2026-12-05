import type { InitializeRequest, InitializeResponse, MainframeCapabilities } from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE, MainframeCapabilitiesSchema } from '@qlan-ro/mainframe-types';

export function parseCapabilities(response: InitializeResponse): MainframeCapabilities | null {
  const raw = response._meta?.[MAINFRAME_META_NAMESPACE];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const fields = raw as Record<string, unknown>;
  const capabilities: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(MainframeCapabilitiesSchema.shape)) {
    const parsed = schema.safeParse(fields[key]);
    if (parsed.success && parsed.data !== undefined) capabilities[key] = parsed.data;
  }
  return capabilities;
}

/**
 * The facade opt-ins sent in `initialize` `_meta`. A daemon only changes the
 * wire for an opt-in it also advertises back, so each is harmless to an
 * older daemon; the client still gates its behavior on the advertisement.
 */
export function initializeRequestMeta(): NonNullable<InitializeRequest['_meta']> {
  return {
    [MAINFRAME_META_NAMESPACE]: {
      revisionCursors: true,
      compressedReplay: true,
      replayResultPreviews: true,
      windowedHistory: true,
      lazyToolImages: true,
    },
  };
}

/** Revision resume cursors travel only with explicit replay completion (the cursor commits on a completed replay). */
export function revisionCursorsActive(capabilities: MainframeCapabilities | null | undefined): boolean {
  return capabilities?.revisionCursors === true && capabilities.replayComplete === true;
}

/** Windowing builds on revision cursors, explicit replay completion and creation markers: without any of them the daemon sends the whole transcript. */
export function windowedHistoryActive(capabilities: MainframeCapabilities | null | undefined): boolean {
  return (
    capabilities?.windowedHistory === true &&
    capabilities.revisionCursors === true &&
    capabilities.replayComplete === true &&
    capabilities.itemCreationMarkers === true
  );
}

/**
 * Tool-result images arrive as references only on a connection whose daemon
 * advertised `lazyToolImages` in answer to the opt-in; otherwise a reference is
 * never fetched and inline pixels are all there is.
 */
export function lazyToolImagesActive(capabilities: MainframeCapabilities | null | undefined): boolean {
  return capabilities?.lazyToolImages === true;
}
