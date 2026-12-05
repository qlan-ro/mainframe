/**
 * The sessions list as a forest. Forks nest under the chat they were forked
 * from and delegated task chats under the chat that delegated them (desktop
 * nests forks in its sidebar and keeps tasks inside the parent's transcript).
 * A child whose parent is not in the visible set stays a top-level row, so a
 * filter or an archived parent never hides it.
 */
import type { Chat } from '@qlan-ro/mainframe-types';
import { isTaskChat, isTerminalTaskStatus, nestingParentId } from './delegation';

const MAX_DEPTH = 2;

export interface TreeRow {
  chat: Chat;
  depth: 0 | 1 | 2;
  relation: 'root' | 'fork' | 'task';
  /** The row this one nests under (absent for a top-level row). */
  parentId?: string;
  /** Direct task children, for the disclosure on this row. */
  taskCount: number;
  taskRunning: number;
}

export interface SessionTree {
  active: TreeRow[];
  recent: TreeRow[];
}

function time(chat: Chat): number {
  return new Date(chat.updatedAt).getTime();
}

/**
 * Groups `chats` into lineage blocks (root first, then descendants depth-first,
 * newest sibling first). A block is Active when any member is hot, and blocks
 * sort by their freshest member, so an active child lifts its idle parent.
 */
export function buildSessionTree(chats: readonly Chat[], isHot: (chat: Chat) => boolean): SessionTree {
  const ids = new Set(chats.map((c) => c.id));
  const childrenOf = new Map<string, Chat[]>();
  const hasParent = new Set<string>();
  for (const chat of chats) {
    const parent = nestingParentId(chat);
    if (parent == null || !ids.has(parent)) continue;
    hasParent.add(chat.id);
    const siblings = childrenOf.get(parent);
    if (siblings) siblings.push(chat);
    else childrenOf.set(parent, [chat]);
  }
  for (const siblings of childrenOf.values()) siblings.sort((a, b) => time(b) - time(a));

  const placed = new Set<string>();
  const blocks: { rows: TreeRow[]; hot: boolean; freshest: number }[] = [];

  function emit(
    chat: Chat,
    depth: 0 | 1 | 2,
    parentId: string | undefined,
    rows: TreeRow[],
    path: ReadonlySet<string>,
  ) {
    if (placed.has(chat.id)) return;
    placed.add(chat.id);
    const kids = childrenOf.get(chat.id) ?? [];
    const taskKids = kids.filter(isTaskChat);
    rows.push({
      chat,
      depth,
      relation: depth === 0 ? 'root' : isTaskChat(chat) ? 'task' : 'fork',
      parentId,
      taskCount: taskKids.length,
      taskRunning: taskKids.filter((k) => {
        const d = k.delegation;
        return d != null && !isTerminalTaskStatus(d.status);
      }).length,
    });
    const next = new Set(path).add(chat.id);
    const childDepth = (depth >= MAX_DEPTH ? MAX_DEPTH : depth + 1) as 0 | 1 | 2;
    // Task children come first so the disclosure's rows sit right under their parent.
    const ordered = [...kids.filter(isTaskChat), ...kids.filter((k) => !isTaskChat(k))];
    for (const child of ordered) {
      if (!path.has(child.id)) emit(child, childDepth, chat.id, rows, next);
    }
  }

  function block(root: Chat) {
    const rows: TreeRow[] = [];
    emit(root, 0, undefined, rows, new Set());
    if (rows.length === 0) return;
    blocks.push({
      rows,
      hot: rows.some((r) => isHot(r.chat)),
      freshest: Math.max(...rows.map((r) => time(r.chat))),
    });
  }

  for (const chat of chats) if (!hasParent.has(chat.id)) block(chat);
  // A pure cycle leaves no root: flush what is left, flat.
  for (const chat of chats) if (!placed.has(chat.id)) block(chat);

  blocks.sort((a, b) => b.freshest - a.freshest);
  return {
    active: blocks.filter((b) => b.hot).flatMap((b) => b.rows),
    recent: blocks.filter((b) => !b.hot).flatMap((b) => b.rows),
  };
}

/**
 * The rows to draw: a task row shows only while the row it nests under is
 * expanded (and itself drawn). `expanded` holds the ids whose tasks are open.
 */
export function visibleRows<T extends { id: string; relation?: string; parentId?: string }>(
  rows: readonly T[],
  expanded: ReadonlySet<string>,
): T[] {
  const shown = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (row.relation === 'task' && (row.parentId == null || !shown.has(row.parentId) || !expanded.has(row.parentId))) {
      continue;
    }
    if (row.parentId != null && !shown.has(row.parentId)) continue;
    shown.add(row.id);
    out.push(row);
  }
  return out;
}
