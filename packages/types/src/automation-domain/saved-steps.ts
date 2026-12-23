/** Which steps and triggers of an edited definition are still the saved ones. */
import type { ActionCatalogEntry, AutomationDefinition, AutomationStep, AutomationTrigger } from '../automation.js';
import { definitionTextToRefs } from './chip-text-convert.js';
import { childBodies } from './step-bodies.js';

interface SavedParts {
  hasTrigger(trigger: AutomationTrigger): boolean;
  /** The saved step, when `step` still has the same content of its own. What its nested steps hold is their own change. */
  sameStep(step: AutomationStep): AutomationStep | undefined;
}

export function savedParts(
  edited: AutomationDefinition,
  saved: AutomationDefinition,
  catalog: ActionCatalogEntry[],
): SavedParts {
  const savedTriggers = new Set(saved.triggers.map(content));
  const before = stepsById(definitionTextToRefs(saved, catalog));
  const now = stepsById(definitionTextToRefs(edited, catalog));
  return {
    hasTrigger: (trigger) => savedTriggers.has(content(trigger)),
    sameStep({ id }) {
      const [previous, current] = [before.get(id), now.get(id)];
      return previous && current && content(previous) === content(current) ? previous : undefined;
    },
  };
}

function stepsById(definition: AutomationDefinition): Map<string, AutomationStep> {
  const byId = new Map<string, AutomationStep>();
  const walk = (steps: AutomationStep[]) => {
    for (const step of steps) {
      byId.set(step.id, step);
      childBodies(step).forEach(walk);
    }
  };
  walk(definition.steps);
  return byId;
}

/** Nested steps, and what the editor or the daemon fills in on every save: minted output names, the project, a hook's registration. */
const NOT_CONTENT = new Set(['then', 'otherwise', 'steps', 'branches', 'outputName', 'projectId', 'registration']);

/** Comparable text of a step or trigger. Keys are sorted, because an edit that is undone can leave them in another order. */
function content(part: AutomationStep | AutomationTrigger): string {
  const own = Object.entries(part).filter(
    ([key, value]) => !NOT_CONTENT.has(key) && !(key === 'keepGoing' && value === false),
  );
  return JSON.stringify(Object.fromEntries(own), (_key, value: unknown) =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
}
