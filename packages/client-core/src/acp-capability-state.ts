import {
  BINARY_HISTORY_FRAMES_OPT_IN_KEY,
  COMPRESSED_REPLAY_OPT_IN_KEY,
  HEARTBEAT_OPT_IN_KEY,
  LAZY_TOOL_IMAGES_OPT_IN_KEY,
  MAINFRAME_META_NAMESPACE,
  PINNED_PROTOCOL_VERSION,
  REPLAY_RESULT_PREVIEWS_OPT_IN_KEY,
  REVISION_CURSORS_OPT_IN_KEY,
  SessionCapabilitiesMetaSchema,
  TURN_ROWS_OPT_IN_KEY,
  WINDOWED_HISTORY_OPT_IN_KEY,
  type InitializeRequest,
  InitializeResponseSchema,
  MainframeCapabilitiesSchema,
  type InitializeResponse,
  type MainframeCapabilities,
  type SessionCapabilitiesMeta,
} from '@qlan-ro/mainframe-types';

export type CapabilitiesListener = (capabilities: MainframeCapabilities | null) => void;

type JsonObject = Record<string, unknown>;

function objectAt(value: unknown, key: string): JsonObject | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const child = (value as JsonObject)[key];
  return typeof child === 'object' && child !== null && !Array.isArray(child) ? (child as JsonObject) : undefined;
}

/** `capabilities._meta["_mainframe.dev"]`, keeping every valid key beside a malformed one. */
export function parseCapabilities(response: InitializeResponse): MainframeCapabilities | null {
  const raw = objectAt(objectAt(response.capabilities, '_meta'), MAINFRAME_META_NAMESPACE);
  if (raw === undefined) return null;
  const capabilities = { ...raw };
  for (const [key, schema] of Object.entries(MainframeCapabilitiesSchema.shape)) {
    if (!schema.safeParse(capabilities[key]).success) delete capabilities[key];
  }
  return MainframeCapabilitiesSchema.parse(capabilities);
}

/** `capabilities.session._meta["_mainframe.dev"]`: where a non-project `session/new` points. */
export function parseSessionCapabilities(response: InitializeResponse): SessionCapabilitiesMeta | null {
  const session = objectAt(response.capabilities, 'session');
  const raw = objectAt(objectAt(session, '_meta'), MAINFRAME_META_NAMESPACE);
  const parsed = SessionCapabilitiesMetaSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The optional standard session methods the daemon advertised as `capabilities.session.<name>` objects. */
export interface SessionMethods {
  title: boolean;
  delete: boolean;
}

export function parseSessionMethods(response: InitializeResponse): SessionMethods {
  const session = objectAt(response.capabilities, 'session');
  return { title: objectAt(session, 'title') !== undefined, delete: objectAt(session, 'delete') !== undefined };
}

export interface Negotiation {
  response: InitializeResponse;
  capabilities: MainframeCapabilities | null;
  session: SessionCapabilitiesMeta | null;
  methods: SessionMethods;
}

/** Reads an `initialize` reply, refusing a protocol version this client does not speak. */
export function readInitialize(result: unknown): Negotiation {
  const response = InitializeResponseSchema.parse(result);
  if (response.protocolVersion !== PINNED_PROTOCOL_VERSION) {
    throw new Error(`[acp-client] daemon negotiated an unsupported protocol version ${response.protocolVersion}`);
  }
  return {
    response,
    capabilities: parseCapabilities(response),
    session: parseSessionCapabilities(response),
    methods: parseSessionMethods(response),
  };
}

/** A heartbeat is sent only to a client that opted in, at the advertised cadence; anything else arms no watchdog. */
export function negotiatedHeartbeatMs(capabilities: MainframeCapabilities | null): number | null {
  const interval = capabilities?.heartbeatIntervalMs;
  return interval !== undefined && interval > 0 ? interval : null;
}

export class AcpCapabilityState {
  private snapshot: MainframeCapabilities | null = null;
  private sessionSnapshot: SessionCapabilitiesMeta | null = null;
  private methodsSnapshot: SessionMethods = { title: false, delete: false };
  private readonly listeners = new Set<CapabilitiesListener>();
  get current(): MainframeCapabilities | null {
    return this.snapshot;
  }
  get session(): SessionCapabilitiesMeta | null {
    return this.sessionSnapshot;
  }
  get methods(): SessionMethods {
    return this.methodsSnapshot;
  }
  replace({ capabilities, session, methods }: Omit<Negotiation, 'response'>): void {
    this.snapshot = capabilities;
    this.sessionSnapshot = session;
    this.methodsSnapshot = methods;
    this.listeners.forEach((listener) => listener(capabilities));
  }
  subscribe(listener: CapabilitiesListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export interface ClientOptIns {
  /** Large history responses as binary frames, only where the platform can inflate them. */
  binaryHistoryFrames: boolean;
  /** Standard `elicitation/create` forms, only on a client that renders them. */
  forms: boolean;
}

/** Mainframe's opt-ins ride the client capabilities' `_meta`; the daemon reads nowhere else. */
export function initializeRequest(
  info: { name: string; version: string },
  { binaryHistoryFrames, forms }: ClientOptIns,
): InitializeRequest {
  return {
    protocolVersion: PINNED_PROTOCOL_VERSION,
    info,
    capabilities: {
      ...(forms && { elicitation: { form: {} } }),
      _meta: {
        [MAINFRAME_META_NAMESPACE]: {
          [REVISION_CURSORS_OPT_IN_KEY]: true,
          [REPLAY_RESULT_PREVIEWS_OPT_IN_KEY]: true,
          [COMPRESSED_REPLAY_OPT_IN_KEY]: true,
          [WINDOWED_HISTORY_OPT_IN_KEY]: true,
          [LAZY_TOOL_IMAGES_OPT_IN_KEY]: true,
          [HEARTBEAT_OPT_IN_KEY]: true,
          queuedPrompts: true,
          retryMarkers: true,
          compactionProgress: true,
          resync: true,
          transcriptCleared: true,
          // Replays and history as turn rows, each turn's state stamped by the daemon (todo #467).
          [TURN_ROWS_OPT_IN_KEY]: true,
          ...(binaryHistoryFrames && { [BINARY_HISTORY_FRAMES_OPT_IN_KEY]: true }),
        },
      },
    },
  };
}
