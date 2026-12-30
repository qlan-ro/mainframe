/** A session the person opened while its worker was offline. It has the main column until that worker is back. */
import { create } from 'zustand';
import type { SessionRef } from '../navigation-turn';

export const useAwaySession = create<{ away: SessionRef | null }>(() => ({ away: null }));
export const showAwaySession = (away: SessionRef) => useAwaySession.setState({ away });
export const leaveAwaySession = () => useAwaySession.setState({ away: null });
