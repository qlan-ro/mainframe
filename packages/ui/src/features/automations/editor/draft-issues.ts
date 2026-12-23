/** draftIssues — everything that keeps the open draft from being saved: the shared rules plus the editor's own. */
import type { ActionCatalogEntry } from '../contract';
import { validate, type ValidationIssue } from '../domain/validate';
import type { DraftState } from './draft';
import { stepsNeedProject } from './stamp-agent-project-id';

const error = (msg: string): ValidationIssue => ({ stepId: null, level: 'error', msg });

export function draftIssues(
  draft: DraftState,
  projectId: string | null,
  catalog: ActionCatalogEntry[],
): ValidationIssue[] {
  const { triggers, steps } = draft.definition;
  const issues = validate(draft.name, draft.definition, catalog);
  if (triggers.some((t) => t.kind === 'schedule' && t.schedule.type === 'once' && !t.schedule.at)) {
    issues.unshift(error('Pick a date and time for the one-off run.'));
  }
  if (projectId == null && stepsNeedProject(steps)) {
    issues.unshift(error('An agent step needs a project — pick one above, or remove the step.'));
  }
  return issues;
}
