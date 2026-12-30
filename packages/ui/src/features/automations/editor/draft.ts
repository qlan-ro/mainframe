/**
 * The editor's draft, and the two conversions a definition makes on its way in
 * and out of it. They live together because they are inverses: whatever the
 * load side turns into text, the save side has to turn back.
 *
 * In: every producer without an `outputName` gets one — the ordinal that keeps
 * `$agent_result` pointing at the same step when another producer is later
 * inserted above it — and the saved `{token}` parts become `$name` text.
 * Out: the text becomes `{token}` parts again, so a saved automation addresses
 * its steps structurally rather than by a name that later edits can move.
 */
import type { ActionCatalogEntry, AutomationDefinition } from '../contract';
import { definitionTextToRefs, normalizeDefinitionChipText } from '../domain/chip-text-convert';
import { mintOutputNames } from '../domain/output-name';
import { newStep } from './new-step';
import { newTrigger } from './new-trigger';
import { stampAgentProjectId } from './stamp-agent-project-id';

export interface DraftState {
  name: string;
  description: string;
  definition: AutomationDefinition;
}

/** What New automation opens with: every morning, ask an agent. */
export function startingDraft(catalog: ActionCatalogEntry[]): DraftState {
  const triggers = [newTrigger('schedule')];
  const steps = [newStep({ kind: 'ask_agent' }, [], catalog)];
  return draftFrom({ name: '', definition: { triggers, steps } }, catalog);
}

export function draftFrom(
  input: { name: string; description?: string; definition: AutomationDefinition },
  catalog: ActionCatalogEntry[],
): DraftState {
  return {
    name: input.name,
    description: input.description ?? '',
    definition: normalizeDefinitionChipText(mintOutputNames(input.definition, catalog), catalog),
  };
}

/**
 * The draft's definition as it goes on the wire. `projectId` is `null` for a
 * global (unscoped) automation — `ask_agent` steps aren't stamped in that
 * case (there is no project to stamp them WITH); `draftIssues` blocks saving
 * a global draft with a step that needs one instead (`stepsNeedProject`).
 */
export function definitionToSave(
  definition: AutomationDefinition,
  catalog: ActionCatalogEntry[],
  projectId: string | null,
): AutomationDefinition {
  const saved = definitionTextToRefs(definition, catalog);
  return { ...saved, steps: projectId ? stampAgentProjectId(saved.steps, projectId) : saved.steps };
}
