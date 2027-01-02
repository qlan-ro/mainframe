import type { IssueFocusRequest } from '../editor/issue-focus';
import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createShelf } from '@/lib/unsent-shelf';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AutomationCreateInput, AutomationSummary } from '../contract';
import type { DraftState } from '../editor/draft';
import { showUnsaved } from '../../shared/unsaved-notice';
import { editorOnScreen } from './editor-on-screen';
import { useIntroducedWorkers } from './introduced-workers';
import { isSaving, leftWhileSaving } from './running-saves';

/**
 * `draft` lets Describe-it's "Open in editor" hand its canned draft straight
 * to `AutomationEditor`'s initial state — the only way a `new`-mode editor
 * target can start pre-filled instead of empty.
 */
export type AutomationsEditorTarget =
  { mode: 'new'; draft?: AutomationCreateInput } | { mode: 'edit'; automationId: string; focus?: IssueFocusRequest };

export interface EditorState {
  draft: DraftState;
  projectId: string | null;
}

/** Unsaved changes of an editor that is off screen because another view or another worker is showing. */
export interface ParkedEditor {
  workerId: string;
  target: AutomationsEditorTarget;
  opened: EditorState & { source?: AutomationSummary };
  state: EditorState;
  /** From its notice: it replaces whatever the editor on screen shows. */
  reopened?: boolean;
}

const EDITOR = 'automation-editor';
const waiting = createShelf<ParkedEditor>();

/** The one editor whose changes wait for each worker. */
export const waitingEditor = {
  peek: (workerId: string) => waiting.peek(workerId, EDITOR),
  replace(workerId: string, editor: ParkedEditor | null) {
    if (editor) waiting.keep(workerId, EDITOR, editor);
    else waiting.take(workerId, EDITOR);
  },
};

interface AutomationsNavState {
  conflict?: { target: AutomationsEditorTarget; latest: AutomationSummary };
  editorTarget: AutomationsEditorTarget | null;
  describeOpen: boolean;
  /** Opens the form for the first automation, once per worker. */
  introduce: (hasAny: boolean) => void;
  detailsAutomationId: string | null;
  /** The recent runs's selection for the open automation; `null` means "Overview". Meaningless while `detailsAutomationId` is null. */
  selectedRunId: string | null;
  /** Whether the open editor holds changes nobody saved. What replaces the editor then leaves a notice that reopens it. */
  editorDirty: boolean;
  setEditorDirty: (dirty: boolean) => void;
  parkedEditor: ParkedEditor | null;
  /** Keeps the changes of the editor that leaves `workerId` for its return; nothing once it was closed or replaced. */
  parkEditor: (workerId: string, editor: ParkedEditor | null) => void;
  openHost: () => void;
  openEditor: (target: AutomationsEditorTarget) => void;
  /** Closes without asking: the draft was saved. */
  closeEditor: () => void;
  /**
   * Webhook triggers saved a moment ago that still have to connect, by automation. The page
   * that shows them does it, so a signing secret never leaves that page.
   */
  webhooksToConnect: Record<string, string[]>;
  /** Closes the saved editor on the automation's Overview, which connects these webhook triggers. */
  closeEditorOnPage: (automationId: string, triggerIds: string[]) => void;
  /** Whether this trigger was waiting to connect. It no longer is after the call. */
  takeWebhookToConnect: (automationId: string, triggerId: string) => boolean;
  /** Closes on the person's request. Unsaved changes stay behind a notice for a while. */
  cancelEditor: () => void;
  openDescribe: () => void;
  closeDescribe: () => void;
  /** Opens an automation's details. `runId` pins the column's initial selection — a toast's "View run" — omitted, the column defaults to the automation's most recent run itself. */
  openDetails: (automationId: string, runId?: string) => void;
  closeDetails: () => void;
  /** Leaves every view of a deleted automation, its unsaved changes included. */
  forget: (automationId: string) => void;
  /** Changes the run selection without leaving details: a run row click, Overview, or a fresh run replacing the one just viewed. */
  selectRun: (runId: string | null) => void;
}

export const useAutomationsNav = create<AutomationsNavState>((set, get) => {
  const leaveEditor = (next: Partial<AutomationsNavState>) => leave(get(), set, next);
  return {
    editorTarget: null,
    describeOpen: false,
    introduce(hasAny) {
      const { editorTarget, openEditor } = get();
      const { id } = getActiveDaemon();
      if (useIntroducedWorkers.getState()[id]) return;
      useIntroducedWorkers.setState({ [id]: true });
      if (!hasAny && !editorTarget) openEditor({ mode: 'new' });
    },
    detailsAutomationId: null,
    selectedRunId: null,
    openHost: () => useUiPrefs.getState().setSidebarView('automations'),
    editorDirty: false,
    setEditorDirty: (editorDirty) => set({ editorDirty }),
    parkedEditor: null,
    parkEditor: (workerId, editor) => {
      if (workerId !== getActiveDaemon().id) {
        waitingEditor.replace(workerId, editor);
        return;
      }
      const parkedEditor = editor && editor.target === get().editorTarget ? editor : null;
      set({ parkedEditor, editorDirty: parkedEditor != null });
    },
    openEditor: (editorTarget) => leaveEditor({ editorTarget, describeOpen: false }),
    closeEditor: () => set({ conflict: undefined, editorTarget: null, editorDirty: false, parkedEditor: null }),
    webhooksToConnect: {},
    closeEditorOnPage: (detailsAutomationId, triggerIds) =>
      set((s) => ({
        conflict: undefined,
        editorTarget: null,
        editorDirty: false,
        parkedEditor: null,
        describeOpen: false,
        detailsAutomationId,
        selectedRunId: null,
        webhooksToConnect: { ...s.webhooksToConnect, [detailsAutomationId]: triggerIds },
      })),
    takeWebhookToConnect: (automationId, triggerId) => {
      const { webhooksToConnect } = get();
      const waiting = webhooksToConnect[automationId] ?? [];
      if (!waiting.includes(triggerId)) return false;
      const left = waiting.filter((id) => id !== triggerId);
      set({ webhooksToConnect: { ...webhooksToConnect, [automationId]: left } });
      return true;
    },
    cancelEditor: () => leaveEditor({ editorTarget: null }),
    openDescribe: () => leaveEditor({ describeOpen: true, editorTarget: null }),
    closeDescribe: () => set({ describeOpen: false }),
    openDetails: (detailsAutomationId, runId) =>
      leaveEditor({ detailsAutomationId, editorTarget: null, describeOpen: false, selectedRunId: runId ?? null }),
    closeDetails: () => set({ detailsAutomationId: null, selectedRunId: null }),
    forget: (automationId) => {
      const { editorTarget, detailsAutomationId, closeEditor, closeDetails } = get();
      if (editorTarget?.mode === 'edit' && editorTarget.automationId === automationId) closeEditor();
      if (detailsAutomationId === automationId) closeDetails();
    },
    selectRun: (selectedRunId) => set({ selectedRunId }),
  };
});

/** Leaves the previous worker's automations and brings back the draft that waited on this one. */
export function resetAutomationsNav(): void {
  const { parkedEditor: left } = useAutomationsNav.getState();
  if (left) waiting.keep(left.workerId, EDITOR, left);
  const parkedEditor = waiting.take(getActiveDaemon().id, EDITOR) ?? null;
  useAutomationsNav.setState({
    conflict: undefined,
    editorTarget: parkedEditor?.target ?? null,
    editorDirty: parkedEditor != null,
    parkedEditor,
    describeOpen: false,
    detailsAutomationId: null,
    selectedRunId: null,
    webhooksToConnect: {},
  });
}

function leave(
  state: AutomationsNavState,
  set: (patch: Partial<AutomationsNavState>) => void,
  next: Partial<AutomationsNavState>,
) {
  if (!state.editorDirty) {
    set({ ...next, conflict: undefined });
    return;
  }
  const screen = editorOnScreen();
  const editor = screen && screen.target === state.editorTarget ? screen : state.parkedEditor;
  set({ ...next, conflict: undefined, editorDirty: false, parkedEditor: null });
  if (!editor) return;
  if (isSaving(editor.target)) leftWhileSaving.keep(editor);
  else noteUnsaved(editor);
}

export function noteUnsaved(editor: ParkedEditor): void {
  showUnsaved(`${nameOf(editor)} wasn’t saved`, () => reopen(editor));
}

const nameOf = ({ target, opened }: ParkedEditor) =>
  target.mode === 'new' ? 'New automation' : `“${opened.draft.name}”`;

/** Brings an editor back as it was. One that is open by then leaves the same way. */
function reopen(editor: ParkedEditor): void {
  if (editor.workerId !== getActiveDaemon().id) return waitingEditor.replace(editor.workerId, editor);
  const parkedEditor = { ...editor, target: { ...editor.target }, reopened: true };
  const nav = useAutomationsNav.getState();
  leave(nav, useAutomationsNav.setState, { editorTarget: parkedEditor.target, describeOpen: false });
  useAutomationsNav.setState({ parkedEditor, editorDirty: true });
  nav.openHost();
}
