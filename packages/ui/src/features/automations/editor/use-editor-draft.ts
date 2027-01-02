/**
 * useEditorDraft — the open editor's draft and project, and whether either
 * differs from what the editor opened with.
 *
 * The project is mirrored into `store.scopeProjectId` while the editor is open,
 * because the project-scoped field pickers (skills, files, branches) read it
 * there; it means every project again on close.
 *
 * Another view (Chats, Tasks, Settings) unmounts the editor, so unsaved changes
 * are parked in the nav store and picked up when it returns. After a switch of
 * worker they wait for the worker they were made on.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useProjects } from '@/features/sessions/use-projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { AutomationSummary } from '../contract';
import { setEditorOnScreen } from '../data/editor-on-screen';
import { sameEditorState } from '../data/settle-save';
import { useAutomationsNav, type ParkedEditor } from '../data/use-automations-nav';
import { selectAutomationById, useAutomationsStore } from '../data/use-automations-store';
import type { ValidationIssue } from '../domain/validate';
import { resolveDefaultTaskProject } from '../../tasks/resolve-default-project';
import { draftFrom, startingDraft, type DraftState } from './draft';

function useMirroredScope(projectId: string | null): void {
  const setScopeProjectId = useAutomationsStore((s) => s.setScopeProjectId);
  useEffect(() => {
    setScopeProjectId(projectId);
  }, [projectId, setScopeProjectId]);
  useEffect(() => () => setScopeProjectId(null), []);
}

function useParkOnLeave({ opened, state }: Pick<ParkedEditor, 'opened' | 'state'>, dirty: boolean): void {
  const target = useAutomationsNav((s) => s.editorTarget);
  const [workerId] = useState(() => getActiveDaemon().id);
  const latest = useRef<ParkedEditor | null>(null);
  // A switch of worker takes the target away before the editor goes.
  if (target) latest.current = dirty ? { opened, state, workerId, target } : null;
  useLayoutEffect(() => {
    setEditorOnScreen(target && { opened, state, workerId, target });
    return () => setEditorOnScreen(null);
  }, [opened, state, workerId, target]);
  useEffect(() => () => useAutomationsNav.getState().parkEditor(workerId, latest.current), [workerId]);
}

export function useEditorDraft() {
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const setEditorDirty = useAutomationsNav((s) => s.setEditorDirty);
  const catalog = useAutomationsStore((s) => s.catalog);
  const editKey = editorTarget?.mode === 'edit' ? editorTarget.automationId : null;
  const existing: AutomationSummary | undefined = useAutomationsStore(selectAutomationById(editKey));

  const { projects, listed } = useProjects();
  const activeProjectId = useActiveIdentity().projectId ?? null;

  function openingState(): ParkedEditor['opened'] {
    const source = existing ?? (editorTarget?.mode === 'new' ? editorTarget.draft : undefined);
    return {
      source: existing,
      draft: source ? draftFrom(source, catalog) : startingDraft(catalog),
      projectId: existing
        ? existing.projectId
        : resolveDefaultTaskProject(
            projects.map((p) => p.id),
            activeProjectId,
          ),
    };
  }

  const [parked] = useState(() => useAutomationsNav.getState().parkedEditor);
  const resumed = parked != null && parked.target === editorTarget ? parked : null;
  const [opened, setOpened] = useState(() => resumed?.opened ?? openingState());
  const [bodyKey, setBodyKey] = useState(0);
  const [state, setState] = useState(() => resumed?.state ?? opened);
  /** The daemon's verdict on the last save. Any edit retires it: that draft no longer exists. */
  const [saveIssues, setSaveIssues] = useState<ValidationIssue[]>([]);

  // Only a new target re-seeds the draft, never a store update to the open one. A save that
  // ended while more was typed changes the target too, and leaves the draft as it is.
  useEffect(() => {
    const { parkedEditor } = useAutomationsNav.getState();
    if (parkedEditor && parkedEditor.target === editorTarget) {
      const { name } = parkedEditor.state.draft;
      if (parkedEditor.reopened) setState(parkedEditor.state);
      setOpened(parkedEditor.opened);
      setState((s) => (s.draft.name ? s : { ...s, draft: { ...s.draft, name } }));
      return;
    }
    const next = openingState();
    setOpened(next);
    setState(next);
    setSaveIssues([]);
  }, [editorTarget]);

  useMirroredScope(state.projectId);

  const dirty = !sameEditorState(state, opened);
  useEffect(() => setEditorDirty(dirty), [dirty, setEditorDirty]);
  useParkOnLeave({ opened, state }, dirty);

  return {
    ...state,
    /** Nothing in it differs from what it opened with. */
    untouched: !dirty,
    /** The step a new automation begins with, open and ready to write in. */
    startAt: editorTarget?.mode === 'edit' ? undefined : opened.draft.definition.steps[0]?.id,
    existing: opened.source,
    bodyKey,
    resolve(latest: AutomationSummary, keep: boolean) {
      const next = { draft: draftFrom(latest, catalog), projectId: latest.projectId };
      setOpened({ ...next, source: latest });
      if (!keep) {
        setState(next);
        setBodyKey((key) => key + 1);
      }
      setSaveIssues([]);
    },
    projects,
    listed,
    saveIssues,
    setSaveIssues,
    updateDraft(patch: (draft: DraftState) => DraftState) {
      setSaveIssues([]);
      setState((s) => ({ ...s, draft: patch(s.draft) }));
    },
    setProjectId: (projectId: string | null) => setState((s) => ({ ...s, projectId })),
  };
}
