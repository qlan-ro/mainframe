import { daemonClient } from './daemon-client';
import { supportsTranscriptReady } from './daemon-support';
import { attachChatSession, isAcpLinkUp } from './acp/sessions';
import { transcriptReplayClients } from './acp/replay-clients';

/**
 * Upper bound on holding the attach for `resume?waitFor=transcript`. The daemon answers as soon as
 * history is restored (a disk read, or a validated persisted tail), so this only matters when that
 * request stalls on a poor mobile link; the attach then goes ahead on its own, as it does when the
 * request fails.
 */
export const TRANSCRIPT_WAIT_MS = 10_000;

/**
 * How long a connection-class failure stays quiet. The shared ACP client redials on its own and the
 * chat's replay re-runs when it is back, so most of these heal inside a second or two; the error is
 * shown only if nothing has loaded by then.
 */
export const TRANSIENT_GRACE_MS = 8000;

const TRANSIENT_MESSAGE =
  /replay (cancelled|superseded|disconnected)|connection (attempt )?superseded|failed to open|closed before opening|not connected/i;

/**
 * The text of a failure of any shape: an `Error`, a JSON-RPC error object (`{code, message, data}`
 * as the daemon replies), a bare string, or something unknown. Empty when there is nothing readable,
 * and never the `[object Object]` that `String()` gives an object.
 */
export function failureText(err: unknown): string {
  if (typeof err === 'string') return err.trim();
  if (err instanceof Error) return err.message.trim();
  if (err !== null && typeof err === 'object') {
    const fields = err as { message?: unknown; error?: unknown };
    if (typeof fields.message === 'string') return fields.message.trim();
    if (fields.error !== undefined && fields.error !== err) return failureText(fields.error);
  }
  return '';
}

function failureCode(err: unknown): number | null {
  const code = err !== null && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'number' ? code : null;
}

/** A failure that a reconnect or a re-run replay is already on its way to repairing. */
export function isTransientLoadFailure(err: unknown, linkUp: boolean): boolean {
  if (!linkUp) return true;
  return TRANSIENT_MESSAGE.test(failureText(err));
}

/** The reason line under "Couldn't load this chat". */
export function describeLoadError(err: unknown, linkUp: boolean): string {
  const raw = failureText(err).replace(/^\[acp\]\s*/i, '');
  if (isTransientLoadFailure(err, linkUp)) return 'The connection to the server was lost.';
  if (/replay (aborted|invalid)/i.test(raw)) return 'The server stopped sending this chat before it finished.';
  if (/replay rejected/i.test(raw)) return 'The server refused to open this chat.';
  if (!raw) {
    const code = failureCode(err);
    return code === null ? 'Something went wrong while opening it.' : `The server could not open it (error ${code}).`;
  }
  return raw.length > 160 ? `${raw.slice(0, 157)}...` : raw;
}

export interface ChatLoadHost {
  /** Publishes (or, with null, clears) the load error the chat screen shows. */
  setError(error: string | null): void;
  /** The transcript already shows something (cached or replayed), so a failed refresh needs no error state. */
  hasContent(): boolean;
}

function withDeadline(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    work.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Opens one chat on the mobile client and reports whether it loaded.
 *
 * Open sequence, as on the desktop: when the daemon honors transcript readiness, request
 * `POST /resume?waitFor=transcript&initialWindow=true` and attach the ACP session once it answers, so
 * the replay is served from the restored history (or the validated persisted tail) instead of racing
 * the restore. A daemon that does not (version unknown or older) would hold that same request for the
 * whole CLI restart, so there the open keeps its earlier shape: warm in the background, attach now.
 *
 * Errors: an attach or replay failure is reported through `host.setError` so the screen can offer
 * Retry. Connection-class failures wait out `TRANSIENT_GRACE_MS` first, and a later successful attach
 * (reconnect, retry) clears whatever was reported.
 */
export class ChatLoad {
  private attempt = 0;
  private disposed = false;
  private grace: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly chatId: string,
    private readonly adapterId: string,
    private readonly host: ChatLoadHost,
  ) {}

  /** First open: warm the session, then attach. */
  open(): Promise<void> {
    return this.run(true);
  }

  /** The connection came back: re-attach only; the daemon's side-band resubscribe already warmed it. */
  reattach(): Promise<void> {
    return this.run(false);
  }

  /** The Retry button: start over from a clean state, warm-up included. */
  retry(): Promise<void> {
    this.host.setError(null);
    return this.run(true);
  }

  dispose(): void {
    this.disposed = true;
    this.clearGrace();
  }

  private live(attempt: number): boolean {
    return !this.disposed && attempt === this.attempt;
  }

  private clearGrace(): void {
    if (this.grace !== null) clearTimeout(this.grace);
    this.grace = null;
  }

  private async run(warm: boolean): Promise<void> {
    const attempt = ++this.attempt;
    this.clearGrace();
    try {
      if (warm && !transcriptReplayClients.has(this.chatId)) await this.warm(attempt);
      if (!this.live(attempt)) return;
      await attachChatSession(this.chatId, this.adapterId);
      if (this.live(attempt)) this.host.setError(null);
    } catch (err) {
      if (this.live(attempt)) this.failed(attempt, err);
    }
  }

  private async warm(attempt: number): Promise<void> {
    const ready = await supportsTranscriptReady().catch(() => false);
    if (!this.live(attempt)) return;
    if (!ready) {
      daemonClient.resumeChat(this.chatId);
      return;
    }
    try {
      await withDeadline(daemonClient.resumeChatForViewing(this.chatId), TRANSCRIPT_WAIT_MS);
    } catch (err) {
      // The attach below still reads the transcript through the ACP session.
      console.warn('[chat-load] transcript readiness failed — attaching anyway', err);
    }
  }

  private failed(attempt: number, err: unknown): void {
    console.warn('[chat-load] attach failed', err);
    if (this.host.hasContent()) return;
    const linkUp = isAcpLinkUp(this.adapterId);
    const reason = describeLoadError(err, linkUp);
    if (!isTransientLoadFailure(err, linkUp)) {
      this.host.setError(reason);
      return;
    }
    this.grace = setTimeout(() => {
      this.grace = null;
      if (this.live(attempt) && !this.host.hasContent()) this.host.setError(reason);
    }, TRANSIENT_GRACE_MS);
  }
}
