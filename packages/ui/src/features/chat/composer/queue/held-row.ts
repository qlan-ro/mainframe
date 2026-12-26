/** A held row, and what a claim or a take-back by one window makes of it. */

export interface HeldMessage {
  messageId: string;
  content: string;
  attachmentIds?: string[];
  timestamp: string;
  /** The daemon its chat lives on; the rows of every daemon are kept together. */
  daemon?: string;
  projectId?: string;
  /** From a temporary session: kept in memory only. */
  unsaved?: true;
  /** Being sent: by which window, and which press of "Send now" there. `started` once its own prompt has gone out. */
  claim?: { by: string; press: string; at: number; started?: true };
  /** Why its last send was refused: it certainly did not reach the agent. */
  refused?: string;
  /** Its prompt went out and nothing came back: the agent may have it. */
  unconfirmed?: true;
  /** The key its prompt went out under: sent again unchanged, it carries the same one. */
  idempotencyKey?: string;
  // Keep the row through the daemon reply and file downloads until its field is sent or cleared.
  back?: {
    state: 'asking' | 'loading' | 'field';
    by?: string;
    stopped?: true;
    /** An unsent draft's own files, which the daemon doesn't have. */
    files?: { name: string; type: string; data: string; lastModified: number }[];
  };
}

export type Rows = readonly HeldMessage[];

/** Longer than a press takes to load the chat and write its prompts. */
export const CLAIM_MS = 45_000;
export const WINDOW_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const byTime = (a: HeldMessage, b: HeldMessage): number => a.timestamp.localeCompare(b.timestamp);

export function merged(rows: Rows, added: Rows): Rows {
  const ids = new Set(added.map((row) => row.messageId));
  return [...rows.filter((row) => !ids.has(row.messageId)), ...added].sort(byTime);
}

/** The row as it stands now: a claim that outlived its window is none. */
export function settled(row: HeldMessage, now: number): HeldMessage {
  return row.claim && now - row.claim.at >= CLAIM_MS ? released(row) : row;
}

export function released({ claim, ...row }: HeldMessage): HeldMessage {
  return claim?.started ? { ...row, unconfirmed: true } : row;
}

export const mine = (row: HeldMessage): boolean => row.claim?.by === WINDOW_ID;
export const pressed = (row: HeldMessage, press: string): boolean => row.claim?.press === press;
export const unsent = (row: HeldMessage): boolean => mine(row) && row.claim?.started !== true;

/** Its window went: whoever finds the row next takes over the send or the take-back. */
export function orphaned(row: HeldMessage): HeldMessage {
  const { back, ...rest } = released(row);
  if (!back) return rest;
  const { by: _, ...left } = back;
  return { ...rest, back: left };
}

export const ownedBack = (row: HeldMessage): boolean => row.back?.by === WINDOW_ID;

/** Not sent, and not refused or uncertain: it belongs in the field (a Stop), as does a take-back whose window went. */
export function wantsField(row: HeldMessage, alive: ReadonlySet<string>): boolean {
  if (row.back) return row.back.by === undefined || (row.back.by !== WINDOW_ID && !alive.has(row.back.by));
  return !row.claim && row.refused === undefined && !row.unconfirmed;
}

/** Without the rows, and then the chats, that `keep` turns down. */
export function rowsWhere(
  byChat: Readonly<Record<string, Rows>>,
  keep: (row: HeldMessage, chatId: string) => boolean,
): Record<string, Rows> {
  const kept = Object.entries(byChat).map(([id, rows]) => [id, rows.filter((row) => keep(row, id))] as const);
  return Object.fromEntries(kept.filter(([, rows]) => rows.length > 0));
}

/** What another window stored, plus this window's own unsaved rows. */
export function withUnsaved(stored: Readonly<Record<string, Rows>>, current: Readonly<Record<string, Rows>>) {
  const next: Record<string, Rows> = { ...stored };
  for (const [chatId, rows] of Object.entries(current)) {
    const unsaved = rows.filter((row) => row.unsaved);
    if (unsaved.length > 0) next[chatId] = merged(next[chatId] ?? [], unsaved);
  }
  return next;
}

/** This window is putting the row back in its field. A row still being asked for stays so. */
export function takenOver(row: HeldMessage): HeldMessage {
  const state = row.back?.state === 'asking' ? 'asking' : 'loading';
  return { ...row, back: { ...(row.back ?? { stopped: true }), state, by: WINDOW_ID } };
}
