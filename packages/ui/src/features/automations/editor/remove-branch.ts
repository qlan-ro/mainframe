/** Takes a branch out of the open draft. Undo puts it back among whatever was edited since. */
import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { mfToast } from '@/lib/toast';
import { showUndo, UNDO_MS } from '../../undo-delete/delete-with-undo';
import type { AutomationStep } from '../contract';

type ChangeStep = (step: AutomationStep) => AutomationStep;

/** The step with that id changed, at any depth. */
export function changeStep(steps: AutomationStep[], id: string, change: ChangeStep): AutomationStep[] {
  const within = (inner: AutomationStep[]) => changeStep(inner, id, change);
  return steps.map((step) => {
    if (step.id === id) return change(step);
    switch (step.kind) {
      case 'if':
        return { ...step, then: within(step.then), otherwise: within(step.otherwise) };
      case 'repeat':
      case 'loop':
      case 'retry':
        return { ...step, steps: within(step.steps) };
      case 'parallel':
        return { ...step, branches: step.branches.map(within) };
      default:
        return step;
    }
  });
}

type ShowRemoved = (name: string, stepId: string, restore: ChangeStep) => void;

export const BranchRemovedContext = createContext<ShowRemoved>(() => undefined);
export const useBranchRemoved = () => useContext(BranchRemovedContext);

/** Its notices end with the editor: there is no draft left to put a branch back into. */
export function useBranchUndo(editSteps: (edit: (steps: AutomationStep[]) => AutomationStep[]) => void): ShowRemoved {
  const edit = useRef(editSteps);
  useEffect(() => void (edit.current = editSteps));
  const shown = useRef(new Set<string>());
  useEffect(() => {
    const ids = shown.current;
    return () => ids.forEach((id) => mfToast.dismissIfActive(id));
  }, []);
  return useCallback((name, stepId, restore) => {
    const id = crypto.randomUUID();
    shown.current.add(id);
    const undo = () => edit.current((steps) => changeStep(steps, stepId, restore));
    showUndo({ verb: 'Removed', title: name }, undo, { id, duration: UNDO_MS });
  }, []);
}
