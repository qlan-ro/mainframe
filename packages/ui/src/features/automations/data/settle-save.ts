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
  return { ...editor, target: { mode: 'edit', automationId: stored.id }, opened: saved };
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
