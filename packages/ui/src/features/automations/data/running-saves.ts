import { create } from 'zustand';
import type { AutomationsEditorTarget, ParkedEditor } from './use-automations-nav';

/** Editors whose save has no answer yet. Someone can leave one and come back to it meanwhile. */
export const useRunningSaves = create<{ targets: readonly AutomationsEditorTarget[] }>(() => ({ targets: [] }));

export const isSaving = (target: AutomationsEditorTarget) => useRunningSaves.getState().targets.includes(target);

const left = new Map<AutomationsEditorTarget, ParkedEditor>();

/** An editor closed during its save. Only the answer tells whether anything in it wasn't saved. */
export const leftWhileSaving = {
  keep: (editor: ParkedEditor) => void left.set(editor.target, editor),
  take(target: AutomationsEditorTarget) {
    const editor = left.get(target);
    left.delete(target);
    return editor;
  },
};
