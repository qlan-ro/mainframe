/** quick-add-drafts — what is typed and pasted into a project's New task row. It outlives the row, which leaves with its panel. */
import { create } from 'zustand';
import type { PendingAttachment } from './sidebar/use-task-attachments';

export interface QuickAddDraft {
  title: string;
  pending: PendingAttachment[];
  batch: number;
  /** Why the last try failed, until the next one or an edit. */
  error: string | null;
  adding: boolean;
  /** The task that exists already while some of its images still have to upload. */
  created: string;
  /** Repeats with a retry, so a lost reply never makes a second task. */
  requestId: string;
}

const EMPTY: QuickAddDraft = {
  title: '',
  pending: [],
  batch: 0,
  error: null,
  adding: false,
  created: '',
  requestId: '',
};

export const useQuickAddDrafts = create<{ drafts: Record<string, QuickAddDraft> }>(() => ({ drafts: {} }));

export const quickAddDraft = (key: string) => useQuickAddDrafts.getState().drafts[key] ?? EMPTY;

export const useQuickAddDraft = (key: string) => useQuickAddDrafts((s) => s.drafts[key] ?? EMPTY);

export function patchQuickAddDraft(key: string, patch: Partial<QuickAddDraft>): void {
  useQuickAddDrafts.setState(({ drafts }) => ({
    drafts: { ...drafts, [key]: { ...(drafts[key] ?? EMPTY), ...patch } },
  }));
}
