import type { ResumeSessionResponse } from '@qlan-ro/mainframe-types';
import type { ResumeDelivery, ResumeDeliveryContext, ResumeObserver, ResumeOutcome } from './resume-delivery-types';

type RecordState = { -readonly [K in keyof ResumeDelivery]: ResumeDelivery[K] } & {
  observer?: ResumeObserver;
  invalid: boolean;
};

export class ResumeDeliveryRegistry {
  private generation = 0;
  private readonly records = new Set<RecordState>();
  private readonly current = new Map<string, RecordState>();

  changeConnection(generation: number): void {
    if (generation === this.generation) return;
    this.generation = generation;
    const old = [...this.records];
    this.records.clear();
    this.current.clear();
    for (const record of old) this.settle(record, 'disconnected');
  }

  open(sessionId: string, generation: number, replayComplete: boolean, observer?: ResumeObserver): ResumeDelivery {
    this.changeConnection(generation);
    for (const record of this.records) {
      if (record.sessionId === sessionId) this.discard(record, 'superseded');
    }
    const record: RecordState = {
      sessionId,
      connectionGeneration: generation,
      replayComplete,
      owner: observer?.owner ?? {},
      replied: false,
      discarded: false,
      recoveryNeeded: false,
      invalid: false,
      observer,
    };
    this.records.add(record);
    return record;
  }

  accept(delivery: ResumeDelivery, response: ResumeSessionResponse): void {
    const record = this.find(delivery);
    if (!record) throw new Error('[acp] resume connection superseded');
    this.select(record);
    if (record.discarded) return;
    try {
      record.observer?.onReply?.(record, response);
    } catch (error) {
      record.recoveryNeeded = true;
      this.discard(record, 'invalid');
      throw error;
    }
  }

  failReply(delivery: ResumeDelivery): void {
    const record = this.find(delivery);
    if (!record || record.replied) return;
    this.select(record);
    record.recoveryNeeded = true;
    record.invalid = true;
    this.discard(record, 'invalid');
  }

  private select(record: RecordState): void {
    const previous = this.current.get(record.sessionId);
    if (previous) {
      previous.recoveryNeeded = true;
      record.recoveryNeeded = true;
      this.remove(previous);
      this.settle(previous, 'superseded');
    }
    record.replied = true;
    this.current.set(record.sessionId, record);
  }

  reject(delivery: ResumeDelivery): void {
    const record = this.find(delivery);
    if (!record || record.replied) return;
    this.remove(record);
    this.settle(record, 'rejected');
  }

  cancelOwner(owner: object): void {
    for (const record of this.records) {
      if (record.owner === owner) this.discard(record, 'cancelled');
    }
  }

  cancelSession(sessionId: string): void {
    for (const record of this.records) {
      if (record.sessionId === sessionId) this.discard(record, 'cancelled');
    }
  }

  context(sessionId: string): ResumeDeliveryContext | undefined {
    const record = this.current.get(sessionId);
    if (record) return { kind: record.discarded ? 'discard' : 'replay', delivery: record };
    const pending = [...this.records].filter((entry) => entry.sessionId === sessionId);
    for (const entry of pending) {
      entry.recoveryNeeded = true;
      entry.invalid = true;
      entry.discarded = true;
    }
    return pending[0] ? { kind: 'discard', delivery: pending[0] } : undefined;
  }

  complete(sessionId: string, aborted: boolean): ResumeDeliveryContext | undefined {
    const record = this.current.get(sessionId);
    if (!record?.replayComplete) return undefined;
    const context = { kind: record.discarded ? 'discard' : 'replay', delivery: record } as const;
    this.remove(record);
    this.settle(record, aborted ? 'aborted' : record.invalid ? 'invalid' : 'complete');
    return context;
  }

  queueComplete(sessionId: string): void {
    const record = this.current.get(sessionId);
    if (!record || record.replayComplete) return;
    this.remove(record);
    this.settle(record, record.invalid ? 'invalid' : 'complete');
  }

  invalidCompletion(params: unknown): void {
    if (!params || typeof params !== 'object' || !('sessionId' in params)) return;
    if (typeof params.sessionId !== 'string') return;
    const record = this.current.get(params.sessionId);
    if (!record?.replayComplete) return;
    record.recoveryNeeded = true;
    this.discard(record, 'invalid');
  }

  /** A replay batch that cannot be decoded: the replay can no longer complete successfully, so its completion settles as invalid and recovers. */
  invalidReplay(sessionId: string): void {
    const record = this.current.get(sessionId);
    if (!record) {
      this.context(sessionId);
      return;
    }
    record.recoveryNeeded = true;
    record.invalid = true;
  }

  private find(delivery: ResumeDelivery): RecordState | undefined {
    const record = delivery as RecordState;
    return record.connectionGeneration === this.generation && this.records.has(record) ? record : undefined;
  }

  private remove(record: RecordState): void {
    this.records.delete(record);
    if (this.current.get(record.sessionId) === record) this.current.delete(record.sessionId);
  }

  private discard(record: RecordState, outcome: ResumeOutcome): void {
    record.discarded = true;
    this.settle(record, outcome);
  }

  private settle(record: RecordState, outcome: ResumeOutcome): void {
    const observer = record.observer;
    record.observer = undefined;
    observer?.onSettled?.(record, outcome);
  }
}
