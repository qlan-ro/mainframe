import type { EmbedComposerCommand, EmbedEvent } from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { SendFollower } from './unsettled-sends';

type SendCommand = Extract<EmbedComposerCommand, { type: 'send' }>;
type Answer = Omit<Extract<EmbedEvent, { type: 'result' }>, 'version'>;
export type Result = Pick<Answer, 'ok' | 'code'>;

interface Submitted {
  result: Promise<Result>;
  /** Of the chat it went to, which another may cover by the time it is answered. */
  sends: SendFollower | undefined;
}

/** The phone repeats a send only until its answer arrives, so an old answer is never asked for again. */
const ANSWERS_KEPT = 50;

/** Carries each send request out once, and answers every repeat of it. */
export function answeredSends(submit: (command: SendCommand) => Submitted, post: (answer: Answer) => void) {
  const requests = new Map<string, Submitted>();
  const answered = new Set<string>();
  return async (requestId: string, command: SendCommand) => {
    const request = requests.get(requestId) ?? submit(command);
    requests.set(requestId, request);
    const result = await request.result;
    // Read as it is posted: what settles the send later is reported after this.
    post({ type: 'result', requestId, ...result, unsettled: request.sends?.find(command.key) });
    answered.add(requestId);
    const [oldest] = answered;
    if (answered.size <= ANSWERS_KEPT || !oldest) return;
    answered.delete(oldest);
    requests.delete(oldest);
  };
}
