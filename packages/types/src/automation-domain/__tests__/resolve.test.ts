import { describe, expect, it } from 'vitest';
import type { ActionCatalogEntry, AutomationDefinition, AutomationStep } from '../../automation.js';
import { resolveTokenRef } from '../resolve.js';
import { RESULT_TOKEN_DESCRIPTION } from '../tokens.js';

function askAgent(id: string): AutomationStep {
  return { id, kind: 'ask_agent', prompt: [] };
}

describe('resolveTokenRef', () => {
  const definition: AutomationDefinition = {
    triggers: [{ id: 't1', kind: 'event', event: 'session.finished' }],
    steps: [askAgent('pick-feature')],
  };

  it('resolves a builtin token', () => {
    const resolved = resolveTokenRef(definition, [], { stepId: 'builtin', output: 'today' });
    expect(resolved?.label).toBe('Today');
  });

  it('resolves a trigger token', () => {
    const resolved = resolveTokenRef(definition, [], { stepId: 'trigger', output: 'result' });
    expect(resolved?.label).toBe('Result');
  });

  it('resolves a real step output regardless of position (existence, not scope)', () => {
    const resolved = resolveTokenRef(definition, [], { stepId: 'pick-feature', output: 'result' });
    expect(resolved).toEqual({
      ref: { stepId: 'pick-feature', output: 'result' },
      label: 'Result',
      type: 'text',
      sourceKind: 'agent',
      source: 'Ask agent',
      description: RESULT_TOKEN_DESCRIPTION,
    });
  });

  it.each<[string, (inner: AutomationStep) => AutomationStep]>([
    ['if', (inner) => ({ id: 'b', kind: 'if', match: 'all', conditions: [], then: [], otherwise: [inner] })],
    ['repeat', (inner) => ({ id: 'b', kind: 'repeat', items: { stepId: 'src', output: 'items' }, steps: [inner] })],
    [
      'loop',
      (inner) => ({
        id: 'b',
        kind: 'loop',
        mode: 'until',
        match: 'all',
        conditions: [],
        maxIterations: 1,
        steps: [inner],
      }),
    ],
    ['retry', (inner) => ({ id: 'b', kind: 'retry', maxAttempts: 2, steps: [inner] })],
    ['parallel', (inner) => ({ id: 'b', kind: 'parallel', branches: [[], [inner]] })],
  ])('resolves a step inside %s', (_kind, wrap) => {
    const nested: AutomationDefinition = { triggers: [], steps: [wrap(askAgent('inner'))] };
    expect(resolveTokenRef(nested, [], { stepId: 'inner', output: 'result' })?.source).toBe('Ask agent');
  });

  it('returns null for a deleted producer (stepId not found anywhere in the definition)', () => {
    expect(resolveTokenRef(definition, [], { stepId: 'deleted-step', output: 'result' })).toBeNull();
  });

  it('returns null for an output name the step does not actually produce', () => {
    expect(resolveTokenRef(definition, [], { stepId: 'pick-feature', output: 'not-a-real-output' })).toBeNull();
  });

  it('returns null for a current-item ref (unresolvable without positional Repeat context)', () => {
    expect(resolveTokenRef(definition, [], { stepId: 'current', output: 'item' })).toBeNull();
  });

  it('resolves a run_action output through the passed catalog', () => {
    const catalog: ActionCatalogEntry[] = [
      {
        id: 'run_command',
        title: 'Run a command',
        group: 'builtin',
        auth: 'none',
        paramsSchema: {},
        outputs: [{ name: 'exitCode', type: 'number' }],
      },
    ];
    const withAction: AutomationDefinition = {
      triggers: [],
      steps: [{ id: 's1', kind: 'run_action', actionId: 'run_command', params: {} }],
    };
    const resolved = resolveTokenRef(withAction, catalog, { stepId: 's1', output: 'exitCode' });
    expect(resolved?.label).toBe('Exit code');
  });
});
