/** Keeps the project's hand-offs current and moving while signed in, and says when one arrives or is answered. */
import { useEffect } from 'react';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { isDue, onPollChange, projectRevision, type Seen } from '../cloud/project-poll';
import { useSharedWork } from '../cloud/workspace';
import { needsYouOnScreen } from '../needs-you/on-screen';
import { acceptedOffers } from './accepted-offers';
import { openTakeOver } from './hand-off-request';
import {
  clearOffers,
  memberName,
  refreshOffers,
  useOffersStore,
  type ProjectOffers,
  type WatchedProject,
} from './offers';
import { settleLeft } from './offer-outcome';
import { openSent } from './outgoing-offers';
import { refusedDevices } from './refused-devices';
import { useHandOffRounds } from './use-hand-off-rounds';

function announce(project: WatchedProject, before: ProjectOffers, after: ProjectOffers) {
  const known = new Map(before.offers.map((offer) => [offer.id, offer.status]));
  for (const offer of after.offers) {
    const was = known.get(offer.id);
    if (was === offer.status) continue;
    if (offer.recipientId === project.membershipId && offer.status === 'pending' && !needsYouOnScreen())
      mfToast.info(`${memberName(after.members, offer.ownerId)} wants to hand you “${offer.title}”`, {
        action: { label: 'Review', onClick: () => openTakeOver(offer) },
      });
    if (offer.recipientId === project.membershipId && was && offer.status === 'withdrawn')
      mfToast.info(`${memberName(after.members, offer.ownerId)} withdrew the offer of “${offer.title}”`);
    if (offer.ownerId !== project.membershipId || !was) continue;
    const to = memberName(after.members, offer.recipientId);
    if (offer.status === 'declined') mfToast.info(`${to} declined “${offer.title}”. It’s still yours.`);
    if (offer.status === 'completed') mfToast.info(`${to} took over “${offer.title}”`);
  }
}

const ROUND_MS = 15_000;
/** Per account: another person's hand-offs in the same project are not these. */
const seen = new WeakMap<Account, Map<string, Seen>>();
const reading = new Set<string>();

/** A sent offer is asked about every round: the workspace, and with it the revisions, rests in a hidden window. */
const due = (account: Account, project: WatchedProject) =>
  openSent([project]).length > 0 ||
  isDue(project.id, seen.get(account)?.get(project.id), { everyMs: ROUND_MS, awayMs: 0 });

async function sync(account: Account, project: WatchedProject) {
  if (reading.has(project.id)) return;
  const begun = { revision: projectRevision(project.id), at: Date.now() };
  reading.add(project.id);
  const state = useOffersStore.getState();
  const before = state.account === account ? state.projects[project.id] : undefined;
  const after = await refreshOffers(account, project.id).catch(() => undefined);
  reading.delete(project.id);
  if (account.signal.aborted) return;
  const mine = seen.get(account) ?? new Map<string, Seen>();
  seen.set(account, mine.set(project.id, after ? begun : { at: begun.at }));
  if (before && after) announce(project, before, after);
}

const syncAll = (account: Account, projects: readonly WatchedProject[]) =>
  Promise.all([
    settleLeft(account, projects),
    ...projects.filter((project) => due(account, project)).map((project) => sync(account, project)),
  ]);

export function OfferSync() {
  const work = useSharedWork();
  const account = work?.account;
  const projects = work?.snapshot?.projects ?? [];
  const scope = JSON.stringify(projects.map(({ id, membershipId }) => ({ id, membershipId })));
  useHandOffRounds({ account, scope, refresh: syncAll });
  useEffect(() => {
    if (!account) {
      clearOffers();
      acceptedOffers.clear();
      return refusedDevices.clear();
    }
    const refresh = () => {
      if (!document.hidden) void syncAll(account, JSON.parse(scope) as WatchedProject[]);
    };
    const unsubscribe = onPollChange(refresh);
    window.addEventListener('focus', refresh);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refresh);
    };
  }, [account, scope]);
  return null;
}
