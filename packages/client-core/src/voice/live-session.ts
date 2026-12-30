import { NEEDS_YOU, NOT_SENT, type DriverHost, type DriverPhase, type VoiceDriver } from './driver';
import { Hush, type VoicePause } from './hush';
import { LATE_WORDS_MS, LIVE_LIMIT_MS, QUIET_IDLE_MS, QUIET_WORKING_MS } from './limits';
import { connectLive, endUpstream, type LiveLine } from './live-connect';
import { LiveRequests } from './live-requests';
import { contextEvent, muteEvent, sayEvent, type LiveServerEvent } from './live-wire';
import { ProgressNotes, STILL_WORKING } from './progress-notes';
import { voiceSendKey } from './send-key';
import { voicePieces } from './speakable';

/** An earlier delegation took the words of this one, or none could be made out. Both are true of it. */
const NOTHING_NEW = 'No new words came with this request. What was said before it is already with the agent.';

interface Link extends LiveLine {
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
  /** While it is on, replies reach the voice as silent context. */
  readonly hush = new Hush();
  /** Finished paragraphs that arrived without a connection. */
  private backlog: { readonly text: string; readonly sentKey: string }[] = [];
  /** The words of a request the agent's question overtook, until the last of them are transcribed. */
  private cancelLate: (() => void) | null = null;
  private ending: Promise<void> = Promise.resolve();
  private cancelLimit = () => {};
  private cancelQuiet = () => {};
  private lastVoiceAt = 0;
  private readonly progress = new ProgressNotes();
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
    const current = () => attempt === this.attempt;
    const connecting = new AbortController();
    this.connecting = connecting;
    let explained = false;
    try {
      await this.ending;
      const line = await connectLive(this.host.deps, connecting.signal, {
        event: (event) => {
          if (!current()) return;
          this.receive(event);
          explained = this.explain(event) || explained;
        },
        speaking: (active) => current() && this.setSpeaking(active),
        lost: () => current() && this.lose('lost'),
      });
      this.opened(line);
    } catch (error) {
      if (!current()) return;
      this.setStage('lost');
      // What the provider said of it is clearer than the connection's own failure.
      if (!explained) this.host.failed(error);
    }
  }

  paragraphs(texts: readonly string[], sentKey: string): void {
    if (this.stage === 'closed') return;
    for (const text of texts) {
      if (this.link) this.append(text, sentKey);
      else this.backlog.push({ text, sentKey });
    }
    this.touch();
  }

  repeat(texts: readonly string[]): void {
    this.silence();
    this.hush.end();
    for (const text of texts) this.append(text, '');
    this.touch();
  }

  attention(waiting: boolean): void {
    if (waiting) this.collectLate();
    else this.draftLate();
    this.applyMicrophone();
    if (waiting) this.link?.connection.send(sayEvent(NEEDS_YOU, null));
    this.touch();
  }

  notSent(sentKey: string): void {
    this.append(NOT_SENT, sentKey);
  }

  activity(running: boolean): void {
    const { conversation, deps } = this.host;
    const note = this.progress.next(running, conversation.steps, deps.clock.now());
    if (note) this.link?.connection.send(contextEvent(note, null));
    if (running === this.wasRunning) return this.watchQuiet();
    this.wasRunning = running;
    this.touch();
  }

  setMuted(muted: boolean): void {
    if (!muted) this.unpause();
    if (this.muted === muted) return;
    this.muted = muted;
    this.applyMicrophone();
    this.touch();
    this.host.changed();
  }

  interrupt(): void {
    this.hush.cut();
    this.silence();
  }

  pause(reason: VoicePause): void {
    this.hush.pause(reason);
    this.silence();
  }

  unpause(reason?: VoicePause): void {
    this.hush.unpause(reason);
  }

  resumeReading(): void {
    this.hush.end();
  }

  async close(keepAll: boolean): Promise<void> {
    if (this.stage === 'closed') return;
    this.attempt++;
    this.disconnect(keepAll);
    this.stage = 'closed';
    await this.ending;
  }

  private silence(): void {
    this.link?.connection.stopPlayback();
    this.setSpeaking(false);
  }

  private opened(line: LiveLine): void {
    const { clock } = this.host.deps;
    const { connection } = line;
    const delegations = new Map<string, string>();
    const requests = new LiveRequests({
      clock,
      send: (text, delegationId) => this.sendRequest(text, delegationId),
      alreadySent: (delegationId) => connection.send(contextEvent(NOTHING_NEW, delegationId)),
      nothingHeard: (delegationId) =>
        connection.send(sayEvent('No words came through. Please say that again.', delegationId)),
    });
    this.link = { ...line, requests, delegations };
    this.connecting = null;
    this.host.usage.liveStarted(clock.now());
    this.cancelLimit = clock.schedule(() => this.lose('paused'), LIVE_LIMIT_MS);
    this.setStage('open');
    this.applyMicrophone();
    this.touch();
    if (this.host.conversation.waiting) connection.send(sayEvent(NEEDS_YOU, null));
    else if (this.host.conversation.running) connection.send(contextEvent(STILL_WORKING, null));
    for (const { text, sentKey } of this.backlog.splice(0)) this.append(text, sentKey);
  }

  private receive(event: LiveServerEvent): void {
    const requests = this.link?.requests;
    if (!requests) return;
    this.touch();
    if (event.type === 'closed') return this.lose('lost');
    const { waiting } = this.host.conversation;
    if (event.type === 'heard') {
      requests.heard(event.fragment);
      this.host.conversation.forgetAnswer();
      // Said before the microphone went off, transcribed after it.
      if (waiting) this.collectLate();
    }
    if (event.type === 'delegation') {
      if (waiting) requests.ignore(event);
      else requests.delegated(event);
    }
  }

  /** Tells the person what the provider reported, if it is something they should know. */
  private explain(event: LiveServerEvent): boolean {
    const blocked = event.type === 'closed' && event.reason === 'content';
    if (event.type !== 'error' && !blocked) return false;
    this.host.notice(blocked ? 'content-blocked' : 'voice-error');
    return true;
  }

  /** Holds back what was said until the last of it is transcribed, so that it becomes one draft. */
  private collectLate(): void {
    this.link?.requests.hold();
    this.cancelLate ??= this.host.deps.clock.schedule(() => this.draftLate(), LATE_WORDS_MS);
  }

  private draftLate(): void {
    if (!this.cancelLate) return;
    this.cancelLate();
    this.cancelLate = null;
    this.host.keepDraft(this.link?.requests.drain(true) ?? '');
  }

  private sendRequest(text: string, delegationId: string): void {
    if (!this.link) return;
    const key = voiceSendKey(this.link.sessionId, delegationId);
    this.link.delegations.set(key, delegationId);
    this.resumeReading();
    void this.host.conversation.send(text, key);
  }

  private append(text: string, sentKey: string): void {
    if (!this.link) return;
    const delegationId = this.link.delegations.get(sentKey) ?? null;
    const event = this.hush.on ? contextEvent : sayEvent;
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
    this.draftLate();
    this.link = null;
    this.host.usage.liveEnded(this.host.deps.clock.now());
    this.host.keepDraft(link.requests.drain(keepAll));
    this.ending = link.farewell.close(link.connection);
    endUpstream(this.host.deps, link.sessionId);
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
