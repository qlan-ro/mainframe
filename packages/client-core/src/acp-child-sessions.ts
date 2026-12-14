/**
 * ACP v2 child sessions (subagents) on one connection. A `subagent_update` announces each child on
 * its immediate parent before anything names it, so a child's root is known by the time a frame
 * or request arrives for it.
 */
import type { SessionUpdate } from '@qlan-ro/mainframe-types';

export class AcpChildSessions {
  private readonly parents = new Map<string, string>();

  /** Records the child a `subagent_update` on `sessionId` announces. */
  observe(sessionId: string, update: SessionUpdate): void {
    if (update.sessionUpdate !== 'subagent_update' || update.sessionId === sessionId) return;
    this.parents.set(update.sessionId, sessionId);
  }

  /** The root `sessionId` descends from: itself for a root, or for a session never announced as a child. */
  rootOf(sessionId: string): string {
    const path = new Set([sessionId]);
    let root = sessionId;
    let parent = this.parents.get(root);
    while (parent !== undefined && !path.has(parent)) {
      path.add(parent);
      root = parent;
      parent = this.parents.get(root);
    }
    return root;
  }

  /** A new connection announces every child again before naming it. */
  reset(): void {
    this.parents.clear();
  }
}
