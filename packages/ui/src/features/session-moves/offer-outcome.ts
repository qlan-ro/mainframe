/** How an offer ended that Cloud's list no longer shows, because this person lost the project or it was deleted. */
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';
import { handoffsApi, isOpenOffer } from './offers';

/** `gone` with its project. Undefined says nothing: Cloud can't be asked, or another account's offer is meant. */
export type Outcome = CloudHandoffOffer | 'gone' | undefined;

const settled = new WeakMap<Account, Map<string, Outcome>>();

function answersFor(account: Account) {
  const answers = settled.get(account) ?? new Map<string, Outcome>();
  settled.set(account, answers);
  return answers;
}

async function ask(account: Account, projectId: string, offerId: string): Promise<{ final: boolean; is: Outcome }> {
  try {
    const offer = await handoffsApi(account, projectId).outcome(offerId);
    return { final: !isOpenOffer(offer), is: offer };
  } catch (error) {
    if (!(error instanceof CloudError)) return { final: false, is: undefined };
    const gone = error.code === 'project_deleted';
    return { final: gone || error.status === 404, is: gone ? 'gone' : undefined };
  }
}

/** Asks Cloud once per offer: an ended offer never changes, and neither does whose it is. */
export async function outcomeOf(account: Account, offer: { projectId: string; offerId: string }): Promise<Outcome> {
  const answers = answersFor(account);
  if (answers.has(offer.offerId)) return answers.get(offer.offerId);
  const { final, is } = await ask(account, offer.projectId, offer.offerId);
  if (final) answers.set(offer.offerId, is);
  return is;
}
