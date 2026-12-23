/**
 * Scope walk — split out of tokens.ts (which owns token *shape*: builtins,
 * trigger tokens, and per-step `stepProduces`) to stay under the file-size
 * limit. `scopeAt` walks the step tree to answer "which tokens are visible
 * right here", including Repeat's `Current item` token, which only exists
 * inside that block's own `steps` (never returned by `stepProduces`).
 */
import type { ActionCatalogEntry, AutomationDefinition, AutomationStep, LoopBlock, TokenRef } from '../automation.js';
import { TOKEN_STEP_CURRENT } from '../automation.js';
import { builtinTokens, triggerTokens, stepProduces, type TokenDescriptor } from './tokens.js';

/** Synthesize Repeat's `Current item` token from the list token its `items` ref points to (visible only inside `steps`; never returned by `stepProduces`). */
function currentItemToken(itemsRef: TokenRef, scope: TokenDescriptor[]): TokenDescriptor | null {
  const listToken = scope.find((t) => t.ref.stepId === itemsRef.stepId && t.ref.output === itemsRef.output);
  if (!listToken) return null;
  const descriptor: TokenDescriptor = {
    ref: { stepId: TOKEN_STEP_CURRENT, output: 'item' },
    label: 'Current item',
    type: 'text',
    sourceKind: 'item',
    source: 'Repeat',
  };
  if (listToken.fields) descriptor.fields = listToken.fields;
  return descriptor;
}

interface WalkResult {
  found: boolean;
  scope: TokenDescriptor[];
}

function walk(
  steps: AutomationStep[],
  scope: TokenDescriptor[],
  targetStepId: string | null,
  catalog: ActionCatalogEntry[],
): WalkResult {
  let running = scope;
  for (const step of steps) {
    if (step.id === targetStepId) return { found: true, scope: running };
    if (step.kind === 'if') {
      const thenResult = walk(step.then, running, targetStepId, catalog);
      if (thenResult.found) return thenResult;
      const otherwiseResult = walk(step.otherwise, running, targetStepId, catalog);
      if (otherwiseResult.found) return otherwiseResult;
      running = running.concat(stepProduces(step, catalog));
    } else if (step.kind === 'repeat') {
      const itemToken = currentItemToken(step.items, running);
      const innerScope = itemToken ? running.concat([itemToken]) : running;
      const repeatResult = walk(step.steps, innerScope, targetStepId, catalog);
      if (repeatResult.found) return repeatResult;
      // Isolated: no leak after the block, even though repeatResult.scope may hold Current item.
    } else if (step.kind === 'loop' || step.kind === 'retry') {
      // Isolated like Repeat, but with no Current item — a condition loop has
      // no per-pass value, so nothing extra enters the body's scope.
      const loopResult = walk(step.steps, running, targetStepId, catalog);
      if (loopResult.found) return loopResult;
    } else if (step.kind === 'parallel') {
      // Isolated per branch too — a branch never sees a sibling's outputs,
      // and nothing leaks after the block once every branch has run.
      for (const branch of step.branches) {
        const branchResult = walk(branch, running, targetStepId, catalog);
        if (branchResult.found) return branchResult;
      }
    } else {
      running = running.concat(stepProduces(step, catalog));
    }
  }
  return { found: false, scope: running };
}

/** A loop's conditions are read after a pass, so they see what the body produced as well as what came before the loop. */
export function loopConditionScope(
  loop: LoopBlock,
  before: TokenDescriptor[],
  catalog: ActionCatalogEntry[],
): TokenDescriptor[] {
  return before.concat(loop.steps.flatMap((step) => stepProduces(step, catalog)));
}

/**
 * Tokens visible immediately before `targetStepId` — trigger tokens + built-ins
 * + every token produced by earlier siblings at this level or an ancestor.
 * Pass `null` to get the scope after the ENTIRE top-level recipe (e.g. for a
 * step about to be appended at the end).
 */
export function scopeAt(
  definition: AutomationDefinition,
  catalog: ActionCatalogEntry[],
  targetStepId: string | null,
): TokenDescriptor[] {
  const base = builtinTokens().concat(triggerTokens(definition.triggers));
  return walk(definition.steps, base, targetStepId, catalog).scope;
}
