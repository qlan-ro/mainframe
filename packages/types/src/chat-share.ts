/** The Cloud share behind a chat. `membershipIds` names the selected teammates. */
export interface ChatShareAudience {
  shareId: string;
  /** Grows with each audience change. */
  revision: number;
  audience: 'project' | 'selected';
  membershipIds?: string[];
}

/** How one chat is shared right now, as its worker knows it. */
export type ChatShareStatus =
  | { state: 'none' | 'blocked'; checked: true }
  | {
      /** `stopped`: nobody can follow it any more, and Cloud has yet to confirm the end. */
      state: 'live' | 'stopped';
      sourceId: string;
      /** Absent until Cloud has described the share once. */
      share?: ChatShareAudience;
      /** False when Cloud could not be asked, so `share` is its last answer. */
      checked: boolean;
    };
