import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { sameBatch, shownHeld, type ShownHeld } from './held-batch';
import {
  merged,
  withUnsaved,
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
  transition: (
    chatId: string,
    messageId: string,
    from: (row: HeldMessage) => boolean,
    change: Partial<HeldMessage> | null,
  ) => boolean;
  /** Takes over, in time order, every row that belongs in the field; `alive` are the windows still open, `hidden` the messages the daemon has. */
  takeForField: (chatId: string, alive: ReadonlySet<string>, hidden: ReadonlySet<string | undefined>) => Rows;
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
            const existing = rows.find((row) => row.messageId === ref.messageId);
            if (
              existing &&
              (sent.back?.stopped || existing.back?.state === 'field' || existing.back?.state === 'loading')
            )
              return rows;
            if (sent.back && existing?.back) return rows;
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
        transition: (chatId, messageId, from, change) => {
          let applied = false;
          update(chatId, (rows) =>
            rows.flatMap((row) => {
              if (row.messageId !== messageId || !from(row)) return [row];
              applied = true;
              return change ? [{ ...row, ...change }] : [];
            }),
          );
          return applied;
        },
        takeForField: (chatId, alive, hidden) => {
          let taken: Rows = [];
          update(chatId, (rows) => {
            const worker = getActiveDaemon().id;
            const due = (row: HeldMessage) => (row.daemon ?? 'local') === worker && wantsField(row, alive);
            if (rows.some((row) => due(row) && hidden.has(row.messageId))) return rows;
            const next = rows.map((row) =>
              due(row)
                ? {
                    ...row,
                    back: {
                      ...(row.back ?? { stopped: true as const }),
                      state: row.back?.state === 'asking' ? ('asking' as const) : ('loading' as const),
                      by: WINDOW_ID,
                    },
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
