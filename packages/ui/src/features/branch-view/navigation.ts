import { create } from 'zustand';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { ShareScope } from './scope';

/** The session the Share dialog is for: one of this worker's chats, a share this person owns, or both. */
export type ShareRequest = { scope: ShareScope } & ({ chatId: string } | { chatId?: undefined; share: CloudShare });

export const useShareRequest = create<{ request: ShareRequest | null }>(() => ({ request: null }));
export const openShareDialog = (request: ShareRequest) => useShareRequest.setState({ request });
export const closeShareDialog = () => useShareRequest.setState({ request: null });

export interface FollowedShare {
  localId: string;
  share: CloudShare;
}

/** The teammate's session the main column shows in place of the person's own. */
export const useFollowedShare = create<{ followed: FollowedShare | null }>(() => ({ followed: null }));
export const followShare = (followed: FollowedShare) => useFollowedShare.setState({ followed });
export const stopFollowing = () => useFollowedShare.setState({ followed: null });
