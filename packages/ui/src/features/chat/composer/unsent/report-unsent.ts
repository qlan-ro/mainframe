import { mfToast } from '@/lib/toast';
import { getUnsent, type UnsentMessage } from './unsent-store';

export const unsentTitle = (failure: NonNullable<UnsentMessage['failure']>) =>
  failure.delivery === 'unknown' ? 'Your message may not have been sent.' : 'Your message wasn’t sent.';

const reported = new WeakSet<object>();

/** Says a message failed, once per failure, wherever the user is; the row above its field offers what to do. */
export function reportUnsent(id: string | undefined): void {
  const { failure, inTranscript } = getUnsent(id) ?? {};
  if (!failure || inTranscript || reported.has(failure)) return;
  reported.add(failure);
  mfToast.error(unsentTitle(failure), { description: failure.reason });
}
