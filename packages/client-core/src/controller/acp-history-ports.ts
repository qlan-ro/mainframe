import type { HistoryPageResult, HistoryState } from '@qlan-ro/mainframe-types';
import type { AcpSessionClientPort } from './acp-session-attachment-types';
import type { AroundResult, AroundStep, DetachedHistory } from './acp-history-around';

export interface HistoryLoadState extends HistoryState {
  loading: boolean;
  error?: string;
  /** Set while the transcript shows a window around a target. `hasMore` then means "more above the window". */
  detached?: DetachedHistory;
}

/** What the history asks of the transcript store for windows: see `acp-plane-window-host.ts`. */
export interface HistoryWindowHost {
  /** The item the newest `turns` turns start at in the live window, or null when it holds no more. `mayStartAt` can ask for more turns. */
  newestPageStart(turns: number, mayStartAt?: (messageId: string) => boolean): string | null;
  /** Drops everything above `start` from the live window and shows the cut: a live update is invisible while away, but the screen must follow it once the reader is back. */
  trimTo(start: string): void;
  /** Shows a window around a target, or the same window cut again, with what continues it. */
  showWindow(result: AroundResult, more?: AroundStep[]): void;
  extendWindow(result: AroundResult, side: 'before' | 'after'): void;
  hideWindow(): void;
  windowHasItem(id: string): boolean;
  windowSpan(id: string): { before: number; after: number } | null;
}

export interface HistoryHost extends HistoryWindowHost {
  chatId(): string;
  client(): AcpSessionClientPort;
  active(): boolean;
  changed(state: HistoryLoadState): void;
  prepend(page: HistoryPageResult): void;
  hasItem(id: string, floor?: string): boolean;
}

export interface HistoryPreferences {
  historyTurns(): number;
  usesMountedTranscript(): boolean;
}

export type HistoryTrace = (
  ...event:
    | [chatId: string, kind: 'history.request']
    | [chatId: string, kind: 'history.tail', replaced: number]
    | [chatId: string, kind: 'history.trim' | 'history.floor', floor: string]
) => void;
