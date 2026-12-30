/**
 * The one file a person chose for their next message, per thread. Memory only: nothing is written
 * to disk, and the choice belongs to the worker it was made for.
 */
import type { AppendMessage } from '@assistant-ui/react';
import type { FileReference } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';

export interface ChosenFile {
  reference: FileReference;
  /** The worker the person chose it for. */
  workerId: string;
}

interface FileReferenceState {
  byThread: Record<string, ChosenFile>;
  choose(threadId: string, chosen: ChosenFile): void;
  clear(threadId: string, chosen?: ChosenFile): void;
}

export const useFileReferences = create<FileReferenceState>((set) => ({
  byThread: {},
  choose: (threadId, chosen) => set((s) => ({ byThread: { ...s.byThread, [threadId]: chosen } })),
  clear: (threadId, chosen) =>
    set((s) => {
      if (!s.byThread[threadId] || (chosen && s.byThread[threadId] !== chosen)) return s;
      const byThread = { ...s.byThread };
      delete byThread[threadId];
      return { byThread };
    }),
}));

export const chosenFileFor = (threadId: string): ChosenFile | undefined =>
  useFileReferences.getState().byThread[threadId];

const KEY = 'mainframeFileReference';
type RunConfig = AppendMessage['runConfig'];

/** Rides the run config, the one per-send field `thread.append` carries untouched (see `steer.ts`). */
export function withFileReference(runConfig: RunConfig, reference: FileReference): RunConfig {
  return { ...runConfig, custom: { ...runConfig?.custom, [KEY]: reference } };
}

export function fileReferenceOf(message: Pick<AppendMessage, 'runConfig'>): FileReference | undefined {
  return message.runConfig?.custom?.[KEY] as FileReference | undefined;
}
