/**
 * AutomationEditor — name, project, When, Do and Save for one automation.
 * Self-sufficient: reads the nav and data stores; `AutomationsView` only
 * decides whether to mount it.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { mfToast } from '@/lib/toast';
import type { AutomationCreateInput, AutomationSummary } from '../contract';
import { useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';
import { builtinTokens, triggerTokens } from '../domain/tokens';
import type { ValidationIssue } from '../domain/validate';
import { AutomationProjectPicker } from './AutomationProjectPicker';
import { applyStepsEdit } from './definition-actions';
import { definitionToSave, type DraftState } from './draft';
import { draftIssues } from './draft-issues';
import { EditorFooter } from './EditorFooter';
import { EditorHeader } from './EditorHeader';
import { IssueFocusContext, type IssueFocusRequest } from './issue-focus';
import { Recipe } from './Recipe';
import { saveIssuesFrom } from './save-issues';
import { useEditorDraft } from './use-editor-draft';
import { useSchedules } from './use-schedules';
import { WhenCard } from './WhenCard';

function EditorSection({
  index,
  label,
  hint,
  children,
}: {
  index: number;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="mb-[22px]">
      <div className="mb-2.5 flex items-baseline gap-2.5">
        <span className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">
          {index}
        </span>
        <span className="text-base font-semibold tracking-tight text-foreground">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      <div className="pl-[32px]">{children}</div>
    </div>
  );
}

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
  times,
}: {
  times: Record<string, string>;
  editor: Editor;
  issues: ValidationIssue[];
}) {
  const { draft, updateDraft } = editor;
  const catalog = useAutomationsStore((s) => s.catalog);
  const { triggers } = draft.definition;
  const scopeTokens = useMemo(() => builtinTokens().concat(triggerTokens(triggers)), [triggers]);

  return (
    <div className="mx-auto max-w-[620px] px-[24px] pt-[22px] pb-[32px]">
      <EditorHeading draft={draft} updateDraft={updateDraft} />

      <div className="mb-[24px]">
        <AutomationProjectPicker projects={editor.projects} value={editor.projectId} onChange={editor.setProjectId} />
      </div>

      <EditorSection index={1} label="When" hint={triggers.length === 0 ? 'What kicks it off' : undefined}>
        <WhenCard
          times={times}
          projects={editor.projects}
          projectId={editor.projectId}
          triggers={triggers}
          onChange={(triggers) => updateDraft((d) => ({ ...d, definition: { ...d.definition, triggers } }))}
          automationId={editor.existing?.id}
          issues={issues}
        />
      </EditorSection>

      <EditorSection index={2} label="Do" hint="Step by step, top to bottom">
        <Recipe
          steps={draft.definition.steps}
          onChange={(steps) => updateDraft((d) => ({ ...d, definition: applyStepsEdit(d.definition, steps, catalog) }))}
          tokens={scopeTokens}
          catalog={catalog}
          issues={issues}
          testId="automations-recipe-root"
        />
      </EditorSection>
    </div>
  );
}

/** Sends the draft to the daemon; resolves with the stored automation, or `null`. */
function useSaveAutomation({ draft, projectId, setSaveIssues }: Editor) {
  const editorTarget = useAutomationsNav((s) => s.editorTarget);
  const catalog = useAutomationsStore((s) => s.catalog);
  const gateway = useAutomationsStore((s) => s.gateway);
  const patchDefinition = useAutomationsStore((s) => s.patchDefinition);
  const [saving, setSaving] = useState(false);

  async function save(): Promise<AutomationSummary | null> {
    if (saving) return null;
    setSaving(true);
    try {
      const input = toInput(draft, projectId, definitionToSave(draft.definition, catalog, projectId));
      const stored =
        editorTarget?.mode === 'edit'
          ? await gateway.updateAutomation(editorTarget.automationId, input)
          : await gateway.createAutomation(input);
      patchDefinition(stored);
      return stored;
    } catch (err) {
      setSaveIssues(saveIssuesFrom(err));
      mfToast.error('Could not save the automation', { description: err instanceof Error ? err.message : undefined });
      return null;
    } finally {
      setSaving(false);
    }
  }

  return { save, saving };
}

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
  const closeEditor = useAutomationsNav((s) => s.closeEditor);
  const closeEditorToConnect = useAutomationsNav((s) => s.closeEditorToConnect);
  const cancelEditor = useAutomationsNav((s) => s.cancelEditor);
  const catalog = useAutomationsStore((s) => s.catalog);
  const editor = useEditorDraft();
  const { save, saving } = useSaveAutomation(editor);
  const { draft, projectId, saveIssues, existing } = editor;
  const [focus, setFocus] = useState<IssueFocusRequest | null>(null);
  const schedules = useSchedules(draft.definition.triggers);
  const issues = useMemo(
    () => [...draftIssues(draft, projectId, catalog, existing?.definition), ...saveIssues, ...schedules.issues],
    [draft, projectId, catalog, existing?.definition, saveIssues, schedules.issues],
  );

  if (!editorTarget) return null;
  const isNew = editorTarget.mode === 'new';

  async function saveAndClose() {
    const stored = await save();
    if (!stored) return;
    const webhooks = addedWebhooks(stored, existing);
    if (webhooks.length > 0) closeEditorToConnect(stored.id, webhooks);
    else closeEditor();
  }

  return (
    <div data-testid="automations-editor" className="flex h-full min-h-0 flex-col">
      <EditorHeader
        title={isNew ? 'New automation' : 'Edit automation'}
        saveLabel={isNew ? 'Create' : 'Save'}
        canSave={!saving && !issues.some((issue) => issue.level === 'error')}
        onCancel={cancelEditor}
        onSave={() => void saveAndClose()}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueFocusContext value={focus}>
          <EditorBody times={schedules.times} editor={editor} issues={issues} />
        </IssueFocusContext>
      </div>
      <EditorFooter issues={issues} definition={draft.definition} isNew={isNew} onOpen={(key) => setFocus({ key })} />
    </div>
  );
}
