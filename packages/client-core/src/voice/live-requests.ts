import { LATE_WORDS_MS, LATE_WORDS_ROUNDS } from './limits';
import type { LiveServerEvent, TranscriptFragment } from './live-wire';
import type { VoiceClock } from './ports';
import { TranscriptLog } from './transcript-log';

type Delegation = Extract<LiveServerEvent, { type: 'delegation' }>;

interface RequestsHost {
  readonly clock: VoiceClock;
  send(text: string, delegationId: string): void;
  /** No new words came with the request, and earlier ones are with the agent already. */
  alreadySent(delegationId: string): void;
  /** No words arrived at all. */
  nothingHeard(delegationId: string): void;
}

/** Matches each delegation of one Live session with the words spoken before it. */
export class LiveRequests {
  private readonly log = new TranscriptLog();
  private readonly seen = new Set<string>();
  private sent = false;
  private readonly pending = new Map<string, { readonly offsetMs: number; readonly cancel: () => void }>();

  constructor(private readonly host: RequestsHost) {}

  heard(fragment: TranscriptFragment): void {
    this.log.add(fragment);
  }

  delegated(delegation: Delegation): void {
    if (this.seen.has(delegation.id)) return;
    this.seen.add(delegation.id);
    this.wait(delegation, 1);
  }

  /** Marks a delegation as dealt with, because its words were kept as a draft. */
  ignore(delegation: Delegation): void {
    this.seen.add(delegation.id);
  }

  /** Cancels what waits and keeps its words for `drain`. */
  hold(): void {
    this.pending.forEach(({ cancel }) => cancel());
    this.pending.clear();
  }

  /** Cancels what waits and hands back its words, or every unsent word. */
  drain(all: boolean): string {
    const offsets = [...this.pending.values()].map(({ offsetMs }) => offsetMs);
    this.hold();
    if (all) return this.log.takeAll();
    return offsets.length ? this.log.takeUntil(Math.max(...offsets)) : '';
  }

  private wait(delegation: Delegation, round: number): void {
    const cancel = this.host.clock.schedule(() => {
      this.pending.delete(delegation.id);
      const text = this.log.takeUntil(delegation.offsetMs);
      if (text) {
        this.sent = true;
        this.host.send(text, delegation.id);
      } else if (round < LATE_WORDS_ROUNDS) this.wait(delegation, round + 1);
      else if (this.sent) this.host.alreadySent(delegation.id);
      else this.host.nothingHeard(delegation.id);
    }, LATE_WORDS_MS);
    this.pending.set(delegation.id, { offsetMs: delegation.offsetMs, cancel });
  }
}
