import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { AutomationSummary } from '../contract';
import { editorOnScreen } from './editor-on-screen';
import { isSaving, leftWhileSaving, useRunningSaves } from './running-saves';
import {
  noteUnsaved,
  useAutomationsNav,
  waitingEditor,
  type AutomationsEditorTarget,
  type EditorState,
  type ParkedEditor,
} from './use-automations-nav';

export const useSaving = (target: AutomationsEditorTarget | null) =>
  useRunningSaves((s) => target != null && s.targets.includes(target));

/** Runs one save of this editor at a time. */
export async function saveOnce(target: AutomationsEditorTarget, save: () => Promise<void>): Promise<void> {
  if (isSaving(target)) return;
  useRunningSaves.setState((s) => ({ targets: [...s.targets, target] }));
  try {
    await save();
  } finally {
    useRunningSaves.setState((s) => ({ targets: s.targets.filter((t) => t !== target) }));
    const unsaved = leftWhileSaving.take(target);
    if (unsaved) noteUnsaved(unsaved);
  }
}

export const sameEditorState = (a: EditorState, b: EditorState) =>
  a.projectId === b.projectId && JSON.stringify(a.draft) === JSON.stringify(b.draft);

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
    opened: { ...named(saved), source: stored },
    state: named(editor.state),
  };
}

/** Closes the editor a save came from, on screen or not, unless it holds something newer. No other editor is touched. */
export function settleSave(save: EndedSave): void {
  const { workerId, target, stored } = save;
  const newer = newerThan(save, leftWhileSaving.take(target));
  if (newer) noteUnsaved(newer);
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
  const parkedEditor = newerThan(save, editorOnScreen()?.target === target ? editorOnScreen() : nav.parkedEditor);
  if (parkedEditor) {
    useAutomationsNav.setState({ editorTarget: parkedEditor.target, parkedEditor, editorDirty: true });
  } else if (target.mode === 'new' || toConnect.length > 0) nav.closeEditorOnPage(stored.id, toConnect);
  else nav.closeEditor();
}
