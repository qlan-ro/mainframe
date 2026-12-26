import { useEffect, useState } from 'react';
import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { PersonReview } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { acceptedOffers, busyUntil, holdUpProblem } from './accepted-offers';
import type { CheckRequest } from './hand-off-request';
import { leaving, readTogether } from './move-flow';
import { activeHandoffs } from './person-transfer';
import { describeProblem, type Problem } from './review-rules';
import { requireWorker, sourceMoves } from './status';

const CHANGED: Problem = {
  title: 'The chat changed while you looked',
  detail: 'This is how it is now. Look again, then confirm.',
};

export interface Checked {
  rows: PrivateForkRow[];
  review: PersonReview;
}

async function readChat(chatId: string): Promise<Checked> {
  const { chat, reviewed } = await readTogether(
    () => sourceMoves().conversation(chatId),
    () => activeHandoffs().source.review(chatId),
  );
  return { rows: chat.rows, review: reviewed };
}

const checkOf = ({ advert, updatedAt, git }: PersonReview) => ({
  advert,
  updatedAt,
  fingerprint: git.manifest.fingerprint,
  ...leaving(git.leftOut?.items),
});

/** The accepted chat as it is now, and its sender's word that it may go like that. */
export function useCheck({ chatId, sent }: CheckRequest, close: () => void) {
  const { id: offerId } = sent.offer;
  const [checked, setChecked] = useState<Checked>();
  const [error, setError] = useState<Problem>();
  const [busy, setBusy] = useState(true);
  const [workerId] = useState(() => getActiveDaemon().id);

  async function attempt(work: () => Promise<Problem | void>) {
    setBusy(true);
    setError(undefined);
    try {
      requireWorker(workerId);
      setError((await work()) ?? undefined);
    } catch (e) {
      setError(describeProblem(e));
    } finally {
      setBusy(false);
    }
  }

  const read = async () => setChecked(await readChat(chatId));
  const look = () => attempt(() => read());

  const confirm = ({ review }: Checked) =>
    attempt(async () => {
      const prepared = await activeHandoffs().source.prepare(chatId, offerId, checkOf(review));
      acceptedOffers.set(offerId, { chatId, workerId, prepared });
      if (prepared.state === 'blocked') {
        if (prepared.by === 'busy')
          return { title: 'The chat is busy again', detail: `Try again ${busyUntil(prepared)}.` };
        if (prepared.by !== 'review') return holdUpProblem(prepared);
        await read();
        return CHANGED;
      }
      close();
    });

  useEffect(() => {
    read()
      .catch((e: unknown) => setError(describeProblem(e)))
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opened dialog
  }, []);
  // Files that changed only need another look, so the button keeps its name.
  return { checked, error, failed: !!error && error !== CHANGED, busy, look, confirm };
}
