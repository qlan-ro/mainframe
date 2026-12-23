/**
 * The committed move link of a session on the active (source) worker. `null`
 * means not moved; `undefined` means not known yet or the worker can't say,
 * which leaves the session as it was.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { createSessionMovesApi, type MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { keepMoved, movedKey } from './moved-sessions';
import { moveRecords } from './recovery';

export const sourceMoves = () => createSessionMovesApi({ apiBase, request }, 0);

/** The source calls go to the worker in use, which has to stay the one that holds the chat. */
export function requireWorker(id: string) {
  if (getActiveDaemon().id !== id) throw new Error('Reopen the original chat to continue.');
}

const links = new Map<string, MoveLink | null>();
const listeners = new Set<() => void>();
const keyOf = (chatId: string, workerId = getActiveDaemon().id) => movedKey(workerId, chatId);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function rememberMove(chatId: string, link: MoveLink | null, workerId?: string) {
  const key = keyOf(chatId, workerId);
  if (!link && links.get(key)) return;
  links.set(key, link);
  for (const listener of listeners) listener();
}

export async function readMoveStatus(chatId: string): Promise<MoveLink | null> {
  const worker = getActiveDaemon().id;
  const link = await sourceMoves().status(chatId);
  if (getActiveDaemon().id !== worker) throw new Error('The active worker changed. Reopen this session.');
  rememberMove(chatId, link);
  return link;
}

/** True only for a session the source worker confirmed as moved. */
export async function isMoved(chatId: string): Promise<boolean> {
  return (await readMoveStatus(chatId)) != null;
}

export function useMoveStatus(chatId: string | undefined): MoveLink | null | undefined {
  const link = useSyncExternalStore(subscribe, () => (chatId ? links.get(keyOf(chatId)) : undefined));
  useEffect(() => {
    if (chatId) void readMoveStatus(chatId).catch(() => undefined);
  }, [chatId]);
  return link;
}

export function pendingMoves(chatId: string) {
  return moveRecords.of(getActiveDaemon().id, chatId);
}

listeners.add(() => keepMoved([...links].flatMap(([key, link]) => (link ? [key] : []))));
