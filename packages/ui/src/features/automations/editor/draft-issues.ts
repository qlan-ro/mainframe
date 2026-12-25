/** draftIssues — everything that keeps the open draft from being saved: the shared rules plus the editor's own. */
import type { ActionCatalogEntry, AutomationDefinition } from '../contract';
import { missingParts, validate, type ValidationIssue } from '../domain/validate';
import type { DraftState } from './draft';
import { stepsNeedProject } from './stamp-agent-project-id';

const error = (msg: string): ValidationIssue => ({ stepId: null, level: 'error', msg });

export function draftIssues(
  draft: DraftState,
  projectId: string | null,
  catalog: ActionCatalogEntry[],
  /** What the daemon has stored for the automation being edited. */
  saved?: AutomationDefinition,
): ValidationIssue[] {
  const issues = [
    ...validate(draft.name, draft.definition, catalog),
    ...missingParts(draft.definition, catalog, saved),
  ];
  if (projectId == null && stepsNeedProject(draft.definition.steps)) {
    issues.unshift(error('An agent or command step needs a project — pick one above, or remove the step.'));
  }
  return issues;
}
