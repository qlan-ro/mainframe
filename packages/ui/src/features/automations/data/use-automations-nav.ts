/**
 * Automations v2 navigation store — which body `AutomationsView` renders
 * (editor | describe | details), mirroring `use-workflows-modal.ts`'s shape.
 *
 * Automations is a rail view now (D1/D5), not a dialog: `openHost` shows the
 * body by setting `sidebarView` ('automations') in `ui-prefs` — the shared
 * chrome store, so this is not a reach-through into another feature's store,
 * same allowance the search palette takes for Chats.
 *
 * 2026-10 redesign: there is no body-wide library any more — the sidebar list
 * is the only "browse automations" surface, and a selected automation's runs
 * live in a second-level column next to it rather than a Runs/Overview tab
 * switch. `detailsAutomationId` + `selectedRunId` together are that column's
 * state: `selectedRunId` is the chosen run, or `null` for "Overview". Opening
 * a NEW automation (`openDetails`/`openEditor`/`openDescribe`) always clears
 * the other two, but `openEditor`/`openDescribe` deliberately leave
 * `detailsAutomationId` alone — editing or describing on top of an open
 * details view remembers it, so closing the editor/describe flow (`closeEditor`/
 * `closeDescribe`) falls straight back to it. A brand-new editor/describe
 * flow (reached from the empty state, where no automation is open) finds
 * `detailsAutomationId` already null, so the same "fall back" behavior lands
 * on the empty state instead — no special-casing needed.
 */
import { create } from 'zustand';
import { requestDiscard } from '@/lib/confirm-discard';
import { useUiPrefs } from '@/store/ui-prefs';
import type { AutomationCreateInput } from '../contract';
import type { DraftState } from '../editor/draft';

/**
 * `draft` lets Describe-it's "Open in editor" hand its canned draft straight
 * to `AutomationEditor`'s initial state — the only way a `new`-mode editor
 * target can start pre-filled instead of empty.
 */
export type AutomationsEditorTarget =
  { mode: 'new'; draft?: AutomationCreateInput } | { mode: 'edit'; automationId: string };

export interface EditorState {
  draft: DraftState;
  projectId: string | null;
}

/** Unsaved changes of an editor that is off screen because another view is showing. */
export interface ParkedEditor {
  target: AutomationsEditorTarget;
  opened: EditorState;
  state: EditorState;
}

interface AutomationsNavState {
  editorTarget: AutomationsEditorTarget | null;
  describeOpen: boolean;
  detailsAutomationId: string | null;
  /** The runs column's selection for the open automation; `null` means "Overview". Meaningless while `detailsAutomationId` is null. */
  selectedRunId: string | null;
  /** Whether the open editor holds changes nobody saved. While it does, anything that replaces the editor asks first. */
  editorDirty: boolean;
  setEditorDirty: (dirty: boolean) => void;
  parkedEditor: ParkedEditor | null;
  /** Keeps the leaving editor's changes for its return; nothing once the editor was closed or replaced. */
  parkEditor: (editor: ParkedEditor | null) => void;
  openHost: () => void;
  openEditor: (target: AutomationsEditorTarget) => void;
  /** Closes without asking: the draft was saved. */
  closeEditor: () => void;
  /**
   * Webhook triggers saved a moment ago that still have to connect. The page
   * that shows them does it, so a signing secret never leaves that page.
   */
  webhooksToConnect: string[];
  /** Closes the saved editor on the automation's own page, which connects these webhook triggers. */
  closeEditorToConnect: (automationId: string, triggerIds: string[]) => void;
  /** Whether this trigger was waiting to connect. It no longer is after the call. */
  takeWebhookToConnect: (triggerId: string) => boolean;
  /** Closes on the person's request, asking first when there is something to lose. */
  cancelEditor: () => void;
  openDescribe: () => void;
  closeDescribe: () => void;
  /** Opens an automation's details. `runId` pins the column's initial selection — a toast's "View run" — omitted, the column defaults to the automation's most recent run itself. */
  openDetails: (automationId: string, runId?: string) => void;
  closeDetails: () => void;
  /** Changes the runs-column selection without leaving details: a run row click, Overview, or a fresh run replacing the one just viewed. */
  selectRun: (runId: string | null) => void;
}

export const useAutomationsNav = create<AutomationsNavState>((set, get) => {
  /** Applies `next` at once, or after `Discard changes?` when the editor holds unsaved ones. */
  function leaveEditor(next: Partial<AutomationsNavState>): void {
    if (!get().editorDirty) {
      set(next);
      return;
    }
    void requestDiscard({
      body: 'Your changes to this automation are not saved.',
      testid: 'automations-discard-confirm',
    }).then((discard) => {
      if (discard) set({ ...next, editorDirty: false, parkedEditor: null });
    });
  }

  return {
    editorTarget: null,
    describeOpen: false,
    detailsAutomationId: null,
    selectedRunId: null,
    openHost: () => useUiPrefs.getState().setSidebarView('automations'),
    editorDirty: false,
    setEditorDirty: (editorDirty) => set({ editorDirty }),
    parkedEditor: null,
    parkEditor: (editor) => {
      const parkedEditor = editor && editor.target === get().editorTarget ? editor : null;
      set({ parkedEditor, editorDirty: parkedEditor != null });
    },
    openEditor: (editorTarget) => leaveEditor({ editorTarget, describeOpen: false }),
    closeEditor: () => set({ editorTarget: null, editorDirty: false, parkedEditor: null }),
    webhooksToConnect: [],
    closeEditorToConnect: (detailsAutomationId, webhooksToConnect) =>
      set({
        editorTarget: null,
        editorDirty: false,
        parkedEditor: null,
        describeOpen: false,
        detailsAutomationId,
        selectedRunId: null,
        webhooksToConnect,
      }),
    takeWebhookToConnect: (triggerId) => {
      const waiting = get().webhooksToConnect;
      if (!waiting.includes(triggerId)) return false;
      set({ webhooksToConnect: waiting.filter((id) => id !== triggerId) });
      return true;
    },
    cancelEditor: () => leaveEditor({ editorTarget: null }),
    openDescribe: () => leaveEditor({ describeOpen: true, editorTarget: null }),
    closeDescribe: () => set({ describeOpen: false }),
    openDetails: (detailsAutomationId, runId) =>
      leaveEditor({ detailsAutomationId, editorTarget: null, describeOpen: false, selectedRunId: runId ?? null }),
    closeDetails: () => set({ detailsAutomationId: null, selectedRunId: null }),
    selectRun: (selectedRunId) => set({ selectedRunId }),
  };
});
