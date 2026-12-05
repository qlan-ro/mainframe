/**
 * What the daemon says of each turn beside its items (todo #467): the state it
 * stamps (running, ended and how, needs you), the facts of a turn whose first
 * item a window cut, and the window's cuts. One book per transcript window, as
 * the transcript store keeps one accumulator per window: the live one, a full
 * replay's staging (published with it, or discarded with it), and the window
 * around a jump target.
 */
import type { TurnRowInfo } from '@qlan-ro/mainframe-client-core';

/** A turn as the book keeps it: a row without its items or the `continued` mark. */
export type TurnRowFacts = Omit<TurnRowInfo, 'continued'>;

export type TurnRows = ReadonlyMap<string, TurnRowFacts>;

const EMPTY: TurnRows = new Map();

export class TurnRowBook {
  private rows: Map<string, TurnRowFacts> = new Map();
  /** A new map after every change (built when read), so a reader can tell a change by identity. */
  private snapshot: TurnRows | null = EMPTY;

  get current(): TurnRows {
    this.snapshot ??= new Map(this.rows);
    return this.snapshot;
  }

  /**
   * A live `turn_update` or a snapshot row. A row continuing the one before
   * adds its items, never takes back the earlier piece's `itemsBefore` or
   * facts, and brings the state as of its own message.
   */
  apply({ continued, ...info }: TurnRowInfo): void {
    const prior = this.rows.get(info.turnId);
    this.rows.set(info.turnId, continued && prior ? { ...prior, ...definedOf(info) } : { ...prior, ...info });
    this.changed();
  }

  /**
   * Rows of a history page or window. The state the live stream last said is
   * newer than a page's, so a turn already known keeps it. A page `above` what
   * is held brings its oldest turn's `itemsBefore` (none when it starts at the
   * turn's start); a page `below` starts after held items, so the cut above
   * stays the held one's. Only the newest held turn's `itemsAfter` is kept: a
   * page that ends inside a turn the book already holds joins it.
   */
  addHistory(infos: readonly TurnRowInfo[], side: 'above' | 'below' = 'above'): void {
    if (!infos.length) return;
    for (const { continued: _continued, itemsAfter, itemsBefore, ...info } of infos) {
      const prior = this.rows.get(info.turnId);
      const facts = info.facts ?? prior?.facts;
      const before = side === 'above' ? itemsBefore : prior?.itemsBefore;
      const after = side === 'below' || !prior ? itemsAfter : prior.itemsAfter;
      this.rows.set(info.turnId, {
        ...info,
        ...(prior ? { state: prior.state } : {}),
        ...(facts ? { facts } : {}),
        ...(before !== undefined ? { itemsBefore: before } : {}),
        ...(after !== undefined ? { itemsAfter: after } : {}),
      });
    }
    this.changed();
  }

  /** Keeps only the turns `keep` still holds: a trimmed window forgets the rest. */
  retain(keep: ReadonlySet<string>): void {
    let dropped = false;
    for (const turnId of this.rows.keys()) {
      if (keep.has(turnId)) continue;
      this.rows.delete(turnId);
      dropped = true;
    }
    if (dropped) this.changed();
  }

  clear(): void {
    if (!this.rows.size) return;
    this.rows = new Map();
    this.changed();
  }

  private changed(): void {
    this.snapshot = null;
  }
}

function definedOf(info: Omit<TurnRowInfo, 'continued'>): Partial<TurnRowFacts> {
  const { itemsBefore: _before, facts: _facts, ...rest } = info;
  return Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined));
}
