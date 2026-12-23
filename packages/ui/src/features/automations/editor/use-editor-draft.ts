/**
 * useEditorDraft — the open editor's draft and project, and whether either
 * differs from what the editor opened with.
 *
 * The project is mirrored into `store.scopeProjectId` while the editor is open,
 * because the project-scoped field pickers (skills, files, branches) read it
 * there; the ambient scope comes back on close.
 *
 * Another view (Chats, Tasks, Settings) unmounts the editor, so unsaved changes
 * are parked in the nav store and picked up when it returns.
 */
import { useEffect, useRef, useState } from 'react';
import { useProjects } from '@/features/sessions/use-projects';
import { soleProjectId, useSessionFilters } from '@/store/session-filters';
import type { AutomationSummary } from '../contract';
import { useAutomationsNav, type ParkedEditor } from '../data/use-automations-nav';
import { selectAutomationById, useAutomationsStore } from '../data/use-automations-store';
import type { ValidationIssue } from '../domain/validate';
import { resolveDefaultProjectId } from './AutomationProjectPicker';
import { draftFrom, EMPTY_DRAFT, type DraftState } from './draft';

function useMirroredScope(projectId: string | null, ambientProjectId: string | null): void {
  const setScopeProjectId = useAutomationsStore((s) => s.setScopeProjectId);
  const ambientRef = useRef(ambientProjectId);
  ambientRef.current = ambientProjectId;
  useEffect(() => {
    setScopeProjectId(projectId);
  }, [projectId, setScopeProjectId]);
  useEffect(() => () => setScopeProjectId(ambientRef.current), []);
}

function useParkOnLeave(unsaved: ParkedEditor | null): void {
  const latest = useRef(unsaved);
  latest.current = unsaved;
  useEffect(() => () => useAutomationsNav.getState().parkEditor(latest.current), []);
}

export function useEditorDraft() {
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const setEditorDirty = useAutomationsNav((s) => s.setEditorDirty);
  const catalog = useAutomationsStore((s) => s.catalog);
  const editKey = editorTarget?.mode === 'edit' ? editorTarget.automationId : null;
  const existing: AutomationSummary | undefined = useAutomationsStore(selectAutomationById(editKey));

  const { projects } = useProjects();
  const sessionScope = useSessionFilters((s) => s.filterProjectIds);
  const scopedProjects = sessionScope.size > 0 ? projects.filter((p) => sessionScope.has(p.id)) : projects;
  const ambientProjectId = soleProjectId(sessionScope);

  function openingState(): ParkedEditor['state'] {
    const source = existing ?? (editorTarget?.mode === 'new' ? editorTarget.draft : undefined);
    return {
      draft: source ? draftFrom(source, catalog) : EMPTY_DRAFT,
      projectId: existing ? existing.projectId : resolveDefaultProjectId(scopedProjects, ambientProjectId),
    };
  }

  const [parked] = useState(() => useAutomationsNav.getState().parkedEditor);
  const resumed = parked != null && parked.target === editorTarget ? parked : null;
  const [opened, setOpened] = useState(() => resumed?.opened ?? openingState());
  const [state, setState] = useState(() => resumed?.state ?? opened);
  /** The daemon's verdict on the last save. Any edit retires it: that draft no longer exists. */
  const [saveIssues, setSaveIssues] = useState<ValidationIssue[]>([]);

  // Only a new target re-seeds the draft, never a store update to the open one.
  useEffect(() => {
    if (resumed) return;
    const next = openingState();
    setOpened(next);
    setState(next);
    setSaveIssues([]);
  }, [editorTarget]);

  useMirroredScope(state.projectId, ambientProjectId);

  const dirty = JSON.stringify(state) !== JSON.stringify(opened);
  useEffect(() => setEditorDirty(dirty), [dirty, setEditorDirty]);
  useParkOnLeave(dirty && editorTarget ? { target: editorTarget, opened, state } : null);

  return {
    ...state,
    existing,
    scopedProjects,
    saveIssues,
    setSaveIssues,
    updateDraft(patch: (draft: DraftState) => DraftState) {
      setSaveIssues([]);
      setState((s) => ({ ...s, draft: patch(s.draft) }));
    },
    setProjectId: (projectId: string | null) => setState((s) => ({ ...s, projectId })),
  };
}
