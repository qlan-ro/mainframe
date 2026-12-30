/**
 * AutomationEditor — triggers, project, steps and Save for one automation. A new one names itself.
 * Self-sufficient: reads the nav and data stores; `AutomationsView` only
 * decides whether to mount it.
 */
import { useMemo, useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import type { ActionCatalogEntry, AutomationCreateInput, AutomationStep, AutomationSummary } from '../contract';
import { saveOnce, settleSave, useSaving } from '../data/settle-save';
import { useAutomationsNav, type AutomationsEditorTarget } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';
import { builtinTokens, triggerTokens } from '../domain/tokens';
import type { ValidationIssue } from '../domain/validate';
import { AutomationProjectPicker } from './AutomationProjectPicker';
import { automaticName } from './automatic-name';
import { applyStepsEdit } from './definition-actions';
import { definitionToSave, type DraftState } from './draft';
import { draftIssues } from './draft-issues';
import { EditorFooter } from './EditorFooter';
import { EditorHeader } from './EditorHeader';
import { IssueFocusContext, type IssueFocusRequest } from './issue-focus';
import { Recipe } from './Recipe';
import { saveIssuesFrom } from './save-issues';
import { BranchRemovedContext, useBranchUndo } from './remove-branch';
import { useEditorDraft } from './use-editor-draft';
import { useSchedules } from './use-schedules';
import { WhenCard } from './WhenCard';

type Editor = ReturnType<typeof useEditorDraft>;

function EditorHeading({ draft, updateDraft }: Pick<Editor, 'draft' | 'updateDraft'>) {
  return (
    <div className="mb-[24px] flex flex-col gap-[8px]">
      <input
        aria-label="Name"
        data-testid="automations-editor-name"
        value={draft.name}
        onChange={(e) => updateDraft((d) => ({ ...d, name: e.target.value }))}
        placeholder="Name this automation"
        className="border-none bg-transparent p-0 text-lg font-semibold tracking-tight text-foreground placeholder:text-muted-foreground"
      />
      <input
        aria-label="Description"
        data-testid="automations-editor-description"
        value={draft.description}
        onChange={(e) => updateDraft((d) => ({ ...d, description: e.target.value }))}
        placeholder="What does it do? (optional)"
        className="border-none bg-transparent p-0 text-sm text-muted-foreground placeholder:text-muted-foreground"
      />
    </div>
  );
}

function EditorBody({
  editor,
  issues,
  notes,
  isNew,
}: {
  isNew: boolean;
  notes: Record<string, string>;
  editor: Editor;
  issues: ValidationIssue[];
}) {
  const { draft, updateDraft } = editor;
  const catalog = useAutomationsStore((s) => s.catalog);
  const { triggers } = draft.definition;
  const editSteps = (edit: (steps: AutomationStep[]) => AutomationStep[]) =>
    updateDraft((d) => ({ ...d, definition: applyStepsEdit(d.definition, edit(d.definition.steps), catalog) }));
  const branchRemoved = useBranchUndo(editSteps);
  const scopeTokens = useMemo(() => builtinTokens().concat(triggerTokens(triggers)), [triggers]);

  return (
    <div className="mx-auto max-w-[620px] px-[24px] pt-[22px] pb-[32px]">
      {!isNew && <EditorHeading draft={draft} updateDraft={updateDraft} />}

      <WhenCard
        picker={
          <AutomationProjectPicker
            projects={editor.projects}
            listed={editor.listed}
            value={editor.projectId}
            onChange={editor.setProjectId}
          />
        }
        notes={notes}
        projects={editor.projects}
        projectId={editor.projectId}
        triggers={triggers}
        onChange={(triggers) => updateDraft((d) => ({ ...d, definition: { ...d.definition, triggers } }))}
        automationId={editor.existing?.id}
        issues={issues}
      />
      <h3 className="mb-2 text-label font-medium text-muted-foreground">Steps</h3>
      <BranchRemovedContext value={branchRemoved}>
        <Recipe
          steps={draft.definition.steps}
          onChange={(steps) => editSteps(() => steps)}
          tokens={scopeTokens}
          catalog={catalog}
          issues={issues}
          startAt={editor.startAt}
          testId="automations-recipe-root"
        />
      </BranchRemovedContext>
    </div>
  );
}

/** Sends the draft to the daemon, and closes the editor once it is stored. What is typed meanwhile stays open. */
function useSaveAutomation({ draft, projectId, existing, setSaveIssues }: Editor) {
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const catalog = useAutomationsStore((s) => s.catalog);
  const gateway = useAutomationsStore((s) => s.gateway);
  const patchDefinition = useAutomationsStore((s) => s.patchDefinition);
  const saving = useSaving(editorTarget);

  async function save(target: AutomationsEditorTarget): Promise<void> {
    const workerId = getActiveDaemon().id;
    try {
      const input = toInput(
        target.mode === 'edit' ? draft : named(draft, catalog),
        projectId,
        definitionToSave(draft.definition, catalog, projectId),
      );
      const stored =
        target.mode === 'edit'
          ? await gateway.updateAutomation(target.automationId, input)
          : await gateway.createAutomation(input);
      if (workerId === getActiveDaemon().id) patchDefinition(stored);
      const webhooks = addedWebhooks(stored, existing);
      settleSave({ workerId, target, saved: { draft, projectId }, stored, webhooks });
    } catch (err) {
      setSaveIssues(saveIssuesFrom(err));
      mfToast.error('Couldn’t save the automation', { description: err instanceof Error ? err.message : undefined });
    }
  }

  return { save: () => editorTarget && saveOnce(editorTarget, () => save(editorTarget)), saving };
}

/** A draft that has no name goes by what it does. */
const named = (draft: DraftState, catalog: ActionCatalogEntry[]): DraftState =>
  draft.name.trim() ? draft : { ...draft, name: automaticName(draft.definition.steps, catalog) };

function toInput(
  draft: DraftState,
  projectId: string | null,
  definition: AutomationCreateInput['definition'],
): AutomationCreateInput {
  return {
    name: draft.name,
    description: draft.description || undefined,
    scope: projectId ? 'project' : 'global',
    projectId,
    definition,
  };
}

/** Webhook triggers this save added. The daemon has them now, and nothing has connected them. */
function addedWebhooks(stored: AutomationSummary, before: AutomationSummary | undefined): string[] {
  const known = new Set(before?.definition.triggers.map((trigger) => trigger.id));
  return stored.definition.triggers.filter((t) => t.kind === 'webhook' && !known.has(t.id)).map((t) => t.id);
}

export function AutomationEditor() {
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const cancelEditor = useAutomationsNav((s) => s.cancelEditor);
  const catalog = useAutomationsStore((s) => s.catalog);
  const editor = useEditorDraft();
  const { save, saving } = useSaveAutomation(editor);
  const { projectId, saveIssues, existing } = editor;
  const [focus, setFocus] = useState<IssueFocusRequest | null>(
    editorTarget?.mode === 'edit' ? (editorTarget.failure ?? null) : null,
  );
  const draft = useMemo(
    () => (editorTarget?.mode === 'edit' ? editor.draft : named(editor.draft, catalog)),
    [editorTarget, editor.draft, catalog],
  );
  const schedules = useSchedules(draft.definition.triggers, existing?.definition);
  const issues = useMemo(
    () => [...draftIssues(draft, projectId, catalog, existing?.definition), ...saveIssues, ...schedules.issues],
    [draft, projectId, catalog, existing?.definition, saveIssues, schedules.issues],
  );

  if (!editorTarget) return null;
  const isNew = editorTarget.mode === 'new';
  const quiet = editorTarget.mode === 'new' && !editorTarget.draft && editor.untouched;

  return (
    <div data-testid="automations-editor" className="flex h-full min-h-0 flex-col">
      <EditorHeader
        title={isNew ? 'New automation' : 'Edit automation'}
        saveLabel={isNew ? 'Create' : 'Save'}
        saving={saving}
        problem={issues.some((issue) => issue.level === 'error') ? 'Fill in what is missing first' : undefined}
        onCancel={cancelEditor}
        onSave={() => void save()}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueFocusContext value={focus}>
          <EditorBody isNew={isNew} notes={schedules.notes} editor={editor} issues={quiet ? [] : issues} />
        </IssueFocusContext>
      </div>
      {!quiet && (
        <EditorFooter issues={issues} definition={draft.definition} isNew={isNew} onOpen={(key) => setFocus({ key })} />
      )}
    </div>
  );
}
