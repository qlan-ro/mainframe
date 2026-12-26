import { mfToast } from '@/lib/toast';
import type { OutboxRecord } from './record';

export const unsentTitle = ({ state }: Pick<OutboxRecord, 'state'>) =>
  state === 'uncertain' ? 'Your message may not have been sent.' : 'Your message wasn’t sent.';

/** Says a message failed, wherever the user is; its row offers what to do. */
export function reportUnsent(record: OutboxRecord): void {
  if (!record.bubble) mfToast.error(unsentTitle(record), { description: record.reason });
}
