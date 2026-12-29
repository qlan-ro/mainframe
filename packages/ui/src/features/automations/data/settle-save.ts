import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { AutomationSummary } from '../contract';
import {
  useAutomationsNav,
  waitingEditor,
  type AutomationsEditorTarget,
  type EditorState,
  type ParkedEditor,
} from './use-automations-nav';

let onScreen: ParkedEditor | null = null;
/** The editor that is mounted, as it stands. */
export function setEditorOnScreen(editor: ParkedEditor | null): void {
  onScreen = editor;
}

/** Editors whose save has no answer yet. Someone can leave one and come back to it meanwhile. */
const useRunningSaves = create<{ targets: readonly AutomationsEditorTarget[] }>(() => ({ targets: [] }));

export const useSaving = (target: AutomationsEditorTarget | null) =>
  useRunningSaves((s) => target != null && s.targets.includes(target));

/** Runs one save of this editor at a time. */
export async function saveOnce(target: AutomationsEditorTarget, save: () => Promise<void>): Promise<void> {
  if (useRunningSaves.getState().targets.includes(target)) return;
  useRunningSaves.setState((s) => ({ targets: [...s.targets, target] }));
  try {
    await save();
  } finally {
    useRunningSaves.setState((s) => ({ targets: s.targets.filter((t) => t !== target) }));
  }
}

export const sameEditorState = (a: EditorState, b: EditorState) => JSON.stringify(a) === JSON.stringify(b);

interface EndedSave {
  workerId: string;
  target: AutomationsEditorTarget;
  saved: EditorState;
  stored: AutomationSummary;
  /** Webhook triggers this save added. */
  webhooks: string[];
}

/** The editor with what was typed after the save began, now on top of what was stored. Null when nothing was. */
function newerThan({ target, saved, stored }: EndedSave, editor: ParkedEditor | null | undefined): ParkedEditor | null {
  if (editor?.target !== target || sameEditorState(editor.state, saved)) return null;
  // A new automation got its name while it was saved, and its form had no field for one.
  const named = (state: EditorState): EditorState => ({
    ...state,
    draft: { ...state.draft, name: state.draft.name || stored.name },
  });
  return {
    ...editor,
    target: { mode: 'edit', automationId: stored.id },
    opened: named(saved),
    state: named(editor.state),
  };
}

/** Closes the editor a save came from, on screen or not, unless it holds something newer. No other editor is touched. */
export function settleSave(save: EndedSave): void {
  const { workerId, target, stored } = save;
  if (workerId !== getActiveDaemon().id) {
    const waiting = waitingEditor.peek(workerId);
    if (waiting?.target === target) waitingEditor.replace(workerId, newerThan(save, waiting));
    return;
  }
  const nav = useAutomationsNav.getState();
  if (nav.editorTarget !== target) return;
  const triggers = new Set(stored.definition.triggers.map((trigger) => trigger.id));
  const earlier = (nav.webhooksToConnect[stored.id] ?? []).filter((id) => triggers.has(id));
  const toConnect = [...new Set([...earlier, ...save.webhooks])];
  useAutomationsNav.setState({ webhooksToConnect: { ...nav.webhooksToConnect, [stored.id]: toConnect } });
  const parkedEditor = newerThan(save, onScreen?.target === target ? onScreen : nav.parkedEditor);
  if (parkedEditor) {
    useAutomationsNav.setState({ editorTarget: parkedEditor.target, parkedEditor, editorDirty: true });
  } else if (toConnect.length > 0) nav.closeEditorToConnect(stored.id, toConnect);
  else nav.closeEditor();
}
