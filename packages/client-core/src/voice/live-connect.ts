import { LiveFarewell } from './live-farewell';
import { parseLiveEvent, type LiveServerEvent } from './live-wire';
import type { LiveConnection, VoiceEngineDeps } from './ports';

export interface LiveLine {
  readonly connection: LiveConnection;
  readonly farewell: LiveFarewell;
  readonly sessionId: string;
}

interface LineEvents {
  event(event: LiveServerEvent): void;
  speaking(active: boolean): void;
  lost(): void;
}

/** The daemon ends it upstream too. It answers "not found" when the session is over already. */
export function endUpstream({ api }: VoiceEngineDeps, sessionId: string): void {
  if (sessionId) void api.endLive(sessionId).catch(() => {});
}

/** Opens one Live connection. The paid session behind it never outlives a rejection or an abort. */
export async function connectLive(deps: VoiceEngineDeps, signal: AbortSignal, events: LineEvents): Promise<LiveLine> {
  const farewell = new LiveFarewell(deps.clock);
  let sessionId = '';
  let failed = false;
  const exchange = async (sdp: string) => {
    const session = await deps.api.startLive({ sdp });
    // `connect` may have rejected while the daemon was still starting the session.
    if (failed || signal.aborted) {
      endUpstream(deps, session.sessionId);
      throw new Error('The voice connection was given up.');
    }
    sessionId = session.sessionId;
    return session.sdp;
  };
  const message = (data: unknown) => {
    const event = parseLiveEvent(data);
    if (event?.type === 'closed') farewell.confirmed();
    if (event) events.event(event);
  };
  const lost = () => {
    farewell.confirmed();
    events.lost();
  };
  let connection: LiveConnection;
  try {
    connection = await deps.media.connect({ exchange, message, speaking: events.speaking, lost, signal });
  } catch (error) {
    failed = true;
    endUpstream(deps, sessionId);
    throw error;
  }
  if (!signal.aborted) return { connection, farewell, sessionId };
  endUpstream(deps, sessionId);
  await farewell.close(connection);
  throw new Error('The voice connection was given up.');
}
