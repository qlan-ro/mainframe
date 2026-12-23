import { NEEDS_YOU, type DriverHost, type DriverPhase, type VoiceDriver } from './driver';
import { LIVE_LIMIT_MS, PROGRESS_EVERY_MS, QUIET_IDLE_MS, QUIET_WORKING_MS } from './limits';
import { LiveRequests } from './live-requests';
import { closeEvent, contextEvent, muteEvent, parseLiveEvent, sayEvent, type LiveServerEvent } from './live-wire';
import type { LiveConnection } from './ports';
import { voiceSendKey } from './send-key';
import { voicePieces } from './speakable';

interface Link {
  readonly connection: LiveConnection;
  readonly sessionId: string;
  readonly requests: LiveRequests;
  /** The delegation each message of this Live session came from. */
  readonly delegations: Map<string, string>;
}

/** Live mode across its connections: a reconnect or a continue step starts a new Live session here. */
export class LiveSession implements VoiceDriver {
  private link: Link | null = null;
  private stage: 'connecting' | 'lost' | 'paused' | 'open' | 'closed' = 'connecting';
  private attempt = 0;
  private connecting: AbortController | null = null;
  private speaking = false;
  private muted = false;
  /** The person cut the voice off: until they ask for something, replies reach it as silent context. */
  private hushed = false;
  /** Finished paragraphs that arrived without a connection. */
  private backlog: { readonly text: string; readonly sentKey: string }[] = [];
  private cancelLimit = () => {};
  private cancelQuiet = () => {};
  private lastVoiceAt = 0;
  private progressAt = -Infinity;
  private wasRunning = false;

  constructor(private readonly host: DriverHost) {}

  get phase(): DriverPhase {
    if (this.stage !== 'open') return this.stage === 'closed' ? 'paused' : this.stage;
    if (this.speaking) return 'speaking';
    return this.muted ? 'muted' : 'listening';
  }

  get microphoneOn(): boolean {
    return this.stage === 'open' && !this.muted && !this.host.conversation.waiting;
  }

  /** Also the reconnect and the continue step. Nothing already spoken or sent happens again. */
  async start(): Promise<void> {
    if (this.stage === 'closed' || this.link) return;
    const attempt = ++this.attempt;
    this.setStage('connecting');
    let sessionId = '';
    const current = () => attempt === this.attempt;
    const { api, media } = this.host.deps;
    const connecting = new AbortController();
    this.connecting = connecting;
    try {
      const connection = await media.connect({
        exchange: async (sdp) => {
          const session = await api.startLive({ sdp });
          sessionId = session.sessionId;
          return session.sdp;
        },
        message: (data) => current() && this.receive(parseLiveEvent(data)),
        speaking: (active) => current() && this.setSpeaking(active),
        lost: () => current() && this.lose('lost'),
        signal: connecting.signal,
      });
      if (current()) return this.opened(connection, sessionId);
      connection.close();
    } catch (error) {
      if (current()) {
        this.setStage('lost');
        this.host.failed(error);
      }
    }
    this.endUpstream(sessionId);
  }

  paragraphs(texts: readonly string[], sentKey: string): void {
    if (this.stage === 'closed') return;
    for (const text of texts) {
      if (this.link) this.append(text, sentKey);
      else this.backlog.push({ text, sentKey });
    }
    this.touch();
  }

  attention(waiting: boolean): void {
    if (waiting) this.host.keepDraft(this.link?.requests.drain(true) ?? '');
    this.applyMicrophone();
    if (waiting) this.link?.connection.send(sayEvent(NEEDS_YOU, null));
    this.touch();
  }

  activity(running: boolean): void {
    const { conversation, deps } = this.host;
    const now = deps.clock.now();
    if (running && conversation.steps > 0 && this.link && now - this.progressAt >= PROGRESS_EVERY_MS) {
      this.progressAt = now;
      this.link.connection.send(
        contextEvent(`The agent is still working. Steps taken so far: ${conversation.steps}.`, null),
      );
    }
    if (running === this.wasRunning) return this.watchQuiet();
    this.wasRunning = running;
    this.touch();
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.applyMicrophone();
    this.touch();
    this.host.changed();
  }

  interrupt(): void {
    this.hushed = true;
    this.link?.connection.stopPlayback();
    this.setSpeaking(false);
  }

  async close(keepAll: boolean): Promise<void> {
    if (this.stage === 'closed') return;
    this.attempt++;
    this.disconnect(keepAll);
    this.stage = 'closed';
  }

  private opened(connection: LiveConnection, sessionId: string): void {
    const { clock } = this.host.deps;
    const delegations = new Map<string, string>();
    const requests = new LiveRequests({
      clock,
      send: (text, delegationId) => this.sendRequest(text, delegationId),
      nothingHeard: (delegationId) =>
        connection.send(sayEvent('No words came through. Please say that again.', delegationId)),
    });
    this.link = { connection, sessionId, requests, delegations };
    this.connecting = null;
    this.host.usage.liveStarted(clock.now());
    this.cancelLimit = clock.schedule(() => this.lose('paused'), LIVE_LIMIT_MS);
    this.setStage('open');
    this.applyMicrophone();
    this.touch();
    if (this.host.conversation.waiting) connection.send(sayEvent(NEEDS_YOU, null));
    for (const { text, sentKey } of this.backlog.splice(0)) this.append(text, sentKey);
  }

  private receive(event: LiveServerEvent | undefined): void {
    const requests = this.link?.requests;
    if (!event || !requests) return;
    this.touch();
    if (event.type === 'closed') return this.lose(event.expired ? 'paused' : 'lost');
    const { waiting } = this.host.conversation;
    if (event.type === 'heard') {
      requests.heard(event.fragment);
      // Said before the microphone went off, transcribed after it.
      if (waiting) this.host.keepDraft(requests.drain(true));
    }
    if (event.type === 'delegation') {
      if (waiting) requests.ignore(event);
      else requests.delegated(event);
    }
  }

  private sendRequest(text: string, delegationId: string): void {
    if (!this.link) return;
    const key = voiceSendKey(this.link.sessionId, delegationId);
    this.link.delegations.set(key, delegationId);
    this.hushed = false;
    void this.host.conversation.send(text, key);
  }

  private append(text: string, sentKey: string): void {
    if (!this.link) return;
    const delegationId = this.link.delegations.get(sentKey) ?? null;
    const event = this.hushed ? contextEvent : sayEvent;
    for (const piece of voicePieces(text)) this.link.connection.send(event(piece, delegationId));
  }

  private applyMicrophone(): void {
    if (!this.link) return;
    const on = this.microphoneOn;
    this.link.connection.setMicrophone(on);
    this.link.connection.send(muteEvent(!on));
  }

  private setSpeaking(speaking: boolean): void {
    if (this.speaking === speaking) return;
    this.speaking = speaking;
    this.touch();
    this.host.changed();
  }

  private setStage(stage: LiveSession['stage']): void {
    this.stage = stage;
    this.host.changed();
  }

  /** The connection failed, or its time is up. Both wait for the person, who can start again. */
  private lose(stage: 'lost' | 'paused'): void {
    if (this.stage === 'closed') return;
    this.attempt++;
    this.disconnect(true);
    this.setStage(stage);
  }

  private disconnect(keepAll: boolean): void {
    this.cancelLimit();
    this.cancelQuiet();
    this.connecting?.abort();
    this.connecting = null;
    this.speaking = false;
    const link = this.link;
    if (!link) return;
    this.link = null;
    this.host.usage.liveEnded(this.host.deps.clock.now());
    this.host.keepDraft(link.requests.drain(keepAll));
    link.connection.send(closeEvent());
    link.connection.close();
    this.endUpstream(link.sessionId);
  }

  /** The daemon ends it upstream too. It answers "not found" when the session is over already. */
  private endUpstream(sessionId: string): void {
    if (sessionId) void this.host.deps.api.endLive(sessionId).catch(() => {});
  }

  private touch(): void {
    this.lastVoiceAt = this.host.deps.clock.now();
    this.watchQuiet();
  }

  /** The agent's steps are not talk: they lengthen the wait but do not restart it. */
  private watchQuiet(): void {
    this.cancelQuiet();
    if (!this.link) return;
    const { running, waiting } = this.host.conversation;
    const limit = running || waiting ? QUIET_WORKING_MS : QUIET_IDLE_MS;
    const { clock } = this.host.deps;
    this.cancelQuiet = clock.schedule(
      () => {
        if (this.speaking) this.touch();
        else this.host.end('quiet');
      },
      Math.max(0, this.lastVoiceAt + limit - clock.now()),
    );
  }
}
