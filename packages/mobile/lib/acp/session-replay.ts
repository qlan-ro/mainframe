import type { HistoryWindow } from '@qlan-ro/mainframe-types';
import type { ReplayCursor } from './facade-client';
import type { ResumeDelivery, ResumeOutcome } from './resume-delivery-types';
import { SessionAttachment } from './session-attachment';
import { SessionTranscript } from './session-transcript';

export class SessionReplay {
  constructor(
    private readonly chatId: string,
    private readonly attachment: SessionAttachment,
    private readonly transcript: SessionTranscript,
    private readonly cancelRefresh: () => void,
    private readonly settled: (outcome: ResumeOutcome, needsRecovery: boolean, automatic: boolean) => void,
  ) {}

  request(cursor: ReplayCursor, automatic = false): { reply: Promise<void>; completion: Promise<void> } {
    const snapshot = this.attachment.capture();
    const token = this.attachment.begin();
    let done = false;
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const completion = new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    void completion.catch(() => {});
    const finish = (delivery: ResumeDelivery, outcome: ResumeOutcome) => {
      if (done) return;
      done = true;
      this.attachment.end(token);
      if (!this.attachment.current(snapshot)) {
        this.transcript.discard(delivery);
        reject(new Error('replay cancelled'));
        return;
      }
      this.cancelRefresh();
      this.transcript.finish(delivery, outcome);
      if (outcome === 'complete') resolve();
      else reject(new Error(`replay ${outcome}`));
      this.settled(outcome, delivery.recoveryNeeded || outcome === 'aborted' || outcome === 'invalid', automatic);
    };
    const window = this.transcript.windowFor(cursor);
    const windowArgs: [HistoryWindow?] = window ? [window] : [];
    const reply = this.attachment
      .requireClient()
      .resume(
        this.chatId,
        '',
        cursor,
        {
          owner: snapshot.owner,
          onReply: (delivery, response) => {
            if (!this.attachment.current(snapshot)) return;
            this.cancelRefresh();
            this.transcript.begin(delivery, cursor, response);
          },
          onSettled: finish,
        },
        ...windowArgs,
      )
      .then(() => {})
      .catch((error: unknown) => {
        if (!done) {
          done = true;
          this.attachment.end(token);
          reject(error);
        }
        throw error;
      });
    return { reply, completion };
  }
}
