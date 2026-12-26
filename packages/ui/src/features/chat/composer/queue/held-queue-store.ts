/**
 * Queued messages that were not sent (C10). One a Stop or the user's pencil took
 * back goes to the field (`use-take-back.ts`) and stays here until that is sent
 * or cleared; one refused or uncertain stays a row the user sends, edits or removes.
 *
 * Persisted: the daemon no longer has them, so a reload must not lose them.
 * What a temporary session holds is never written down, and a chat's rows go
 * when the chat does (`clearChat`). Every change starts from what is stored,
 * and a change in one window reaches the others, so two windows neither
 * overwrite each other nor send the same row.
 *
 * A row being sent stays, claimed by the press that sends it, until its prompt
 * is written: the daemon keeps it from then on, so quitting in between loses
 * nothing. A press sends only what it still holds, so one that was stopped, or
 * whose claim ran out, sends nothing when it wakes up, and gives back nothing of
 * a later one's. A claim ends with its window, or after `CLAIM_MS` when the window
 * went without saying so. A row that does not go in comes back where it stood:
 * with the reason when it was refused, `unconfirmed` when the agent may have it.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { sameBatch, shownHeld, type ShownHeld } from './held-batch';
import {
  merged,
  mine,
  orphaned,
  ownedBack,
  pressed,
  released,
  settled,
  unsent,
  wantsField,
  WINDOW_ID,
  type HeldMessage,
  type Rows,
} from './held-row';

export { CLAIM_MS, settled, type HeldMessage } from './held-row';

export const STORAGE_KEY = 'mf:held-queue';

interface HeldQueueState {
  byChat: Readonly<Record<string, Rows>>;
  /** `timestamp`: where it stood before, when it was held and sent already. `refused` and `unconfirmed`: why a send gave it back. */
  hold: (
    chatId: string,
    ref: Pick<QueuedMessageRef, 'messageId' | 'content' | 'attachmentIds' | 'timestamp'> & Partial<QueuedMessageRef>,
    options?: {
      temporary?: boolean;
      timestamp?: string;
      projectId?: string;
      refused?: string;
      unconfirmed?: boolean;
      idempotencyKey?: string;
      back?: HeldMessage['back'];
    },
  ) => void;
  /** Changes a row as it stands; a key set to undefined goes. */
  amend: (chatId: string, messageId: string, change: Partial<HeldMessage>) => void;
  /** Takes over, in time order, every row that belongs in the field; `alive` are the windows still open, `hidden` the messages the daemon has. */
  takeForField: (
    chatId: string,
    alive: ReadonlySet<string>,
    hidden: ReadonlySet<string | undefined>,
    only?: string,
  ) => Rows;
  /** The field was sent or cleared: what this window had put there is settled. */
  forgetField: (chatId: string) => void;
  /** False when there is no such row, or it is being sent. */
  edit: (chatId: string, messageId: string, content: string) => boolean;
  remove: (chatId: string, messageId: string) => void;
  /** Claims one row for one press; nothing while a send is under way. */
  claimOne: (chatId: string, messageId: string, press: string) => Rows;
  /** Claims exactly the rows the user saw (`hidden` aside); null when they changed, nothing while a send is under way. */
  claimShown: (
    chatId: string,
    shown: readonly ShownHeld[],
    press: string,
    hidden: ReadonlySet<string | undefined>,
  ) => Rows | null;
  /**
   * Right before a claimed row's prompt goes out under `key`. False when it is
   * not this press's to send any more, or has gone out already.
   */
  startSending: (chatId: string, messageId: string, press: string, key: string) => boolean;
  /** A Stop overtook a started row before its prompt was written: it is again as `claimed` was. */
  unstart: (chatId: string, claimed: HeldMessage, press: string) => void;
  /** A send that certainly did not reach the agent: the row comes back with the reason. */
  refuse: (chatId: string, messageId: string, press: string, reason: string) => void;
  /** Gives back the claimed rows this window has not sent: a Stop, while "Send now" is under way. */
  releaseUnsent: (chatId: string) => void;
  /** Gives back what a press still has, and no other press's. */
  releasePress: (chatId: string, press: string) => void;
  /** Gives this window's claims back, in every chat. */
  releaseClaims: () => void;
  /** Gives every claim back. Only for a page that is the sole window of its storage: the claims it finds are a dead page's. */
  releaseAllClaims: () => void;
  clearChat: (chatId: string) => void;
  clearProject: (projectId: string, knownChats: readonly string[]) => void;
}

/** What another window stored, plus this window's own unsaved rows. */
function withUnsaved(stored: Readonly<Record<string, Rows>>, current: Readonly<Record<string, Rows>>) {
  const next: Record<string, Rows> = { ...stored };
  for (const [chatId, rows] of Object.entries(current)) {
    const unsaved = rows.filter((row) => row.unsaved);
    if (unsaved.length > 0) next[chatId] = merged(next[chatId] ?? [], unsaved);
  }
  return next;
}

export const useHeldQueue = create<HeldQueueState>()(
  persist(
    (set, get) => {
      const update = (chatId: string, change: (rows: Rows) => Rows) => {
        // localStorage rehydrates synchronously: start from what is stored now.
        void useHeldQueue.persist?.rehydrate();
        const now = Date.now();
        const rows = change((get().byChat[chatId] ?? []).map((row) => settled(row, now)));
        set((s) => {
          const { [chatId]: _, ...rest } = s.byChat;
          return { byChat: rows.length > 0 ? { ...rest, [chatId]: rows } : rest };
        });
      };
      return {
        byChat: {},
        hold: (chatId, ref, { temporary = false, timestamp = ref.timestamp, projectId, ...sent } = {}) =>
          update(chatId, (rows) => {
            // A stale queue snapshot after Stop must not replace the message the daemon already returned.
            if (sent.back?.stopped && rows.some((row) => row.messageId === ref.messageId)) return rows;
            return merged(rows, [
              {
                messageId: ref.messageId,
                content: ref.content,
                ...(ref.attachmentIds && { attachmentIds: ref.attachmentIds }),
                timestamp,
                daemon: getActiveDaemon().id,
                ...(projectId && { projectId }),
                ...(temporary && { unsaved: true as const }),
                ...(sent.refused !== undefined && { refused: sent.refused }),
                ...(sent.unconfirmed && { unconfirmed: true as const }),
                ...(sent.idempotencyKey && { idempotencyKey: sent.idempotencyKey }),
                ...(sent.back && { back: sent.back }),
              },
            ]);
          }),
        amend: (chatId, messageId, change) =>
          update(chatId, (rows) => rows.map((row) => (row.messageId === messageId ? { ...row, ...change } : row))),
        takeForField: (chatId, alive, hidden, only) => {
          let taken: Rows = [];
          update(chatId, (rows) => {
            const next = rows.map((row) =>
              (!only || (row.messageId === only && !row.back?.by)) &&
              (row.daemon ?? 'local') === getActiveDaemon().id &&
              wantsField(row, alive) &&
              !hidden.has(row.messageId)
                ? {
                    ...row,
                    back: { ...(row.back ?? { state: 'field' as const, stopped: true as const }), by: WINDOW_ID },
                  }
                : row,
            );
            taken = next.filter((row, index) => row !== rows[index]);
            return next;
          });
          return taken;
        },
        forgetField: (chatId) => {
          if (!get().byChat[chatId]?.some(ownedBack)) return;
          update(chatId, (rows) =>
            rows.filter(
              (row) =>
                !(ownedBack(row) && (row.daemon ?? 'local') === getActiveDaemon().id && row.back?.state === 'field'),
            ),
          );
        },
        edit: (chatId, messageId, content) => {
          let edited = false;
          update(chatId, (rows) =>
            rows.map((row) => {
              if (row.messageId !== messageId || row.claim) return row;
              edited = true;
              if (content === row.content) return row;
              // A changed message is a new one: it goes out under a new key.
              const changed = { ...row, content };
              delete changed.idempotencyKey;
              return changed;
            }),
          );
          return edited;
        },
        remove: (chatId, messageId) => update(chatId, (rows) => rows.filter((row) => row.messageId !== messageId)),
        claimOne: (chatId, messageId, press) => {
          let claimed: Rows = [];
          update(chatId, (rows) => {
            const from = rows.findIndex((row) => row.messageId === messageId && !row.back);
            if (from < 0 || rows.some((row) => row.claim)) return rows;
            const claim = { by: WINDOW_ID, press, at: Date.now() };
            claimed = [{ ...rows[from]!, claim }];
            return rows.map((row, index) => (index === from ? claimed[0]! : row));
          });
          return claimed;
        },
        claimShown: (chatId, shown, press, hidden) => {
          let claimed = null as Rows | null;
          update(chatId, (rows) => {
            const visible = rows.filter((row) => !row.claim && !row.back && !hidden.has(row.messageId));
            if (!sameBatch(visible.map(shownHeld), shown)) return rows;
            claimed = [];
            if (rows.some((row) => row.claim)) return rows;
            const claim = { by: WINDOW_ID, press, at: Date.now() };
            const next = rows.map((row) => (visible.includes(row) ? { ...row, claim } : row));
            claimed = next.filter((row) => row.claim?.press === press);
            return next;
          });
          return claimed;
        },
        startSending: (chatId, messageId, press, key) => {
          let started = false;
          update(chatId, (rows) => {
            const row = rows.find((candidate) => candidate.messageId === messageId);
            if (!row || !pressed(row, press) || row.claim?.started) return rows;
            started = true;
            const claim = { by: WINDOW_ID, press, at: Date.now() };
            // The rows still to come stay claimed for as long as this one takes.
            return rows.map((other) => {
              if (!pressed(other, press)) return other;
              if (other.messageId !== messageId) return { ...other, claim };
              const { refused: _, ...rest } = other;
              return { ...rest, claim: { ...claim, started: true }, idempotencyKey: key };
            });
          });
          return started;
        },
        unstart: (chatId, claimed, press) =>
          update(chatId, (rows) =>
            rows.map((row) =>
              row.messageId === claimed.messageId && pressed(row, press) && row.claim?.started ? claimed : row,
            ),
          ),
        refuse: (chatId, messageId, press, reason) =>
          update(chatId, (rows) =>
            rows.map((row) => {
              // Another press has it by now: what it finds out is newer.
              if (row.messageId !== messageId || (row.claim && !pressed(row, press))) return row;
              const { claim: _, ...rest } = row;
              return { ...rest, refused: reason };
            }),
          ),
        releaseUnsent: (chatId) => {
          if (!get().byChat[chatId]?.some(unsent)) return;
          update(chatId, (rows) => rows.map((row) => (unsent(row) ? released(row) : row)));
        },
        releasePress: (chatId, press) => {
          if (!get().byChat[chatId]?.some((row) => pressed(row, press))) return;
          update(chatId, (rows) => rows.map((row) => (pressed(row, press) ? released(row) : row)));
        },
        releaseClaims: () => {
          for (const chatId of Object.keys(get().byChat)) {
            if (!get().byChat[chatId]?.some((row) => mine(row) || ownedBack(row))) continue;
            update(chatId, (rows) => rows.map((row) => (mine(row) || ownedBack(row) ? orphaned(row) : row)));
          }
        },
        releaseAllClaims: () => {
          for (const [chatId, rows] of Object.entries(get().byChat)) {
            if (rows.some((row) => row.claim)) update(chatId, (all) => all.map(released));
          }
        },
        clearProject: (projectId, knownChats) => {
          void useHeldQueue.persist?.rehydrate();
          const daemon = getActiveDaemon().id;
          const entries = Object.entries(get().byChat).map(([chatId, rows]) => {
            const remaining = rows.filter(
              (row) =>
                (row.daemon ?? 'local') !== daemon ||
                (row.projectId ? row.projectId !== projectId : !knownChats.includes(chatId)),
            );
            return [chatId, remaining] as const;
          });
          set({ byChat: Object.fromEntries(entries.filter(([, rows]) => rows.length)) });
        },
        clearChat: (chatId) => update(chatId, () => []),
      };
    },
    {
      name: STORAGE_KEY,
      storage: guardedStorage(),
      version: 1,
      partialize: (s) => ({
        byChat: Object.fromEntries(
          Object.entries(s.byChat)
            .map(([chatId, rows]) => [chatId, rows.filter((row) => !row.unsaved)] as const)
            .filter(([, rows]) => rows.length > 0),
        ),
      }),
      merge: (persisted, current) => ({
        ...current,
        byChat: withUnsaved((persisted as Partial<HeldQueueState> | undefined)?.byChat ?? {}, current.byChat),
      }),
    },
  ),
);

// Another window's change. `storage` never fires in the window that wrote.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) void useHeldQueue.persist?.rehydrate();
  });
  // Quitting, closing or reloading ends what this window was sending.
  window.addEventListener('pagehide', () => useHeldQueue.getState().releaseClaims());
}
