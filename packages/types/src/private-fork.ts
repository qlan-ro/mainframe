export type PrivateForkRole = 'user' | 'assistant' | 'tool';

/** One row of a shared conversation's text snapshot. */
export interface PrivateForkRow {
  role: PrivateForkRole;
  text: string;
  /** False for a reply still streaming; its turn and later rows are not copied. */
  complete: boolean;
  /** When it was said, in ISO 8601. Without one the copy shows the time it was made. */
  timestamp?: string;
}

/** At most 5000 rows and 2 MiB. Retrying with the same `requestId` returns the same chat. */
export interface PrivateForkInput {
  requestId: string;
  title: string;
  adapterId?: string;
  rows: PrivateForkRow[];
}

/** The chats one release call moved to "No project". */
export interface ReleasedForks {
  releasedChatIds: string[];
}
