/** Keeps the project's hand-offs current while signed in, and says when one arrives or is answered. */
import { useEffect } from 'react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { openTakeOver } from './hand-off-request';
import { clearOffers, memberName, refreshOffers, useOffersStore, type ProjectOffers } from './offers';

const POLL_MS = 15_000;

function announce(project: Pick<CloudProject, 'membershipId'>, before: ProjectOffers, after: ProjectOffers) {
  const known = new Map(before.offers.map((offer) => [offer.id, offer.status]));
  for (const offer of after.offers) {
    const was = known.get(offer.id);
    if (was === offer.status) continue;
    if (offer.recipientId === project.membershipId && offer.status === 'pending')
      mfToast.info(`${memberName(after.members, offer.ownerId)} wants to hand you “${offer.title}”`, {
        action: { label: 'Review', onClick: () => openTakeOver(offer) },
      });
    if (offer.ownerId !== project.membershipId || !was) continue;
    const to = memberName(after.members, offer.recipientId);
    if (offer.status === 'declined') mfToast.info(`${to} declined “${offer.title}”. It’s still yours.`);
    if (offer.status === 'completed') mfToast.info(`${to} took over “${offer.title}”`);
  }
}

async function sync(account: Account, project: Pick<CloudProject, 'id' | 'membershipId'>) {
  const state = useOffersStore.getState();
  const before = state.account === account ? state.projects[project.id] : undefined;
  const after = await refreshOffers(account, project.id).catch(() => undefined);
  if (before && after) announce(project, before, after);
}

export function OfferSync() {
  const work = useSharedWork();
  const account = work?.account;
  const projects = work?.snapshot?.projects ?? [];
  const scope = JSON.stringify(projects.map(({ id, membershipId }) => ({ id, membershipId })));
  useEffect(() => {
    if (!account) return clearOffers();
    const watched = JSON.parse(scope) as Pick<CloudProject, 'id' | 'membershipId'>[];
    const refresh = () => {
      if (!document.hidden) for (const project of watched) void sync(account, project);
    };
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [account, scope]);
  return null;
}
