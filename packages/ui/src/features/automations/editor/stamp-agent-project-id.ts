/**
 * stampAgentProjectId — todo #234 bullet 4. `AskAgentStep.projectId` drives
 * which project the daemon's `AgentChatPort` creates the worktree/chat in
 * (`packages/core/src/automations/verbs/ask-agent.ts`); left unset, the
 * engine falls back to "the first project in the DB" (`agent-port.ts`),
 * arbitrary and unrelated to where the automation itself lives. Since
 * automations are project-scoped non-configurably (bullet 1) and the step
 * carries no project picker of its own, every `ask_agent` step inherits the
 * automation's own resolved project automatically — `AutomationEditor`
 * `handleSave` runs the whole step tree through this right before saving,
 * overwriting any stale value.
 */
import type { AutomationStep, ChipText } from '../contract';
import { isTokenPart } from '../domain/chip-parts';
import { childBodies } from '../domain/validate';

const FILE_ACTIONS = new Set(['files.read', 'files.write', 'files.append']);

export function stampAgentProjectId(steps: AutomationStep[], projectId: string): AutomationStep[] {
  return steps.map((step) => {
    switch (step.kind) {
      case 'ask_agent':
        return { ...step, projectId };
      case 'if':
        return {
          ...step,
          then: stampAgentProjectId(step.then, projectId),
          otherwise: stampAgentProjectId(step.otherwise, projectId),
        };
      case 'repeat':
        return { ...step, steps: stampAgentProjectId(step.steps, projectId) };
      default:
        return step;
    }
  });
}

/**
 * Whether any step in the tree needs a project: an `ask_agent` step's chat and
 * a `run_command` step's script have no other folder to run in.
 */
export function stepsNeedProject(steps: AutomationStep[]): boolean {
  return steps.some(
    (step) =>
      step.kind === 'ask_agent' ||
      (step.kind === 'run_action' && step.actionId === 'run_command') ||
      childBodies(step).some(stepsNeedProject),
  );
}

/** Whether a path is sure to be relative. One that starts with an earlier step's value may turn out absolute. */
function startsInProject(path: ChipText = []): boolean {
  const first = path.find((part) => part !== '');
  if (first === undefined || isTokenPart(first) || first.trim() === '') return false;
  return first !== '~' && !first.startsWith('/') && !first.startsWith('~/');
}

/** Whether any file step in the tree has a path that only a project can complete. Takes `{token}` parts, not `$name` text. */
export function filePathsNeedProject(steps: AutomationStep[]): boolean {
  return steps.some(
    (step) =>
      (step.kind === 'run_action' && FILE_ACTIONS.has(step.actionId) && startsInProject(step.params.path)) ||
      childBodies(step).some(filePathsNeedProject),
  );
}
