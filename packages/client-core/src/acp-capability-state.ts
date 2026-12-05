import {
  MAINFRAME_META_NAMESPACE,
  PINNED_PROTOCOL_VERSION,
  TURN_ROWS_OPT_IN_KEY,
  type InitializeRequest,
  MainframeCapabilitiesSchema,
  type InitializeResponse,
  type MainframeCapabilities,
} from '@qlan-ro/mainframe-types';

export type CapabilitiesListener = (capabilities: MainframeCapabilities | null) => void;
export function parseCapabilities(response: InitializeResponse): MainframeCapabilities | null {
  const raw = response._meta?.[MAINFRAME_META_NAMESPACE];
  if (raw === undefined) return null;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const capabilities = { ...raw } as Record<string, unknown>;
  for (const [key, schema] of Object.entries(MainframeCapabilitiesSchema.shape)) {
    if (!schema.safeParse(capabilities[key]).success) delete capabilities[key];
  }
  return MainframeCapabilitiesSchema.parse(capabilities);
}
export class AcpCapabilityState {
  private snapshot: MainframeCapabilities | null = null;
  private readonly listeners = new Set<CapabilitiesListener>();
  get current(): MainframeCapabilities | null {
    return this.snapshot;
  }
  replace(capabilities: MainframeCapabilities | null): void {
    this.snapshot = capabilities;
    this.listeners.forEach((listener) => listener(capabilities));
  }
  subscribe(listener: CapabilitiesListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export function initializeRequest(
  info: { name: string; version: string },
  binaryHistoryFrames: boolean,
): InitializeRequest {
  return {
    protocolVersion: PINNED_PROTOCOL_VERSION,
    info,
    // The daemon echoes supported extensions before the client relies on them.
    _meta: {
      [MAINFRAME_META_NAMESPACE]: {
        revisionCursors: true,
        replayResultPreviews: true,
        compressedReplay: true,
        windowedHistory: true,
        lazyToolImages: true,
        // Replays and history as turn rows, each turn's state stamped by the daemon (todo #467).
        [TURN_ROWS_OPT_IN_KEY]: true,
        // Large history responses as binary frames, only where the platform can inflate them.
        ...(binaryHistoryFrames && { binaryHistoryFrames: true }),
      },
    },
  };
}
