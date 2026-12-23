/** The handoffs each coordinator proposed, as its worker last listed them. The chat and Home read the same list. */
import { create } from 'zustand';
import type { HandoffProposal } from '@qlan-ro/mainframe-types';
import { homeKey, type HomeRef } from '../placement/consult-links';

const useHandoffLists = create<Record<string, HandoffProposal[]>>(() => ({}));
const NONE: HandoffProposal[] = [];

/** Undecided, or approved without the bot having started. */
export const isOpenHandoff = ({ status, chatId }: HandoffProposal) =>
  status === 'pending' || (status === 'approved' && !chatId);

export const putHandoffs = (home: HomeRef, rows: HandoffProposal[]) =>
  useHandoffLists.setState({ [homeKey(home)]: rows });

export function putDecision(home: HomeRef, decided: HandoffProposal) {
  const rows = useHandoffLists.getState()[homeKey(home)] ?? NONE;
  putHandoffs(
    home,
    rows.map((row) => (row.id === decided.id ? decided : row)),
  );
}

export const useHandoffRows = (home: HomeRef) => useHandoffLists((lists) => lists[homeKey(home)]) ?? NONE;
export const useAllHandoffs = () => useHandoffLists();
